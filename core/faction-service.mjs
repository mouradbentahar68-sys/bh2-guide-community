import fs from 'node:fs';
import path from 'node:path';

// 搞事学园《幸腹飨宴》公开折线图。源数据的时间只有月日和时分，按本期北京时间补全年份。
const SEASON = '20262';
const PAGE = `https://redbean.tech/worldbattle/${SEASON}`;
const DATA_URL = `https://api-1256168079.cos.ap-chengdu.myqcloud.com/faction/${SEASON}/data.json`;
const NAMES = ['暗光', '巫静妃', '德丽莎'];
const START = Date.parse('2026-12-31T12:00:00+08:00');
const END = Date.parse('2027-01-18T00:00:00+08:00');
const MINUTE = 60_000;
const ROUND = 10 * MINUTE;

function formatTime(at) {
  return new Date(at + 8 * 60 * MINUTE).toISOString().slice(5, 16).replace('T', ' ');
}

function parseTime(value) {
  const m = /^(12|0?1)-(\d{1,2}) (\d{1,2}):(\d{1,2})$/.exec(value);
  if (!m) return NaN;
  const [month, day, hour, minute] = m.slice(1).map(Number);
  if (day < 1 || day > 31 || hour > 23 || minute > 59) return NaN;
  return Date.UTC(month === 12 ? 2026 : 2027, month - 1, day, hour - 8, minute);
}

function validPoint(n) {
  return Number.isSafeInteger(n) && n >= 0;
}

function validRow(row, now) {
  return Number.isSafeInteger(row?.at) && row.at >= START && row.at <= Math.min(now, END)
    && Array.isArray(row.points) && row.points.length === NAMES.length && row.points.every(validPoint);
}

// 只比较三方都已上报的轮次，避免部分更新时把不同时间的分数拼在一起。
function readRows(doc, now) {
  const byTime = new Map();
  for (const faction of Object.values(doc?.factions || {})) {
    const index = NAMES.indexOf(faction?.factionName);
    if (index < 0 || !Array.isArray(faction.data)) continue;
    for (const entry of faction.data) {
      const at = parseTime(entry?.time);
      if (!Number.isFinite(at) || !validPoint(entry?.point)) continue;
      if (!byTime.has(at)) byTime.set(at, { at, points: Array(NAMES.length).fill(null) });
      byTime.get(at).points[index] = entry.point;
    }
  }
  return [...byTime.values()].filter(row => validRow(row, now)).sort((a, b) => b.at - a.at).slice(0, 2);
}

function formatScores([latest, previous], now, failed) {
  if (!latest) return '阵营战分数线暂时无法获取，请稍后再试。';
  const title = now >= END ? '幸腹飨宴分数线（活动已结束）'
    : failed ? '阵营战分数线（上次缓存）'
    : now - latest.at >= 2 * ROUND ? '阵营战分数线（更新延迟）'
    : '阵营战实时分数线';
  const lines = [`${title}：`];
  const previousTime = previous && formatTime(previous.at).slice(-5);
  for (const [i, name] of NAMES.entries()) {
    let line = `${name}: ${latest.points[i]}`;
    if (previous) {
      const delta = latest.points[i] - previous.points[i];
      line += ` (${delta >= 0 ? '+' : ''}${delta} ~${previousTime})`;
    }
    lines.push(line);
  }
  lines.push(`更新时间：${formatTime(latest.at)}`);
  return lines.join('\n');
}

export function createFactionService({
  root, cacheFile = root && path.join(root, 'cache', `faction-${SEASON}.json`),
  fetchImpl = globalThis.fetch, now = Date.now,
} = {}) {
  let rows = [];
  let nextCheck = 0;
  let pending = null;
  let failed = false;

  if (cacheFile && fs.existsSync(cacheFile)) {
    try {
      const saved = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (saved.season === SEASON && Array.isArray(saved.rows)) {
        rows = saved.rows.filter(row => validRow(row, now())).sort((a, b) => b.at - a.at).slice(0, 2);
        if (rows.length) nextCheck = rows[0].at + ROUND + 5000;
      }
    } catch { /* 缓存损坏时重新取榜 */ }
  }

  async function refresh() {
    try {
      const res = await fetchImpl(DATA_URL, {
        headers: { Referer: PAGE },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const fresh = readRows(await res.json(), now());
      if (!fresh.length || (rows.length && fresh[0].at < rows[0].at)) throw new Error('无完整新记录');
      if (fresh.length === 1) {
        const previous = rows.find(row => row.at < fresh[0].at);
        if (previous) fresh.push(previous);
      }
      const changed = JSON.stringify(rows) !== JSON.stringify(fresh);
      rows = fresh;
      failed = false;
      if (cacheFile && changed) {
        try {
          fs.mkdirSync(path.dirname(cacheFile), { recursive: true });
          const tmp = `${cacheFile}.${process.pid}.tmp`;
          fs.writeFileSync(tmp, JSON.stringify({ season: SEASON, rows }));
          fs.renameSync(tmp, cacheFile);
        } catch { /* 只读目录仍可使用内存结果 */ }
      }
    } catch {
      failed = true;
    }
    // 正常时复用到下一轮预计发布时间，延迟或请求失败时限制重试频率。
    const at = now();
    const expected = rows.length ? rows[0].at + ROUND + 5000 : 0;
    nextCheck = !failed && expected > at ? expected : at + MINUTE;
    if (!failed && at >= END) nextCheck = at + 60 * MINUTE;
  }

  async function queryScores() {
    if (now() < START) return '幸腹飨宴阵营战尚未开始。';
    if (now() >= nextCheck) {
      pending ??= refresh().finally(() => { pending = null; });
      await pending;
    }
    return formatScores(rows, now(), failed);
  }

  return { queryScores };
}
