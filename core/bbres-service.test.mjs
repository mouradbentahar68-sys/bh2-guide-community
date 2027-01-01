import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createAssistant } from './query-router.mjs';
import { createMiyousheService } from './miyoushe-service.mjs';
import { createBbResService } from './bbres-service.mjs';
import { PROJECT_ROOT } from '../config/env.mjs';

const FAKE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function buildMockBbResFetch({ latestDate = 1780243200 } = {}) {
  // 构造 18 条登录 CG（用于验证超过 15 条的翻页与编号选图）
  const allCgs = [
    { id: 300, name: '万顷琉璃映于星瞳', date: latestDate, type: 'Spine' },
    { id: 301, name: '星河梦渡', date: 1778428800, type: 'Image' },
    { id: 299, name: '满彩同声', date: 1776787200, type: 'Spine' },
    { id: 287, name: '迷幻霓光', date: 1760025600, type: 'Spine' },
    { id: 259, name: '除夕贺图', date: 1738252800, type: 'Image' },
    { id: 251, name: '长空试的迷子集会', date: 1729612800, type: 'Spine' },
    ...Array.from({ length: 12 }, (_, i) => ({
      id: 200 - i,
      name: `琪亚娜回忆录${i + 1}`,
      date: 1700000000 - i * 86400,
      type: i % 2 === 0 ? 'Image' : 'Spine',
    })),
    { id: 2, name: '树荫下的少女', date: 1408636800, type: 'Image' },
  ];

  const kianaTag = [allCgs[4], allCgs[5], ...allCgs.slice(6, 18), allCgs[18]]; // 15 张
  const bronyaTag = [{ id: 299, name: '满彩同声', date: 1776787200, type: 'Spine' }];
  const factionCgs = [allCgs[1], { id: 14, name: '雷与火之歌', date: 1448812800, type: 'Image' }];
  const crossCgs = [allCgs[3], { id: 16, name: '血腥夜愿', date: 1451836800, type: 'Image' }];

  const scenes = ['CG001', 'CG003', 'CG10739', 'CG10740'];
  const figures = [
    { id: 101, name: '琪亚娜', path: 'fig_kiana_101' },
    { id: 1557, name: '', path: 'fig_unnamed' },
    { id: 1558, path: 'fig_missing_name' },
    { id: 1840, name: '拉妮艾特·网坛巨星', path: 'fig_lani_1840' },
    { id: 30570, name: '拉妮艾特', path: 'fig_lani_30570', faces: ['f1', 'f2', 'f3'] },
    { id: 31399, name: '拉妮艾特', path: 'fig_lani_31399', faces: ['f1', 'f2'] },
    { id: 31403, name: '圆舞仙星', path: 'fig_unique_31403' },
  ];

  const fourKoma = {
    title: '崩坏四格',
    chapters: [
      {
        title: '学园篇 第1期',
        date: '2014-07-16',
        volume: '学园篇',
        chapter: '1',
        section: '0',
        pages: [
          { path: '2014/2014-07-16 学园篇 1-1 序章.jpg', type: 'image' },
          { path: '2014/2014-07-16 学园篇 1-2 芽衣的午餐便当.jpg', type: 'image' },
        ],
      },
      {
        title: '新篇 第4期',
        date: '2023-11-01',
        volume: '新篇',
        chapter: '4',
        section: '0',
        pages: [
          { path: '2023/2023-11-01 新篇 4-1 万圣扮装大赛.png', type: 'image' },
        ],
      },
      {
        title: '新篇 第5期',
        date: '2023-12-15',
        volume: '新篇',
        chapter: '5',
        section: '',
        pages: [
          { path: '2023/2023-12-15 新篇 5-1 芽衣的次元攻势.png', type: 'image' },
        ],
      },
    ],
  };

  const requestedUrls = [];

  const fetchImpl = async url => {
    const u = String(url);
    requestedUrls.push(u);

    if (u.includes('/v1/cg/latest')) {
      return { ok: true, status: 200, async json() { return { code: 200, data: allCgs[0] }; } };
    }
    if (u.includes('/v1/cg/faction')) {
      return { ok: true, status: 200, async json() { return { code: 200, data: factionCgs }; } };
    }
    if (u.includes('/v1/cg/cross')) {
      return { ok: true, status: 200, async json() { return { code: 200, data: crossCgs }; } };
    }
    if (/\/v1\/cg\?page=(\d+)&pageSize=(\d+)/.test(u)) {
      const m = u.match(/page=(\d+)&pageSize=(\d+)/);
      const page = Number(m[1]);
      const size = Number(m[2]);
      const slice = allCgs.slice((page - 1) * size, page * size);
      return { ok: true, status: 200, async json() { return { code: 200, data: slice }; } };
    }
    if (/\/v1\/cg\/(\d+)$/.test(u)) {
      const id = Number(u.match(/\/v1\/cg\/(\d+)$/)[1]);
      const item = allCgs.find(x => x.id === id) || factionCgs.find(x => x.id === id) || crossCgs.find(x => x.id === id);
      if (!item) return { ok: false, status: 500, async json() { return { code: 500 }; } };
      return {
        ok: true,
        status: 200,
        async json() {
          return {
            code: 200,
            data: {
              ...item,
              tags: [],
              orig: `https://mock-r2.local/cg/orig/${item.id}.png`,
              thumbnail: `https://mock-r2.local/cg/thumb/${item.id}.webp`,
            },
          };
        },
      };
    }
    if (u.includes('/v1/tag?name=')) {
      const tag = decodeURIComponent(u.split('name=')[1]);
      const map = { 琪亚娜: kianaTag, 布洛妮娅: bronyaTag };
      return { ok: true, status: 200, async json() { return { code: 200, data: map[tag] || [] }; } };
    }
    if (u.endsWith('/cg/index.json')) {
      return { ok: true, status: 200, async json() { return scenes; } };
    }
    if (u.endsWith('/figure/index.min.json')) {
      return { ok: true, status: 200, async json() { return figures; } };
    }
    if (u.includes('/comic/') && u.endsWith('/index.json')) {
      return { ok: true, status: 200, async json() { return fourKoma; } };
    }
    if (/\.(?:png|jpe?g)(?:\?|$)/i.test(u)) {
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'image/png' }),
        async arrayBuffer() { return FAKE_PNG; },
      };
    }
    return { ok: false, status: 404, async json() { return { code: 404 }; } };
  };

  return { fetchImpl, requestedUrls };
}

function createMockMiyousheWithDate(postDateMs) {
  return createMiyousheService({
    cacheDir: path.join(os.tmpdir(), `bh2-mock-mys-date-${Date.now()}-${Math.random().toString(36).slice(2)}`),
    fetcher: {
      async getGuideList() {
        return {
          author: '攻略组崩崩泥头车',
          sections: [
            {
              key: 'cg',
              label: '版本CG更新',
              posts: [{ id: '109', title: '10月14日 13.4版本 CG&立绘更新', date: postDateMs }],
            },
            {
              key: 'art',
              label: '版本立绘更新',
              posts: [{ id: '111', title: '11月26日 13.4版本 立绘更新', date: postDateMs }],
            },
          ],
        };
      },
      async getGuidePost(id) {
        if (id === '109') {
          return {
            id: '109',
            title: '10月14日 13.4版本 CG&立绘更新',
            date: postDateMs,
            author: '_红豆_',
            url: 'https://www.miyoushe.com/bh2/article/109',
            images: ['https://upload-bbs.miyoushe.com/redbean-134-login.png'],
            ops: [
              { insert: { image: 'https://upload-bbs.miyoushe.com/redbean-134-login.png' }, attributes: { width: 2048, height: 1152 } },
            ],
          };
        }
        return {
          id,
          title: '11月26日 13.4版本 立绘更新',
          date: postDateMs,
          author: '_红豆_',
          url: `https://www.miyoushe.com/bh2/article/${id}`,
          images: ['https://upload-bbs.miyoushe.com/redbean-art.png'],
          ops: [
            { insert: { image: 'https://upload-bbs.miyoushe.com/redbean-art.png' }, attributes: { width: 1024, height: 1024 } },
          ],
        };
      },
      async getGuideImage(url) {
        return { buf: FAKE_PNG, type: 'image/jpeg', file: `/tmp/mock-${path.basename(url)}` };
      },
    },
  });
}

test('多源最新登录 CG 自动追新：对比米游社红豆与第三学园发布时间，谁更新发谁（纯图）', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-bbres-latest-'));
  try {
    // 场景 A：红豆 (2026-10-15) 比第三学园 (2026-05-31) 更新 -> 应发红豆纯图
    const mockA = buildMockBbResFetch({ latestDate: 1780243200 });
    const assistantA = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: path.join(tmpDir, 'guild-a'),
      miyousheService: createMockMiyousheWithDate(Date.parse('2026-10-15T00:00:00Z')),
      bbresService: createBbResService({
        cacheDir: path.join(tmpDir, 'cache-a'),
        localPackDirs: [],
        fetchImpl: mockA.fetchImpl,
      }),
    });
    const resA = await assistantA.handleMessage('cg');
    assert.equal(resA.text, '');
    assert.equal(resA.images.length, 1);
    assert.match(resA.images[0].url, /redbean-134-login\.png/);

    // 场景 B：第三学园更新到 2026-12-20，比红豆 (2026-10-15) 更新 -> 自动切第三学园原图
    const mockB = buildMockBbResFetch({ latestDate: Math.floor(Date.parse('2026-12-20T00:00:00Z') / 1000) });
    const assistantB = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: path.join(tmpDir, 'guild-b'),
      miyousheService: createMockMiyousheWithDate(Date.parse('2026-10-15T00:00:00Z')),
      bbresService: createBbResService({
        cacheDir: path.join(tmpDir, 'cache-b'),
        localPackDirs: [],
        fetchImpl: mockB.fetchImpl,
      }),
    });
    const resB = await assistantB.handleMessage('最新登录cg');
    assert.equal(resB.text, '');
    assert.equal(resB.images.length, 1);
    assert.match(resB.images[0].url, /\/cg\/orig\/300\.png/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('CG 检索、分类、剧情 CG、角色立绘搜索与《崩坏四格》：纯图直出 + 多结果编号选图与翻页', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-bbres-full-'));
  let clock = 2_000_000;
  try {
    const mock = buildMockBbResFetch();
    const bbres = createBbResService({
      cacheDir: path.join(tmpDir, 'cache'),
      localPackDirs: [],
      fetchImpl: mock.fetchImpl,
      random: () => 0,
      now: () => clock,
    });
    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: path.join(tmpDir, 'guild'),
      miyousheService: createMockMiyousheWithDate(Date.parse('2026-10-15T00:00:00Z')),
      bbresService: bbres,
      now: () => clock,
    });

    const ctxA = { adapter: 'onebot', groupId: '9001', userId: '101' };
    const ctxB = { adapter: 'onebot', groupId: '9001', userId: '202' };

    // 1. 闲聊防误触：普通包含 cg / 立绘 / 四格 / 下一页 的聊天一律静默
    for (const chat of ['这个cg好好看', '新立绘真不错', '看四格笑死我了', '下一页', '上一页', '1']) {
      assert.equal(await assistant.handleMessage(chat, ctxA), null, `不应误触闲聊: ${chat}`);
    }

    // 2. 精确单结果登录 CG（标题 / 编号 / 别名）-> 直接发纯图，无文字
    for (const cmd of ['cg #300', '查cg 星河梦渡', '板鸭cg', '随机cg']) {
      const res = await assistant.handleMessage(cmd, ctxA);
      assert.ok(res, `应响应 ${cmd}`);
      assert.equal(res.text, '', `${cmd} 应纯图`);
      assert.equal(res.images.length, 1);
      assert.ok(res.images[0].base64);
    }

    // 3. 命中多张登录 CG + 翻页 + 编号选图 + 按用户隔离 + 超时失效
    const allList = await assistant.handleMessage('全部cg', ctxA);
    assert.match(allList.text, /【全部登录CG】.*共 19 条，第 1\/2 页/);
    assert.match(allList.text, /1\. #300 万顷琉璃映于星瞳.*\[动态\]/);
    assert.match(allList.text, /「下一页」/);

    // 其他群员不能串号或翻页
    assert.equal(await assistant.handleMessage('1', ctxB), null);
    assert.equal(await assistant.handleMessage('下一页', ctxB), null);

    // 翻到第 2 页再选第 4 条（#2 树荫下的少女）
    const page2 = await assistant.handleMessage('下一页', ctxA);
    assert.match(page2.text, /第 2\/2 页/);
    assert.match(page2.text, /4\. #2 树荫下的少女/);

    const pickOld = await assistant.handleMessage('4', ctxA);
    assert.equal(pickOld.text, '');
    assert.equal(pickOld.images.length, 1);
    assert.match(pickOld.images[0].url, /\/cg\/orig\/2\.png/);

    // 拼音错别字兜底：查cg 其亚娜 -> 命中琪亚娜列表
    const fuzzyCg = await assistant.handleMessage('查cg 其亚娜', ctxA);
    assert.match(fuzzyCg.text, /猜你想找：琪亚娜/);
    assert.match(fuzzyCg.text, /#259 除夕贺图/);

    // 分类列表：阵营战cg / 联动cg
    const faction = await assistant.handleMessage('阵营战cg', ctxA);
    assert.match(faction.text, /【阵营战CG】/);
    assert.match(faction.text, /星河梦渡/);
    const pickFaction = await assistant.handleMessage('2', ctxA);
    assert.equal(pickFaction.text, '');
    assert.match(pickFaction.images[0].url, /\/cg\/orig\/14\.png/);

    const cross = await assistant.handleMessage('联动cg', ctxA);
    assert.match(cross.text, /【联动CG】/);
    assert.match(cross.text, /血腥夜愿/);

    // 4. 剧情 / 场景 CG：最新剧情cg / 随机剧情cg / 指定编号 / 列表选号
    const latestScene = await assistant.handleMessage('剧情cg', ctxA);
    assert.equal(latestScene.text, '');
    assert.match(latestScene.images[0].url, /CG10740\.png$/);

    const byCode = await assistant.handleMessage('cg CG003', ctxA);
    assert.equal(byCode.text, '');
    assert.match(byCode.images[0].url, /CG003\.png$/);

    const sceneList = await assistant.handleMessage('剧情cg列表', ctxA);
    assert.match(sceneList.text, /1\. CG10740/);
    const pickScene = await assistant.handleMessage('2', ctxA);
    assert.equal(pickScene.text, '');
    assert.match(pickScene.images[0].url, /CG10739\.png$/);

    // 5. 角色立绘搜索：多结果编号选图 + 单结果直出纯图 + 兼容原有「立绘更新 / 13.4立绘」
    const figList = await assistant.handleMessage('查立绘 拉妮艾特', ctxA);
    assert.match(figList.text, /【立绘查询：拉妮艾特】（共 3 条）/);
    assert.match(figList.text, /1\. #31399 拉妮艾特 \(2表情\)/);
    const pickFig = await assistant.handleMessage('1', ctxA);
    assert.equal(pickFig.text, '');
    assert.match(pickFig.images[0].url, /fig_lani_31399\.png$/);

    const figSingle = await assistant.handleMessage('立绘 圆舞仙星', ctxA);
    assert.equal(figSingle.text, '');
    assert.match(figSingle.images[0].url, /fig_unique_31403\.png$/);

    const figById = await assistant.handleMessage('立绘 #101', ctxA);
    assert.equal(figById.text, '');
    assert.match(figById.images[0].url, /fig_kiana_101\.png$/);

    const redbeanArt = await assistant.handleMessage('13.4立绘', ctxA);
    assert.equal(redbeanArt.text, '');
    assert.match(redbeanArt.images[0].url, /redbean-art\.png$/);

    // 6. 《崩坏四格》：随机 / 最新 / 按期号多话选号 / 按话号直出 / 按关键词搜
    for (const cmd of ['崩坏四格', '崩坏4格', '最新四格', '四格 1-2', '查4格 万圣']) {
      const res = await assistant.handleMessage(cmd, ctxA);
      assert.ok(res, `应响应 ${cmd}`);
      assert.equal(res.text, '', `${cmd} 应纯图`);
      assert.equal(res.images.length, 1);
    }

    const ch1List = await assistant.handleMessage('四格 1', ctxA);
    assert.match(ch1List.text, /【崩坏四格：1】（共 2 条）/);
    assert.match(ch1List.text, /1\. 学园篇 1-1 序章/);
    assert.match(ch1List.text, /2\. 学园篇 1-2 芽衣的午餐便当/);
    const pick4k = await assistant.handleMessage('2', ctxA);
    assert.equal(pick4k.text, '');
    assert.match(decodeURIComponent(pick4k.images[0].url), /芽衣的午餐便当\.jpg$/);

    const search4k = await assistant.handleMessage('四格 芽衣', ctxA);
    assert.match(search4k.text, /【崩坏四格：芽衣】（共 2 条）/);

    // 超过 1 分钟后选号会话自动失效
    clock += 61_000;
    assert.equal(await assistant.handleMessage('1', ctxA), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('本地解包图库（cache/local-cg-13.5）无缝接入：13.5 登录CG追新、全屏看板、阵营战、剧情CG与新增立绘优先命中', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bh2-local-cg-pack-'));
  try {
    const packDir = path.join(tmpDir, 'local-cg-13.5');
    const dLogin = path.join(packDir, '01_登录CG');
    const dPoster = path.join(packDir, '02_全屏CG看板_13.2-13.5');
    const dFig = path.join(packDir, '03_新增立绘_13.2-13.5');
    const dScene = path.join(packDir, '04_最新剧情CG_CG10600起');
    const dAct = path.join(packDir, '05_活动与DLC大图');
    for (const d of [dLogin, dPoster, dFig, dScene, dAct]) fs.mkdirSync(d, { recursive: true });

    fs.writeFileSync(path.join(dLogin, '02_13.5_雪鹿巡歌_圣诞登录CG_1920x1080.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dLogin, '03_13.5_幸腹飨宴_美食节阵营战登录CG_1920x1080.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dLogin, '05_13.4_海妖秘境_APK内置登录CG_2048x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dPoster, '2148_万顷琉璃映于星瞳_1024x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dPoster, '2197_巧莓精灵与烘焙沙龙_1024x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dPoster, '2236_无色辉火·休诊时的消遣_1024x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dFig, '2226_巫静妃·乾坤咖啡厅_1024x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dFig, '2253_巫静妃·摸鱼女仆_1024x1024.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dScene, 'CG10730_1280x720.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dScene, 'CG10740_2048x1152.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dScene, 'StoryCG_001_2048x2048.png'), FAKE_PNG);
    fs.writeFileSync(path.join(dAct, 'Anniversary13.0_2018x1337.png'), FAKE_PNG);
    fs.writeFileSync(
      path.join(packDir, 'index.json'),
      JSON.stringify({
        version: '13.5.8',
        fullcg_posters: [
          { id: 2148, name: '万顷琉璃映于星瞳', file: '2148_万顷琉璃映于星瞳_1024x1024.png' },
          { id: 2197, name: '巧莓精灵与烘焙沙龙', file: '2197_巧莓精灵与烘焙沙龙_1024x1024.png' },
          { id: 2236, name: '无色辉火·休诊时的消遣', file: '2236_无色辉火·休诊时的消遣_1024x1024.png' },
        ],
        new_figures: [
          { id: 2226, name: '巫静妃·乾坤咖啡厅', file: '2226_巫静妃·乾坤咖啡厅_1024x1024.png' },
          { id: 2253, name: '巫静妃·摸鱼女仆', file: '2253_巫静妃·摸鱼女仆_1024x1024.png' },
        ],
      }),
    );

    const mock = buildMockBbResFetch();
    const bbres = createBbResService({
      cacheDir: path.join(tmpDir, 'cache'),
      localPackDirs: [packDir],
      fetchImpl: mock.fetchImpl,
    });
    const assistant = createAssistant({
      root: PROJECT_ROOT,
      guildDataDir: path.join(tmpDir, 'guild'),
      miyousheService: createMockMiyousheWithDate(Date.parse('2026-10-15T00:00:00Z')),
      bbresService: bbres,
    });
    const ctx = { adapter: 'onebot', groupId: '9555', userId: '101' };

    // 1. cg 优先命中本地 13.5 雪鹿巡歌（高于 13.4 红豆帖）
    const latest = await assistant.handleMessage('cg', ctx);
    assert.equal(latest.text, '');
    assert.match(latest.images[0].localPath, /02_13\.5_雪鹿巡歌/);

    // 2. 13.5cg 列出本地 13.5 全部登录与看板 CG，选 2 直接出纯图
    const ver135 = await assistant.handleMessage('13.5cg', ctx);
    assert.match(ver135.text, /【13\.5.*开屏 CG】/);
    assert.match(ver135.text, /雪鹿巡歌/);
    assert.match(ver135.text, /幸腹飨宴/);
    assert.match(ver135.text, /无色辉火·休诊时的消遣/);
    const pick135 = await assistant.handleMessage('2', ctx);
    assert.equal(pick135.text, '');
    assert.match(pick135.images[0].localPath, /03_13\.5_幸腹飨宴/);

    // 2b. 历史版本（11.5cg）与年份（2014cg / 2024cg）按时间轴反查第三学园开屏 CG
    const ver115 = await assistant.handleMessage('11.5cg', ctx);
    assert.equal(ver115.text, '');
    assert.match(ver115.images[0].url, /\/cg\/orig\/251\.png/);

    const y2014 = await assistant.handleMessage('2014cg', ctx);
    assert.equal(y2014.text, '');
    assert.match(y2014.images[0].url, /\/cg\/orig\/2\.png/);

    // 2c. 宽泛关键词规则（如「有人发关键词1你回2」）绝不截胡内置指令「13.5cg」「11.5cg」，但精确等于「垃圾屋」仍优先覆盖
    const adminCtx = { ...ctx, senderRole: 'admin' };
    await assistant.handleMessage('有人发关键词1你回2', adminCtx);
    await assistant.handleMessage('有人发关键词垃圾屋你回自定义垃圾屋', adminCtx);
    const still135 = await assistant.handleMessage('13.5cg', ctx);
    assert.match(still135.text, /雪鹿巡歌/);
    const customTrash = await assistant.handleMessage('垃圾屋', ctx);
    assert.equal(customTrash.text, '自定义垃圾屋');
    const chatHit = await assistant.handleMessage('今天打了1把', ctx);
    assert.equal(chatHit.text, '2');

    // 3. 阵营战cg 自动把 13.5 幸腹飨宴排第 1
    const faction = await assistant.handleMessage('阵营战cg', ctx);
    assert.match(faction.text, /1\. 幸腹飨宴/);

    // 4. 全屏cg / 查cg 巧莓精灵 / cg #2236 直出本地看板原图
    const posters = await assistant.handleMessage('全屏cg', ctx);
    assert.match(posters.text, /#2236 无色辉火·休诊时的消遣/);
    const qiaomei = await assistant.handleMessage('查cg 巧莓精灵', ctx);
    assert.equal(qiaomei.text, '');
    assert.match(qiaomei.images[0].localPath, /2197_巧莓精灵与烘焙沙龙/);
    const byId = await assistant.handleMessage('cg #2236', ctx);
    assert.equal(byId.text, '');
    assert.match(byId.images[0].localPath, /2236_无色辉火/);

    // 5. 本地剧情 CG 补全（CG10730、StoryCG_001）与 0ms 直读本地更高清 CG10740
    const cg10730 = await assistant.handleMessage('cg CG10730', ctx);
    assert.equal(cg10730.text, '');
    assert.match(cg10730.images[0].localPath, /CG10730_1280x720\.png$/);
    const story001 = await assistant.handleMessage('cg StoryCG_001', ctx);
    assert.equal(story001.text, '');
    assert.match(story001.images[0].localPath, /StoryCG_001_2048x2048\.png$/);
    const latestScene = await assistant.handleMessage('剧情cg', ctx);
    assert.match(latestScene.images[0].localPath, /CG10740_2048x1152\.png$/);

    // 6. 13.5立绘 优先兜底本地 13.5 新增立绘 & 查立绘 巫静妃
    const ver135Art = await assistant.handleMessage('13.5立绘', ctx);
    assert.match(ver135Art.text, /【13\.5 版本新增立绘】/);
    assert.match(ver135Art.text, /#2253 巫静妃·摸鱼女仆/);
    const pickFig = await assistant.handleMessage('1', ctx);
    assert.equal(pickFig.text, '');
    assert.match(pickFig.images[0].localPath, /2253_巫静妃·摸鱼女仆/);

    // 7. 活动大图
    const actList = await assistant.handleMessage('活动大图', ctx);
    assert.equal(actList.text, '');
    assert.match(actList.images[0].localPath, /Anniversary13\.0/);

    // 同版本活动切换后，当前开屏排到首位，旧图仍可按列表序号选取。
    const indexPath = path.join(packDir, 'index.json');
    const manifest = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
    manifest.latest_login_cg = '03_13.5_幸腹飨宴_美食节阵营战登录CG_1920x1080.png';
    fs.writeFileSync(indexPath, JSON.stringify(manifest));
    await bbres.refreshAll();
    const updated = await assistant.handleMessage('最新cg', ctx);
    assert.equal(path.basename(updated.images[0].localPath), manifest.latest_login_cg);
    assert.equal((await bbres.getLatestLoginCg()).id, 'L135-3');
    const switched = await assistant.handleMessage('13.5cg', ctx);
    assert.match(switched.text, /1\. 幸腹飨宴.*\n2\. 雪鹿巡歌/);
    const previous = await assistant.handleMessage('2', ctx);
    assert.match(previous.images[0].localPath, /02_13\.5_雪鹿巡歌/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
