import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { createFactionService } from './faction-service.mjs';
import { createAssistant } from './query-router.mjs';

const at = time => Date.parse(`2026-12-31T${time}:00+08:00`);
const first = ['12-31 18:10', 3600, 3622, 3300];
const second = ['12-31 18:20', 3780, 3697, 3450];
const expected = [
  '阵营战实时分数线：',
  '暗光: 3780 (+180 ~18:10)',
  '巫静妃: 3697 (+75 ~18:10)',
  '德丽莎: 3450 (+150 ~18:10)',
  '更新时间：12-31 18:20',
].join('\n');

function response(...samples) {
  const factions = {};
  // 特意打乱阵营顺序，模拟第三方改变 JSON 字段顺序。
  for (const i of [3, 1, 2]) {
    factions[`faction${i}`] = {
      factionId: i,
      factionName: ['暗光', '巫静妃', '德丽莎'][i - 1],
      data: samples.map(row => ({ time: row[0], point: row[i] })),
    };
  }
  return { ok: true, json: async () => ({ factions }) };
}

test('群指令按原样返回三方分数，兼容前缀且不拦截阵营战 CG 或其他机器人的分数播报', async () => {
  let calls = 0;
  const factionService = createFactionService({
    now: () => at('18:21'),
    fetchImpl: async () => { calls++; return response(second, first); },
  });
  const bot = createAssistant({
    prefix: '',
    guildDataDir: path.join(os.tmpdir(), `bh2-no-guild-${randomUUID()}`),
    factionService,
    bbresService: {
      getCategoryLoginCgs: async () => [{ name: '幸腹飨宴' }, { name: '星河梦渡' }],
    },
  });
  const ctx = { adapter: 'onebot', userId: '1', groupId: '1' };
  const send = text => bot.handleMessage(text, ctx);
  assert.match((await send('群指令')).text, /阵营战分数线/);
  assert.match((await send('阵营战cg')).text, /【阵营战CG】/);
  assert.equal(await send('今天开始打阵营战了'), null);
  assert.equal(await send(expected), null);
  assert.equal(calls, 0);
  const result = await Promise.all(['阵营战', '/阵营战分数线', '阵营战实物线', '阵营战实时分数线'].map(send));
  for (const reply of result) assert.deepEqual(reply, { text: expected, images: [] });
  assert.equal(calls, 1);
});

test('漏报、无效值、未来记录和乱序不影响最近两个完整轮次', async () => {
  const svc = createFactionService({
    now: () => at('18:31'),
    fetchImpl: async () => response(
      second, first, second, ['12-31 18:40', 1, 2, 3], ['12-31 18:30', 4000, null, 3700],
      ['12-31 18:25', 4000, -1, 3700], ['12-31 18:29', 4000, '', 3700],
    ),
  });
  assert.equal(await svc.queryScores(), expected);
});

test('跨年按北京时间排序，缺轮次取实际比较时间，零分和下降照实显示', async () => {
  const svc = createFactionService({
    now: () => Date.parse('2027-01-01T00:11:00+08:00'),
    fetchImpl: async () => response(['1-1 0:10', 0, 11, 20], ['12-31 23:50', 0, 12, 18]),
  });
  const reply = await svc.queryScores();
  assert.match(reply, /暗光: 0 \(\+0 ~23:50\)/);
  assert.match(reply, /巫静妃: 11 \(-1 ~23:50\)/);
  assert.match(reply, /更新时间：01-01 00:10/);
});

test('按轮次刷新，首轮无虚构涨幅，源站落后或断网不覆盖本地完整快照', async t => {
  const cacheFile = path.join(os.tmpdir(), `bh2-score-${randomUUID()}.json`);
  t.after(() => { if (fs.existsSync(cacheFile)) fs.unlinkSync(cacheFile); });
  let time = at('18:11');
  const now = () => time;
  let calls = 0;
  const fetchImpl = async () => ++calls === 2 ? response(first, second) : response(first);
  const svc = createFactionService({ cacheFile, now, fetchImpl });
  assert.match(await svc.queryScores(), /暗光: 3600\n/);
  time = at('18:19');
  await svc.queryScores();
  assert.equal(calls, 1);
  time = at('18:21');
  assert.equal(await svc.queryScores(), expected);
  time = at('18:31');
  assert.match(await svc.queryScores(), /缓存.*\n暗光: 3780/);
  const offline = createFactionService({ cacheFile, now, fetchImpl: async () => { throw Error('offline'); } });
  assert.match(await offline.queryScores(), /缓存.*\n暗光: 3780/);
});

test('无有效来源、数据延迟、赛季结束时均不报实时分数', async () => {
  let time = at('18:41');
  const now = () => time;
  const bad = createFactionService({ now, fetchImpl: async () => ({ ok: false, status: 503 }) });
  assert.match(await bad.queryScores(), /暂时无法获取/);
  const old = createFactionService({ now, fetchImpl: async () => response(first, second) });
  assert.match(await old.queryScores(), /更新延迟/);
  time = Date.parse('2027-01-18T00:01:00+08:00');
  assert.match(await old.queryScores(), /活动已结束/);
});
