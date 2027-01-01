/**
 * 《崩坏学园2》国服历代版本上线时间轴（1.0 ~ 13.5）
 * 用于将用户输入的版本号（如 10.0 / 11.5 / 8.3 / 5.0）映射为对应的时间窗口，
 * 从而反查第三学园（bb-res）全历史开屏 CG 库中该版本周期内的登录背景 CG。
 */

export const BH2_VERSION_TIMELINE = [
  // 1.x ~ 6.x（主要大版本及已考证子版本锚点，其余子版本按所属大版本区间线性插值）
  { version: '1.0', date: '2014-01-26', title: '公测启航' },
  { version: '1.2', date: '2014-07-01', title: '早期版本' },
  { version: '2.0', date: '2015-04-01', title: '使魔来袭' },
  { version: '2.5', date: '2015-10-01', title: '早期资料片' },
  { version: '3.0', date: '2016-03-10', title: '神格觉醒' },
  { version: '3.1', date: '2016-04-28', title: '3.1版本' },
  { version: '3.5', date: '2016-10-01', title: '3.5版本' },
  { version: '4.0', date: '2017-03-09', title: '同构时空' },
  { version: '4.1', date: '2017-04-27', title: '绝境与狙击' },
  { version: '4.5', date: '2017-09-20', title: '4.5版本' },
  { version: '5.0', date: '2018-03-09', title: '圣痕觉醒' },
  { version: '5.4', date: '2018-08-15', title: '5.4版本' },
  { version: '6.0', date: '2019-03-06', title: '迷失之歌' },
  { version: '6.1', date: '2019-04-11', title: '无色辉火登场' },
  { version: '6.5', date: '2019-09-02', title: '6.5版本' },
  { version: '6.7', date: '2019-11-07', title: '6.7版本' },

  // 7.x（2020）
  { version: '7.0', date: '2020-02-20', title: '7.0版本' },
  { version: '7.1', date: '2020-03-31', title: '7.1版本' },
  { version: '7.2', date: '2020-04-30', title: '7.2版本' },
  { version: '7.3', date: '2020-06-04', title: '7.3版本' },
  { version: '7.4', date: '2020-07-02', title: '7.4版本' },
  { version: '7.5', date: '2020-08-11', title: '消逝之芯' },
  { version: '7.6', date: '2020-09-17', title: '破碎战区' },
  { version: '7.7', date: '2020-10-22', title: '迷途倦梦' },
  { version: '7.8', date: '2020-11-26', title: 'HOUKAI CROSS 2020' },

  // 8.x（2021 - 2022初）
  { version: '8.0', date: '2021-02-03', title: '巴比伦映像' },
  { version: '8.1', date: '2021-03-17', title: '明日之虹' },
  { version: '8.2', date: '2021-05-06', title: '学园绮谭' },
  { version: '8.3', date: '2021-06-16', title: '探索夏之岛' },
  { version: '8.4', date: '2021-08-04', title: '幻海苍域' },
  { version: '8.5', date: '2021-09-15', title: '全域联结' },
  { version: '8.6', date: '2021-10-27', title: '幽夜新章' },
  { version: '8.7', date: '2021-12-08', title: '死境逆刃' },
  { version: '8.8', date: '2022-01-19', title: '少女魔法论' },

  // 9.x（2022 - 2023初）
  { version: '9.0', date: '2022-03-09', title: '八周年庆典' },
  { version: '9.1', date: '2022-04-20', title: '诗音登场' },
  { version: '9.2', date: '2022-06-01', title: '传承篇' },
  { version: '9.3', date: '2022-07-13', title: '逐梦影世界' },
  { version: '9.4', date: '2022-08-24', title: '未来如风' },
  { version: '9.5', date: '2022-10-12', title: '追想故事书' },
  { version: '9.6', date: '2022-11-23', title: 'miHoYo CROSS 2022' },
  { version: '9.7', date: '2023-01-04', title: '神罪永劫' },
  { version: '9.8', date: '2023-02-22', title: '坠向星途' },

  // 10.x（2023 - 2024初）
  { version: '10.0', date: '2023-04-06', title: '再见崩坏' },
  { version: '10.1', date: '2023-05-17', title: '永无岛剧场' },
  { version: '10.2', date: '2023-06-28', title: '超日常夏日之旅' },
  { version: '10.3', date: '2023-08-09', title: '所存之都' },
  { version: '10.4', date: '2023-09-20', title: '长空开学季' },
  { version: '10.5', date: '2023-11-08', title: '言心互鸣' },
  { version: '10.6', date: '2023-12-20', title: '学园新星' },
  { version: '10.7', date: '2024-01-31', title: '新春版本' },

  // 11.x（2024 - 2025初）
  { version: '11.0', date: '2024-03-20', title: '十周年庆典' },
  { version: '11.1', date: '2024-04-29', title: '焚城为诗' },
  { version: '11.2', date: '2024-06-05', title: '月照弦音' },
  { version: '11.3', date: '2024-07-24', title: '炽夏追逐戏' },
  { version: '11.4', date: '2024-09-04', title: '心械绚烂之地' },
  { version: '11.5', date: '2024-10-23', title: '行歌漫步' },
  { version: '11.6', date: '2024-12-04', title: '深空回忆' },
  { version: '11.7', date: '2025-01-22', title: '飚速少女' },

  // 12.x（2025 - 2026初）
  { version: '12.0', date: '2025-03-12', title: 'L的肖像' },
  { version: '12.1', date: '2025-04-23', title: '风光霁月' },
  { version: '12.2', date: '2025-06-18', title: '夏日幻梦' },
  { version: '12.3', date: '2025-08-06', title: '泪之彼岸' },
  { version: '12.4', date: '2025-09-24', title: '缪斯魅影' },
  { version: '12.5', date: '2025-11-19', title: '祈愿绘空' },
  { version: '12.6', date: '2026-01-07', title: '绒冬之约' },

  // 13.x（2026）
  { version: '13.0', date: '2026-03-05', title: '乌合之心' },
  { version: '13.1', date: '2026-04-22', title: '花影缤纷' },
  { version: '13.2', date: '2026-06-17', title: '激浪盛夏' },
  { version: '13.3', date: '2026-08-12', title: '糖霜絮语' },
  { version: '13.4', date: '2026-10-14', title: '烈火新生' },
  { version: '13.5', date: '2026-12-16', title: '幸腹飨宴 / 雪鹿巡歌' },
];

const DAY_SEC = 86400;

function parseCstDateSec(dateStr) {
  return Math.floor(Date.parse(`${dateStr}T00:00:00+08:00`) / 1000);
}

function formatCstDate(sec) {
  return new Date((sec + 8 * 3600) * 1000).toISOString().slice(0, 10);
}

function parseVerParts(ver) {
  const m = String(ver || '').trim().match(/^(\d{1,2})\.(\d{1,2})$/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), key: `${Number(m[1])}.${Number(m[2])}` };
}

const INDEXED = BH2_VERSION_TIMELINE.map(item => ({
  ...item,
  ...parseVerParts(item.version),
  sec: parseCstDateSec(item.date),
})).sort((a, b) => a.sec - b.sec);

/**
 * 解析崩坏学园2 版本号对应的时间区间（Unix 秒，含前 3 天预热缓冲）。
 * 支持具体小版本（如 10.0 / 11.5 / 4.3）和整大版本（如 10 / 10.x）。
 */
export function resolveVersionWindow(rawVer) {
  const cleaned = String(rawVer || '').trim().toLowerCase().replace(/^v/, '');
  if (!cleaned) return null;

  // 1. 整大版本（如 10 / 10.x / 8.x）
  const majorOnly = cleaned.match(/^(\d{1,2})(?:\.x)?$/);
  if (majorOnly) {
    const major = Number(majorOnly[1]);
    const entries = INDEXED.filter(e => e.major === major);
    if (!entries.length) return null;
    const first = entries[0];
    const nextMajor = INDEXED.find(e => e.major > major);
    const startSec = first.sec - 3 * DAY_SEC;
    const endSec = nextMajor ? nextMajor.sec - 2 * DAY_SEC : first.sec + 365 * DAY_SEC;
    return {
      version: `${major}.x`,
      title: `${major}.x 全版本`,
      startDate: formatCstDate(first.sec),
      endDate: formatCstDate(endSec),
      startSec,
      endSec,
      approximate: false,
    };
  }

  // 2. 精确命中版本表
  const parsed = parseVerParts(cleaned);
  if (!parsed) return null;
  const idx = INDEXED.findIndex(e => e.major === parsed.major && e.minor === parsed.minor);
  if (idx >= 0) {
    const cur = INDEXED[idx];
    const next = INDEXED[idx + 1] || null;
    const startSec = cur.sec - 3 * DAY_SEC;
    let endSec;
    if (next && next.major === cur.major && next.minor - cur.minor > 1) {
      // 早期相邻锚点跨多个小版本（如 5.0 -> 5.4）时，按单版本平均时长切分窗口
      const avgStep = Math.round((next.sec - cur.sec) / (next.minor - cur.minor));
      endSec = cur.sec + Math.max(35 * DAY_SEC, Math.min(60 * DAY_SEC, avgStep)) - 2 * DAY_SEC;
    } else {
      endSec = next ? next.sec - 2 * DAY_SEC : cur.sec + 70 * DAY_SEC;
    }
    return {
      version: cur.key,
      title: cur.title,
      startDate: cur.date,
      endDate: formatCstDate(endSec),
      startSec,
      endSec,
      approximate: false,
    };
  }

  // 3. 未精确收录的早期中间小版本（如 4.3 / 5.6 / 6.3）：在同大版本相邻锚点之间插值估算
  const sameMajor = INDEXED.filter(e => e.major === parsed.major);
  if (!sameMajor.length) return null;
  const nextMajor = INDEXED.find(e => e.major > parsed.major);
  const maxMinorEstimate = Math.max(8, sameMajor[sameMajor.length - 1].minor + 1);
  if (parsed.minor > maxMinorEstimate + 1) return null;

  let prev = null;
  let next = null;
  for (const e of sameMajor) {
    if (e.minor < parsed.minor) prev = e;
    else if (e.minor > parsed.minor && !next) next = e;
  }
  const lower = prev || sameMajor[0];
  const upperSec = next ? next.sec : (nextMajor ? nextMajor.sec : lower.sec + 365 * DAY_SEC);
  const upperMinor = next ? next.minor : maxMinorEstimate;
  const ratio = Math.max(0, Math.min(1, (parsed.minor - lower.minor) / Math.max(1, upperMinor - lower.minor)));
  const estStart = Math.round(lower.sec + ratio * (upperSec - lower.sec));
  const stepSec = Math.round((upperSec - lower.sec) / Math.max(1, upperMinor - lower.minor));
  const estEnd = estStart + Math.max(30 * DAY_SEC, Math.min(60 * DAY_SEC, stepSec));

  return {
    version: parsed.key,
    title: `${parsed.key} 时期`,
    startDate: formatCstDate(estStart),
    endDate: formatCstDate(estEnd),
    startSec: estStart - 5 * DAY_SEC,
    endSec: estEnd + 3 * DAY_SEC,
    approximate: true,
  };
}

/**
 * 解析年份区间（2014 ~ 2030）
 */
export function resolveYearWindow(rawYear) {
  const m = String(rawYear || '').trim().match(/^(20[1-3]\d)\s*年?$/);
  if (!m) return null;
  const year = Number(m[1]);
  if (year < 2014 || year > 2030) return null;
  return {
    year,
    startDate: `${year}-01-01`,
    endDate: `${year}-12-31`,
    startSec: parseCstDateSec(`${year}-01-01`),
    endSec: parseCstDateSec(`${year}-12-31`) + DAY_SEC - 1,
  };
}
