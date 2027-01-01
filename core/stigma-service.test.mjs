import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAssistant } from './query-router.mjs';
import { createStigmaService, GEN1_CHARACTERS } from './stigma-service.mjs';
import { PROJECT_ROOT } from '../config/env.mjs';

const FAKE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function createMockStigmaFetch({ allowRepost = 2 } = {}) {
  return async url => {
    const u = String(url);
    if (u.includes('/post/wapi/getPostFull')) {
      const id = (u.match(/post_id=(\d+)/) || [])[1] || '57335193';
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            retcode: 0,
            data: {
              post: {
                post: {
                  post_id: id,
                  subject: `测试圣痕解析帖-${id}`,
                  republish_authorization: allowRepost,
                  images: ['https://upload-bbs.miyoushe.com/stigma-guide-1.png'],
                  structured_content: JSON.stringify([
                    { insert: { image: 'https://upload-bbs.miyoushe.com/tiny-emote.png' }, attributes: { width: 120, height: 120 } },
                    { insert: { image: 'https://upload-bbs.miyoushe.com/stigma-guide-1.png' }, attributes: { width: 1200, height: 800 } },
                  ]),
                },
                user: { nickname: '攻略组崩崩泥头车' },
              },
            },
          };
        },
      };
    }
    if (u.includes('upload-bbs.miyoushe.com')) {
      return {
        ok: true,
        status: 200,
        async arrayBuffer() { return FAKE_PNG; },
      };
    }
    return { ok: false, status: 404, async json() { return {}; } };
  };
}

test('圣痕服务：全 18 位一代角色 + 全 8 位二代角色均可正常检索与直出纯图，无未解析 #TD 引用', async () => {
  const svc = createStigmaService({
    root: PROJECT_ROOT,
    bbresService: null,
    fetchImpl: createMockStigmaFetch(),
  });

  // 校验全部 18 位一代角色都能命中
  for (const c of GEN1_CHARACTERS) {
    const { items } = svc.searchCharacters(c.fullName);
    assert.ok(items.some(x => x.id === c.id), `应能检索到 ${c.fullName}`);
  }

  // 渲染一代（琪亚娜、西琳含特殊替换节点、诗音含指狐为约）与全部 8 位二代角色
  for (const q of ['琪亚娜', '西琳', '诗音', '卡琳', '阿库莉亚', '拉妮艾特', '大鸭鸭', '红理惠', '蒂亚拉', '煌岚', '二代辉火']) {
    const { items } = svc.searchCharacters(q);
    assert.equal(items.length, 1, `${q} 应唯一命中`);
    const reply = await svc.renderStigmaReply(items[0]);
    assert.ok(reply, `${q} 应返回有效结果`);
    assert.equal(reply.text, '', `${q} 应直出纯图`);
    assert.equal(reply.images.length, 1);
    assert.ok(reply.images[0].base64.length > 100);
  }
});

test('机器人路由：xxx圣痕、重名选号、别名纠错、社区解析版权校验、自定义覆盖与闲聊防误触', async () => {
  const tmpGuild = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-stigma-router-'));
  try {
    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tmpGuild,
      miyousheService: null,
      bbresService: null,
      stigmaFetch: createMockStigmaFetch({ allowRepost: 2 }),
    });

    const ctx = { adapter: 'onebot', groupId: '777', userId: '101', senderRole: 'admin' };

    // 1. 闲聊防误触：不含角色名的圣痕话题绝不误触
    for (const chat of ['今天圣痕点完了', '这是什么圣痕', '我没圣痕', '升级圣痕', '通用圣痕真贵']) {
      assert.equal(await assistant.handleMessage(chat, ctx), null, `不应误触闲聊: ${chat}`);
    }

    // 2. 圣痕列表（含全 8 位二代角色）
    const menu = await assistant.handleMessage('圣痕列表', ctx);
    assert.match(menu.text, /一代角色（18位）/);
    assert.match(menu.text, /二代圣痕卡（8位）/);
    assert.match(menu.text, /卡琳/);
    assert.match(menu.text, /红理惠/);
    assert.match(menu.text, /无色辉火·赤烬重燃/);

    // 3. 一代与全 8 位二代角色直出纯图（含别名 & 拼音纠错）
    for (const cmd of [
      '琪亚娜圣痕', '草履虫圣痕', '希儿的圣痕', '其亚娜圣痕',
      '查圣痕 卡琳', '大鸭鸭圣痕', '红理惠圣痕', '蒂亚拉圣痕', '煌岚圣痕', '二代辉火圣痕',
    ]) {
      const res = await assistant.handleMessage(cmd, ctx);
      assert.ok(res, `应响应 ${cmd}`);
      assert.equal(res.text, '', `${cmd} 应直出纯图`);
      assert.equal(res.images.length, 1);
    }

    // 4. 重名「布洛妮娅圣痕」与「辉火圣痕」返回 1/2 代列表，回 1 / 2 分别出对应纯图
    const dup = await assistant.handleMessage('布洛妮娅圣痕', ctx);
    assert.match(dup.text, /1\. 布洛妮娅·扎伊切克（一代）/);
    assert.match(dup.text, /2\. 布洛妮娅·银狼归来（二代）/);

    const pick1 = await assistant.handleMessage('1', ctx);
    assert.equal(pick1.text, '');
    assert.equal(pick1.images.length, 1);

    const pick2 = await assistant.handleMessage('2', ctx);
    assert.equal(pick2.text, '');
    assert.equal(pick2.images.length, 1);

    const dupKaguya = await assistant.handleMessage('辉火圣痕', ctx);
    assert.match(dupKaguya.text, /1\. 无色辉火（一代）/);
    assert.match(dupKaguya.text, /2\. 无色辉火·赤烬重燃（二代）/);
    const pickKaguya2 = await assistant.handleMessage('2', ctx);
    assert.equal(pickKaguya2.text, '');
    assert.equal(pickKaguya2.images.length, 1);

    // 5. 社区解析帖直达（「红理惠圣痕攻略」与「卡琳圣痕攻略」）
    const hlh = await assistant.handleMessage('红理惠圣痕攻略', ctx);
    assert.match(hlh.text, /攻略组崩崩泥头车/);
    assert.match(hlh.text, /57335193/);
    assert.equal(hlh.images.length, 1);

    const karinGuide = await assistant.handleMessage('卡琳圣痕攻略', ctx);
    assert.match(karinGuide.text, /43651498/);
    assert.equal(karinGuide.images.length, 1);

    // 6. 版权门禁：若帖子 republish_authorization !== 2，绝不转发图片，只给出处链接
    const assistantNoRepost = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: tmpGuild,
      miyousheService: null,
      bbresService: null,
      stigmaFetch: createMockStigmaFetch({ allowRepost: 1 }),
    });
    const noRepostRes = await assistantNoRepost.handleMessage('红理惠圣痕攻略', ctx);
    assert.match(noRepostRes.text, /57335193/);
    assert.equal(noRepostRes.images.length, 0);

    // 7. 社团自定义精确规则优先覆盖默认「琪亚娜圣痕」
    await assistant.handleMessage('有人发琪亚娜圣痕你回社团自定义琪亚娜圣痕推荐', ctx);
    const customHit = await assistant.handleMessage('琪亚娜圣痕', ctx);
    assert.equal(customHit.text, '社团自定义琪亚娜圣痕推荐');
  } finally {
    fs.rmSync(tmpGuild, { recursive: true, force: true });
  }
});
