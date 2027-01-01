import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PROJECT_ROOT } from '../config/env.mjs';
import { buildCharTokens, computeFuzzySimilarity, stripConnectors } from './fuzzy-match.mjs';
import { loadLocalCgPacks } from './local-cg-pack.mjs';
import { resolveVersionWindow, resolveYearWindow } from './version-timeline.mjs';

const run = promisify(execFile);

const DEFAULT_API_BASE = 'https://bb-res-api.aaa1115910.dev';
const DEFAULT_STATIC_BASE = 'https://bb-res-static.aaa1115910.dev';

const INDEX_TTL_MS = 6 * 3600e3;
const COMIC_TTL_MS = 12 * 3600e3;
const DETAIL_TTL_MS = 24 * 3600e3;
const MAX_DIRECT_PNG_BYTES = 5 * 1024 * 1024; // 超过 5MB 的 PNG 自动转高画质 JPG，避免 QQ 上传超时

export const KNOWN_CG_CHARACTERS = [
  '琪亚娜', '芽衣', '布洛妮娅', '姬子', '德丽莎', '希儿', '九霄', '伊瑟琳',
  '符华', '辉火', '西琳', '丽塔', '宁蒂', '迦娜', '芙兰', '菲米莉丝',
  '诗音', '卡琳', '阿库莉亚', '红理惠', '杏', '时雨绮罗', '蒂亚拉',
  '拉妮艾特', '冰室蓝', '无色辉火', '蓬莱寺九霄',
];

const CHARACTER_ALIAS_MAP = {
  草履虫: '琪亚娜',
  kiana: '琪亚娜',
  雷电芽衣: '芽衣',
  mei: '芽衣',
  板鸭: '布洛妮娅',
  布洛尼亚: '布洛妮娅',
  bronya: '布洛妮娅',
  无量塔姬子: '姬子',
  德莉莎: '德丽莎',
  学园长: '德丽莎',
  大姨妈: '德丽莎',
  seele: '希儿',
  蓬莱寺九霄: '九霄',
  博士: '伊瑟琳',
  班长: '符华',
  赤鸢: '符华',
  无色辉火: '辉火',
  河豚: '西琳',
  空之律者: '西琳',
  拉尼艾特: '拉妮艾特',
  菲米丽丝: '菲米莉丝',
  阿库利亚: '阿库莉亚',
};

const FIGURE_ALIAS_EXPAND = {
  草履虫: ['琪亚娜'],
  kiana: ['琪亚娜'],
  雷电芽衣: ['芽衣'],
  mei: ['芽衣'],
  板鸭: ['布洛妮娅'],
  布洛尼亚: ['布洛妮娅'],
  bronya: ['布洛妮娅'],
  无量塔姬子: ['姬子'],
  德莉莎: ['德丽莎'],
  学园长: ['德丽莎'],
  大姨妈: ['德丽莎'],
  seele: ['希儿'],
  九霄: ['九霄', '蓬莱寺九霄'],
  蓬莱寺九霄: ['蓬莱寺九霄', '九霄'],
  博士: ['伊瑟琳'],
  班长: ['符华'],
  赤鸢: ['符华'],
  辉火: ['辉火', '无色辉火'],
  无色辉火: ['无色辉火', '辉火'],
  河豚: ['西琳'],
  空之律者: ['西琳'],
  拉尼艾特: ['拉妮艾特'],
  菲米丽丝: ['菲米莉丝'],
  阿库利亚: ['阿库莉亚'],
};

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

function detectImageExt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return '';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return '';
}

export function formatUnixDate(sec) {
  const n = Number(sec);
  if (!Number.isFinite(n) || n <= 0) return '';
  // 统一按北京时间（UTC+8）格式化日期，与国服版本上线日期对齐
  const d = new Date((n + 8 * 3600) * 1000);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

export function normalizeCharacterQuery(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  return CHARACTER_ALIAS_MAP[s] || CHARACTER_ALIAS_MAP[lower] || s;
}

export function isKnownCgCharacter(raw) {
  const s = String(raw || '').trim();
  if (!s) return false;
  const canonical = normalizeCharacterQuery(s);
  return KNOWN_CG_CHARACTERS.includes(s) || KNOWN_CG_CHARACTERS.includes(canonical);
}

function normalizeSearchKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·•・\-—_~～!！?？，,。.:：'"“”‘’()（）\[\]【】]/g, '');
}

function splitTokens(raw) {
  return String(raw || '')
    .trim()
    .split(/\s+/)
    .map(s => s.trim())
    .filter(Boolean);
}

function encodePathSegments(relPath) {
  return String(relPath || '')
    .split('/')
    .map(seg => encodeURIComponent(seg))
    .join('/');
}

function cleanFourKomaPageTitle(pagePath, chapter) {
  const base = path.basename(String(pagePath || '')).replace(/\.(?:png|jpe?g|webp|gif)$/i, '').trim();
  // 去掉开头日期如 "2014-07-16 "
  const noDate = base.replace(/^\d{4}-\d{2}-\d{2}\s+/, '').trim();
  if (noDate) return noDate;
  return chapter?.title || base;
}

function parseFourKomaIssueCode(pageTitle) {
  const m = String(pageTitle || '').match(/(?:^|[\s])(\d+)\s*[-－—]\s*(\d+)(?:\D|$)/);
  if (!m) return '';
  return `${Number(m[1])}-${Number(m[2])}`;
}

export function createBbResService({
  root = PROJECT_ROOT,
  cacheDir,
  localPackDirs = null,
  apiBase = DEFAULT_API_BASE,
  staticBase = DEFAULT_STATIC_BASE,
  fetchImpl = globalThis.fetch,
  random = Math.random,
  now = () => Date.now(),
} = {}) {
  const resolvedCacheDir = cacheDir || path.join(root, 'cache', 'bbres');
  let localPack = loadLocalCgPacks({ root, packDirs: localPackDirs });
  const headers = {
    'User-Agent': 'Mozilla/5.0 (bh2-guide-bot)',
    Referer: 'https://bb-res.aaa1115910.dev/',
  };

  const mem = {
    loginCgs: null,
    latestLoginCg: null,
    tags: new Map(),
    categories: new Map(),
    scenes: null,
    figures: null,
    fourKoma: null,
  };

  async function readCache(relPath, ttlMs) {
    const file = path.join(resolvedCacheDir, relPath);
    try {
      const raw = JSON.parse(await fs.readFile(file, 'utf8'));
      const fresh = ttlMs === Infinity || now() - Number(raw.fetchedAt || 0) < ttlMs;
      return { data: raw.data, fetchedAt: Number(raw.fetchedAt || 0), fresh };
    } catch {
      return null;
    }
  }

  async function writeCache(relPath, data) {
    const file = path.join(resolvedCacheDir, relPath);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify({ fetchedAt: now(), data }));
  }

  async function fetchJson(url, timeoutMs = 15000) {
    const res = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return res.json();
  }

  async function fetchApiData(endpoint, timeoutMs = 15000) {
    const body = await fetchJson(`${apiBase}${endpoint}`, timeoutMs);
    if (body && typeof body === 'object' && 'code' in body) {
      if (Number(body.code) !== 200) {
        throw new Error(body.message || `API code ${body.code}`);
      }
      return body.data;
    }
    return body;
  }

  async function cachedFetch(memKey, diskPath, ttlMs, loader, { force = false } = {}) {
    if (!force && memKey && mem[memKey] && now() - mem[memKey].fetchedAt < ttlMs) {
      return mem[memKey].data;
    }
    const disk = force ? null : await readCache(diskPath, ttlMs);
    if (disk?.fresh) {
      if (memKey) mem[memKey] = { data: disk.data, fetchedAt: disk.fetchedAt };
      return disk.data;
    }
    try {
      const data = await loader();
      await writeCache(diskPath, data);
      if (memKey) mem[memKey] = { data, fetchedAt: now() };
      return data;
    } catch (err) {
      const stale = disk || (await readCache(diskPath, Infinity));
      if (stale) {
        if (memKey) mem[memKey] = { data: stale.data, fetchedAt: stale.fetchedAt };
        return stale.data;
      }
      throw err;
    }
  }

  async function downloadAndCacheImage(url, cacheKey) {
    if (!url) return null;
    const safeKey = String(cacheKey || crypto.createHash('sha1').update(url).digest('hex'))
      .replace(/[^a-zA-Z0-9._-]/g, '_');
    const imgDir = path.join(resolvedCacheDir, 'img');

    for (const ext of ['png', 'jpg', 'gif']) {
      const candidate = path.join(imgDir, `${safeKey}.${ext}`);
      try {
        const buf = await fs.readFile(candidate);
        if (buf.length > 0) {
          return {
            url,
            mime: MIME_BY_EXT[ext],
            base64: buf.toString('base64'),
            localPath: candidate,
          };
        }
      } catch {}
    }

    const res = await fetchImpl(url, {
      headers,
      signal: AbortSignal.timeout(25000),
    });
    if (!res.ok) return null;
    let buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) return null;

    let ext = detectImageExt(buf);
    if (!ext) {
      const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
      if (ct.includes('png')) ext = 'png';
      else if (ct.includes('jpeg') || ct.includes('jpg')) ext = 'jpg';
      else if (ct.includes('webp')) ext = 'webp';
      else if (ct.includes('gif')) ext = 'gif';
      else ext = 'png';
    }

    await fs.mkdir(imgDir, { recursive: true });

    // NTQQ/iOS QQ 发 WebP 易出现空白框；超大 PNG 也转为高质量 JPG 加快上传
    const needConvertToJpg =
      process.platform === 'darwin' &&
      (ext === 'webp' || (ext === 'png' && buf.length > MAX_DIRECT_PNG_BYTES));

    if (needConvertToJpg) {
      const tmpIn = path.join(imgDir, `${safeKey}.tmp.${ext}`);
      const outJpg = path.join(imgDir, `${safeKey}.jpg`);
      try {
        await fs.writeFile(tmpIn, buf);
        await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', tmpIn, '--out', outJpg], {
          timeout: 20000,
        });
        const converted = await fs.readFile(outJpg);
        if (converted.length > 0) {
          buf = converted;
          ext = 'jpg';
        }
      } catch {
        // 转换失败则按原格式落盘
      } finally {
        await fs.rm(tmpIn, { force: true }).catch(() => {});
      }
    }

    const finalPath = path.join(imgDir, `${safeKey}.${ext}`);
    await fs.writeFile(finalPath, buf);
    return {
      url,
      mime: MIME_BY_EXT[ext] || 'image/png',
      base64: buf.toString('base64'),
      localPath: finalPath,
    };
  }

  function normalizeCgSummary(item) {
    return {
      id: Number(item.id),
      name: String(item.name || '').trim(),
      date: Number(item.date) || 0,
      dateText: formatUnixDate(item.date),
      type: String(item.type || 'Image'),
    };
  }

  async function readLocalImagePayload(filePath, cacheKey = '') {
    if (!filePath) return null;
    try {
      let buf = await fs.readFile(filePath);
      if (buf.length === 0) return null;
      let ext = detectImageExt(buf) || path.extname(filePath).slice(1).toLowerCase() || 'png';
      if (ext === 'jpeg') ext = 'jpg';

      // 若本地文件为 WebP 或超大 PNG（> 5MB），转高质量 JPG 落入 bbres/img 缓存避免 QQ 兼容或超时问题
      const needConvert =
        process.platform === 'darwin' &&
        (ext === 'webp' || (ext === 'png' && buf.length > MAX_DIRECT_PNG_BYTES));

      if (needConvert) {
        const imgDir = path.join(resolvedCacheDir, 'img');
        const safeKey = String(
          cacheKey || `local-${crypto.createHash('sha1').update(filePath).digest('hex').slice(0, 16)}`,
        ).replace(/[^a-zA-Z0-9._-]/g, '_');
        const outJpg = path.join(imgDir, `${safeKey}.jpg`);
        try {
          const cached = await fs.readFile(outJpg);
          if (cached.length > 0) {
            return { url: filePath, mime: 'image/jpeg', base64: cached.toString('base64'), localPath: outJpg };
          }
        } catch {}
        try {
          await fs.mkdir(imgDir, { recursive: true });
          await run('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '92', filePath, '--out', outJpg], {
            timeout: 20000,
          });
          const converted = await fs.readFile(outJpg);
          if (converted.length > 0) {
            return { url: filePath, mime: 'image/jpeg', base64: converted.toString('base64'), localPath: outJpg };
          }
        } catch {}
      }

      return {
        url: filePath,
        mime: MIME_BY_EXT[ext] || 'image/png',
        base64: buf.toString('base64'),
        localPath: filePath,
      };
    } catch {
      return null;
    }
  }

  function mergeLocalIntoLoginCgs(remoteList = []) {
    if (!localPack?.loaded) return remoteList;
    const remoteNormNames = new Set(remoteList.map(x => normalizeSearchKey(x.name)));
    const localEntries = [...localPack.loginCgs];

    for (const poster of localPack.fullCgPosters) {
      const pNorm = normalizeSearchKey(poster.name);
      // 跳过已在第三学园拥有 2K 横版的同名条目（如「万顷琉璃映于星瞳」「流光影像」等）
      const duplicatedInRemote =
        remoteNormNames.has(pNorm) ||
        [...remoteNormNames].some(rn => rn.length >= 4 && (pNorm.endsWith(rn) || rn.endsWith(pNorm)));
      if (!duplicatedInRemote) {
        localEntries.push(poster);
      }
    }

    return [...localEntries, ...remoteList];
  }

  // ==================== 1. 登录背景 CG（/cg + 本地解包图库） ====================

  async function getAllLoginCgs({ force = false } = {}) {
    let remote = [];
    try {
      remote = await cachedFetch(
        'loginCgs',
        'login-cgs.json',
        INDEX_TTL_MS,
        async () => {
          const seen = new Map();
          const pageSize = 20;
          const maxPages = 40;
          const batchSize = 4;

          for (let start = 1; start <= maxPages; start += batchSize) {
            const pages = Array.from({ length: batchSize }, (_, i) => start + i);
            const results = await Promise.all(
              pages.map(p =>
                fetchApiData(`/v1/cg?page=${p}&pageSize=${pageSize}`)
                  .then(d => (Array.isArray(d) ? d : []))
                  .catch(() => []),
              ),
            );
            let reachedEnd = false;
            for (const rows of results) {
              if (rows.length < pageSize) reachedEnd = true;
              for (const row of rows) {
                const norm = normalizeCgSummary(row);
                if (norm.id > 0 && !seen.has(norm.id)) {
                  seen.set(norm.id, norm);
                }
              }
            }
            if (reachedEnd) break;
          }

          return [...seen.values()].sort((a, b) => b.date - a.date || b.id - a.id);
        },
        { force },
      );
    } catch (err) {
      if (!localPack?.loaded) throw err;
    }

    return mergeLocalIntoLoginCgs(remote);
  }

  async function getLoginCgDetail(id, { force = false } = {}) {
    const numId = Number(id);
    if (!Number.isInteger(numId) || numId <= 0) return null;
    const diskPath = path.join('cg-detail', `${numId}.json`);
    const cached = force ? null : await readCache(diskPath, DETAIL_TTL_MS);
    if (cached?.fresh && cached.data) return cached.data;

    try {
      const data = await fetchApiData(`/v1/cg/${numId}`);
      if (!data || !data.id) return null;
      const detail = {
        id: Number(data.id),
        name: String(data.name || '').trim(),
        date: Number(data.date) || 0,
        dateText: formatUnixDate(data.date),
        type: String(data.type || 'Image'),
        tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
        spine: String(data.spine || ''),
        resolution: data.resolution || null,
        orig: String(data.orig || ''),
        thumbnail: String(data.thumbnail || ''),
      };
      await writeCache(diskPath, detail);
      return detail;
    } catch {
      const stale = await readCache(diskPath, Infinity);
      return stale?.data || null;
    }
  }

  async function getLoginCgImagePayload(idOrItem, { force = false } = {}) {
    if (idOrItem && typeof idOrItem === 'object') {
      if (idOrItem.filePath) {
        return readLocalImagePayload(idOrItem.filePath, `local-cg-${idOrItem.localId || idOrItem.id}`);
      }
      idOrItem = idOrItem.id;
    }
    const numId = Number(idOrItem);
    if (!Number.isInteger(numId) || numId <= 0) return null;

    // 若数字 ID 命中本地全屏 CG 看板（如 #2236 / #2224）优先直读本地高清原图
    const localPoster = localPack?.fullCgPosters?.find(p => p.id === numId);
    if (localPoster?.filePath) {
      return readLocalImagePayload(localPoster.filePath, `local-poster-${numId}`);
    }

    const cacheKey = `cg-${numId}`;

    // 若本地图片已缓存且非强刷，直接零网络读盘秒返
    if (!force) {
      const imgDir = path.join(resolvedCacheDir, 'img');
      for (const ext of ['png', 'jpg', 'gif']) {
        const candidate = path.join(imgDir, `${cacheKey}.${ext}`);
        try {
          const buf = await fs.readFile(candidate);
          if (buf.length > 0) {
            return {
              mime: MIME_BY_EXT[ext],
              base64: buf.toString('base64'),
              localPath: candidate,
              url: `${apiBase}/v1/cg/${numId}`,
            };
          }
        } catch {}
      }
    }

    // R2 预签名 URL 有 7 天有效期，拉图前若 detail 过期或下载失败自动重拉一次 detail 刷新签名
    let detail = await getLoginCgDetail(numId, { force });
    if (!detail) return null;
    let img = await downloadAndCacheImage(detail.orig || detail.thumbnail, cacheKey);
    if (!img && !force) {
      detail = await getLoginCgDetail(numId, { force: true });
      if (detail) {
        img = await downloadAndCacheImage(detail.orig || detail.thumbnail, cacheKey);
      }
    }
    return img;
  }

  async function getLatestLoginCg({ force = false } = {}) {
    // 优先使用本地图库的当前开屏，附带版本号供多源比对
    const topLocal = localPack?.loginCgs?.find(c => !c.isClassic);
    if (topLocal?.filePath) {
      const img = await readLocalImagePayload(topLocal.filePath, `local-login-${topLocal.order}`);
      if (img) {
        return {
          ...topLocal,
          version: topLocal.version || localPack.highestMajorMinor || '',
          dateMs: topLocal.dateMs || localPack.highestPackMtimeMs || now(),
          isLocalPack: true,
          images: [img],
        };
      }
    }

    const latest = await cachedFetch(
      'latestLoginCg',
      'latest-login-cg.json',
      INDEX_TTL_MS,
      async () => {
        try {
          const d = await fetchApiData('/v1/cg/latest');
          if (d?.id) return normalizeCgSummary(d);
        } catch {}
        const all = await getAllLoginCgs({ force });
        return all[0] || null;
      },
      { force },
    );
    if (!latest) return null;
    const img = await getLoginCgImagePayload(latest, { force });
    return {
      ...latest,
      dateMs: latest.date * 1000,
      images: img ? [img] : [],
    };
  }

  async function getTagLoginCgs(tagName, { force = false } = {}) {
    const tag = String(tagName || '').trim();
    if (!tag) return [];
    if (!force && mem.tags.has(tag)) {
      const entry = mem.tags.get(tag);
      if (now() - entry.fetchedAt < INDEX_TTL_MS) return entry.data;
    }
    const tagHash = crypto.createHash('sha1').update(tag).digest('hex').slice(0, 16);
    const diskPath = path.join('tags', `${tagHash}.json`);
    const disk = force ? null : await readCache(diskPath, INDEX_TTL_MS);
    if (disk?.fresh) {
      mem.tags.set(tag, { data: disk.data, fetchedAt: disk.fetchedAt });
      return disk.data;
    }
    try {
      const rows = await fetchApiData(`/v1/tag?name=${encodeURIComponent(tag)}`);
      const normalized = (Array.isArray(rows) ? rows : [])
        .map(normalizeCgSummary)
        .filter(x => x.id > 0)
        .sort((a, b) => b.date - a.date || b.id - a.id);
      await writeCache(diskPath, normalized);
      mem.tags.set(tag, { data: normalized, fetchedAt: now() });
      return normalized;
    } catch {
      const stale = disk || (await readCache(diskPath, Infinity));
      if (stale) {
        mem.tags.set(tag, { data: stale.data, fetchedAt: stale.fetchedAt });
        return stale.data;
      }
      return [];
    }
  }

  async function getCategoryLoginCgs(category, { force = false } = {}) {
    const cat = String(category || '').toLowerCase();
    if (cat === 'all') {
      return getAllLoginCgs({ force });
    }
    if (cat === 'poster' || cat === 'fullcg') {
      return [...(localPack?.fullCgPosters || [])];
    }
    if (cat === 'local_login') {
      return [...(localPack?.loginCgs || [])];
    }
    if (cat === 'activity') {
      return [...(localPack?.activities || [])];
    }
    if (cat === 'spine') {
      const all = await getAllLoginCgs({ force });
      return all.filter(x => String(x.type).toLowerCase() === 'spine');
    }
    if (cat !== 'faction' && cat !== 'cross') return [];

    const localFaction = cat === 'faction' ? (localPack?.loginCgs || []).filter(x => x.isFaction) : [];

    if (!force && mem.categories.has(cat)) {
      const entry = mem.categories.get(cat);
      if (now() - entry.fetchedAt < INDEX_TTL_MS) return [...localFaction, ...entry.data];
    }
    const diskPath = `category-${cat}.json`;
    const disk = force ? null : await readCache(diskPath, INDEX_TTL_MS);
    if (disk?.fresh) {
      mem.categories.set(cat, { data: disk.data, fetchedAt: disk.fetchedAt });
      return [...localFaction, ...disk.data];
    }
    try {
      const rows = await fetchApiData(`/v1/cg/${cat}`);
      const normalized = (Array.isArray(rows) ? rows : [])
        .map(normalizeCgSummary)
        .filter(x => x.id > 0)
        .sort((a, b) => b.date - a.date || b.id - a.id);
      await writeCache(diskPath, normalized);
      mem.categories.set(cat, { data: normalized, fetchedAt: now() });
      return [...localFaction, ...normalized];
    } catch {
      const stale = disk || (await readCache(diskPath, Infinity));
      return [...localFaction, ...(stale?.data || [])];
    }
  }

  function getLocalVersionCgs(ver) {
    const target = String(ver || '').trim();
    if (!target || !localPack?.loaded) return [];
    const logins = localPack.loginCgs.filter(c => c.version === target);
    const posters = localPack.fullCgPosters.filter(p => p.version === target);
    return [...logins, ...posters];
  }

  function getLocalVersionFigures(ver) {
    const target = String(ver || '').trim();
    if (!target || !localPack?.loaded) return [];
    return localPack.figures.filter(f => f.version === target);
  }

  async function getCgsByVersion(rawVer, { force = false } = {}) {
    const ver = String(rawVer || '').trim();
    const localHits = getLocalVersionCgs(ver);
    const win = resolveVersionWindow(ver);

    let timelineHits = [];
    if (win) {
      try {
        const all = await getAllLoginCgs({ force });
        timelineHits = all.filter(item => {
          if (item.filePath) return false;
          const sec = Number(item.date) || 0;
          return sec >= win.startSec && sec <= win.endSec;
        });
      } catch {}
    }

    const items = [...localHits, ...timelineHits];
    return {
      items,
      window: win,
      hasLocal: localHits.length > 0,
    };
  }

  async function getCgsByYear(rawYear, { force = false } = {}) {
    const win = resolveYearWindow(rawYear);
    if (!win) return { items: [], window: null };
    const all = await getAllLoginCgs({ force });
    const yearStr = String(win.year);
    const items = all.filter(item => {
      const sec = Number(item.date) || 0;
      if (sec > 0) return sec >= win.startSec && sec <= win.endSec;
      return String(item.dateText || '').includes(yearStr);
    });
    return { items, window: win };
  }

  async function searchLoginCgs(rawQuery, { force = false } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return { items: [], fuzzy: false };

    // 按年份查询（如 2020 / 2018年）
    const yearWin = resolveYearWindow(q);
    if (yearWin) {
      const res = await getCgsByYear(q, { force });
      return { items: res.items, fuzzy: false, label: `${yearWin.year}年` };
    }

    // 按历史版本号查询（如 10.0 / 11.5 / 8.x）
    if (/^v?\d{1,2}\.(?:\d{1,2}|x)$/i.test(q)) {
      const res = await getCgsByVersion(q, { force });
      if (res.items.length > 0) {
        const label = res.window?.title ? `${res.window.version}（${res.window.title}）` : q;
        return { items: res.items, fuzzy: false, label };
      }
    }

    // 专题类别直达
    if (/^(?:阵营战|阵营)$/.test(q)) {
      return { items: await getCategoryLoginCgs('faction', { force }), fuzzy: false, label: '阵营战' };
    }
    if (/^(?:联动|合作)$/.test(q)) {
      return { items: await getCategoryLoginCgs('cross', { force }), fuzzy: false, label: '联动' };
    }
    if (/^(?:动态|spine)$/i.test(q)) {
      return { items: await getCategoryLoginCgs('spine', { force }), fuzzy: false, label: '动态' };
    }

    // 精确编号（#300 或 #2236 等纯数字）
    const idMatch = q.match(/^#?(\d{1,5})$/);
    if (idMatch) {
      const numId = Number(idMatch[1]);
      const localPoster = localPack?.fullCgPosters?.find(p => p.id === numId);
      if (localPoster) return { items: [localPoster], fuzzy: false };
      const all = await getAllLoginCgs({ force });
      const exact = all.find(x => Number(x.id) === numId);
      if (exact) return { items: [exact], fuzzy: false };
      const detail = await getLoginCgDetail(numId, { force });
      if (detail) return { items: [normalizeCgSummary(detail)], fuzzy: false };
      return { items: [], fuzzy: false };
    }

    const tokens = splitTokens(q);
    const canonicalSingle = tokens.length === 1 ? normalizeCharacterQuery(tokens[0]) : '';

    const [all, tagHitsPrimary, tagHitsAlt] = await Promise.all([
      getAllLoginCgs({ force }),
      canonicalSingle && canonicalSingle.length <= 12 ? getTagLoginCgs(canonicalSingle, { force }) : Promise.resolve([]),
      tokens.length === 1 && canonicalSingle !== tokens[0] && tokens[0].length <= 12
        ? getTagLoginCgs(tokens[0], { force })
        : Promise.resolve([]),
    ]);

    const merged = new Map();
    const keyOf = item => (item.localId ? item.localId : `remote:${item.id}`);
    const addHit = (item, priority, orderBoost = 0) => {
      const k = keyOf(item);
      const prev = merged.get(k);
      if (!prev || priority > prev.priority) {
        merged.set(k, { item, priority, orderBoost });
      }
    };

    for (const item of [...tagHitsPrimary, ...tagHitsAlt]) {
      addHit(item, 2, 0);
    }

    const normTokens = tokens.map(t => normalizeSearchKey(normalizeCharacterQuery(t)));
    const rawNormTokens = tokens.map(normalizeSearchKey);

    for (const item of all) {
      const hay = normalizeSearchKey(item.searchText || item.name);
      const normName = normalizeSearchKey(item.name);
      const exactTitle = tokens.length === 1 && (normName === normTokens[0] || normName === rawNormTokens[0]);
      const allMatch = tokens.every((_, idx) => {
        const nt = normTokens[idx];
        const rt = rawNormTokens[idx];
        return (nt && hay.includes(nt)) || (rt && hay.includes(rt));
      });
      const isLocal = Boolean(item.filePath);
      if (exactTitle) addHit(item, isLocal ? 5 : 4, isLocal ? 1 : 0);
      else if (allMatch) {
        const hasTagHits = tagHitsPrimary.length > 0 || tagHitsAlt.length > 0;
        addHit(item, isLocal ? 3.5 : (hasTagHits ? 2 : 3), isLocal ? 1 : 0);
      }
    }

    // 也支持按名称命中本地 05_活动与DLC大图（仅在常规未命中或精确匹配时补充）
    for (const act of localPack?.activities || []) {
      const hay = normalizeSearchKey(act.name);
      const allMatch = rawNormTokens.every(rt => rt && hay.includes(rt));
      if (allMatch) addHit(act, 2.5, 0);
    }

    if (merged.size > 0) {
      const items = [...merged.values()]
        .sort(
          (a, b) =>
            b.priority - a.priority ||
            b.orderBoost - a.orderBoost ||
            (Number(b.item.sortWeight) || 0) - (Number(a.item.sortWeight) || 0) ||
            (Number(b.item.date) || 0) - (Number(a.item.date) || 0) ||
            (Number(b.item.id) || 0) - (Number(a.item.id) || 0),
        )
        .map(x => x.item);
      return { items, fuzzy: false };
    }

    // 拼音 / 错别字模糊兜底：先试角色名，再试全量 CG 标题
    const qTokens = buildCharTokens(stripConnectors(q));
    if (qTokens.length >= 2) {
      let bestChar = '';
      let bestCharScore = 0;
      for (const ch of KNOWN_CG_CHARACTERS) {
        const s = computeFuzzySimilarity(qTokens, buildCharTokens(ch));
        if (s > bestCharScore) {
          bestCharScore = s;
          bestChar = ch;
        }
      }
      if (bestChar && bestCharScore >= 0.7) {
        const charHits = await getTagLoginCgs(normalizeCharacterQuery(bestChar), { force });
        if (charHits.length > 0) {
          return { items: charHits, fuzzy: true, suggestion: bestChar };
        }
      }

      const minScore = qTokens.length === 2 ? 0.72 : 0.6;
      const fuzzyHits = [];
      for (const item of all) {
        const score = computeFuzzySimilarity(qTokens, buildCharTokens(item.name));
        if (score >= minScore) fuzzyHits.push({ item, score });
      }
      if (fuzzyHits.length > 0) {
        fuzzyHits.sort((a, b) => b.score - a.score || b.item.date - a.item.date);
        return { items: fuzzyHits.slice(0, 20).map(x => x.item), fuzzy: true };
      }
    }

    return { items: [], fuzzy: false };
  }

  async function getRandomLoginCg({ force = false } = {}) {
    const all = await getAllLoginCgs({ force });
    if (!all.length) return null;
    const idx = Math.floor(random() * all.length) % all.length;
    const item = all[idx];
    const img = await getLoginCgImagePayload(item, { force });
    return { ...item, images: img ? [img] : [] };
  }

  // ==================== 2. 场景 / 剧情 CG（/scene + 本地 04_最新剧情CG） ====================

  async function getSceneList({ force = false } = {}) {
    let remote = [];
    try {
      remote = await cachedFetch(
        'scenes',
        'scenes.json',
        INDEX_TTL_MS,
        async () => {
          const list = await fetchJson(`${staticBase}/cg/index.json`);
          return Array.isArray(list) ? list.map(String).filter(Boolean) : [];
        },
        { force },
      );
    } catch (err) {
      if (!localPack?.localScenes?.length) throw err;
    }

    if (!localPack?.localScenes?.length) return remote;

    const seen = new Set(remote.map(c => c.toUpperCase()));
    const extraNumeric = [];
    const extraOther = [];
    for (const entry of localPack.localScenes) {
      const up = entry.code.toUpperCase();
      if (seen.has(up)) continue;
      seen.add(up);
      if (/^CG\d+$/i.test(entry.code)) extraNumeric.push(entry.code);
      else extraOther.push(entry.code);
    }

    // 合并所有 CG<数字> 按编号有序（保持 CG10740 等最大编号在末尾），非 CG 数字的 StoryCG_* 放在常规 CG 之前避免顶掉最新主线 CG
    const allCgNumeric = [...remote.filter(c => /^CG\d+$/i.test(c)), ...extraNumeric].sort((a, b) => {
      const na = Number((a.match(/^CG(\d+)$/i) || [])[1]) || 0;
      const nb = Number((b.match(/^CG(\d+)$/i) || [])[1]) || 0;
      return na - nb;
    });
    const remoteOther = remote.filter(c => !/^CG\d+$/i.test(c));
    return [...remoteOther, ...extraOther, ...allCgNumeric];
  }

  async function getSceneImagePayload(code) {
    const clean = String(code || '').trim();
    if (!clean) return null;
    const localHit = localPack?.sceneFileMap?.get(clean.toUpperCase());
    if (localHit?.filePath) {
      const localImg = await readLocalImagePayload(localHit.filePath, `local-scene-${localHit.code}`);
      if (localImg) return localImg;
    }
    const url = `${staticBase}/cg/${encodeURIComponent(clean)}.png`;
    return downloadAndCacheImage(url, `scene-${clean}`);
  }

  async function getLatestScene({ force = false } = {}) {
    const list = await getSceneList({ force });
    if (!list.length) return null;
    const code = list[list.length - 1];
    const img = await getSceneImagePayload(code);
    return { code, images: img ? [img] : [] };
  }

  async function getRandomScene({ force = false } = {}) {
    const list = await getSceneList({ force });
    if (!list.length) return null;
    const idx = Math.floor(random() * list.length) % list.length;
    const code = list[idx];
    const img = await getSceneImagePayload(code);
    return { code, images: img ? [img] : [] };
  }

  async function findScenes(rawCode, { force = false } = {}) {
    const q = String(rawCode || '').trim().toUpperCase().replace(/^#/, '');
    const list = await getSceneList({ force });
    if (!q) return [...list].reverse();
    const withPrefix = q.startsWith('CG') ? q : `CG${q}`;
    const exact = list.find(c => c.toUpperCase() === withPrefix || c.toUpperCase() === q);
    if (exact) return [exact];
    const digits = q.replace(/^CG/, '');
    return list.filter(c => c.toUpperCase().includes(digits)).reverse();
  }

  // ==================== 3. 角色 / 剧情立绘（/figure + 本地 03_新增立绘） ====================

  async function getFigureList({ force = false } = {}) {
    let remote = [];
    try {
      remote = await cachedFetch(
        'figures',
        'figures.json',
        INDEX_TTL_MS,
        async () => {
          const list = await fetchJson(`${staticBase}/figure/index.min.json`);
          if (!Array.isArray(list)) return [];
          return list
            .filter(x => x && x.path)
            .map(x => ({
              id: Number(x.id),
              name: String(x.name || '').trim(),
              path: String(x.path).trim(),
              faceCount: Array.isArray(x.faces) ? x.faces.length : 0,
            }));
        },
        { force },
      );
    } catch (err) {
      if (!localPack?.figures?.length) throw err;
    }

    if (!localPack?.figures?.length) return remote;
    const localIds = new Set(localPack.figures.map(f => f.id));
    return [...localPack.figures, ...remote.filter(f => !localIds.has(f.id))];
  }

  async function getFigureImagePayload(fig) {
    if (!fig) return null;
    if (fig.filePath) {
      return readLocalImagePayload(fig.filePath, `local-fig-${fig.id || fig.name}`);
    }
    if (!fig.path) return null;
    const url = `${staticBase}/figure/${encodeURIComponent(fig.path)}.png`;
    return downloadAndCacheImage(url, `fig-${fig.id || fig.path}`);
  }

  async function searchFigures(rawQuery, { force = false } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return { items: [], fuzzy: false };
    const list = await getFigureList({ force });

    // 按 ID 精确查
    const idMatch = q.match(/^#?(\d{1,6})$/);
    if (idMatch) {
      const numId = Number(idMatch[1]);
      const hit = list.find(f => f.id === numId);
      return { items: hit ? [hit] : [], fuzzy: false };
    }

    const tokens = splitTokens(q);
    const expandedTokenGroups = tokens.map(tok => {
      const lower = tok.toLowerCase();
      const alts = FIGURE_ALIAS_EXPAND[tok] || FIGURE_ALIAS_EXPAND[lower] || [tok];
      return [...new Set([tok, ...alts].map(normalizeSearchKey).filter(Boolean))];
    });

    const scored = [];
    for (const fig of list) {
      if (!fig.name) continue;
      const normName = normalizeSearchKey(fig.name);
      const matched = expandedTokenGroups.every(group => group.some(alt => normName.includes(alt)));
      if (!matched) continue;

      const isExact = tokens.length === 1 && expandedTokenGroups[0].some(alt => normName === alt);
      const isPrefix = tokens.length === 1 && expandedTokenGroups[0].some(alt => normName.startsWith(alt));
      scored.push({
        fig,
        isExact: isExact ? 1 : 0,
        isPrefix: isPrefix ? 1 : 0,
      });
    }

    if (scored.length > 0) {
      scored.sort(
        (a, b) =>
          b.isExact - a.isExact ||
          b.isPrefix - a.isPrefix ||
          (b.fig.filePath ? 1 : 0) - (a.fig.filePath ? 1 : 0) ||
          b.fig.id - a.fig.id,
      );
      return { items: scored.map(x => x.fig), fuzzy: false };
    }

    // 拼音 / 错别字纠错兜底
    const qTokens = buildCharTokens(stripConnectors(q));
    if (qTokens.length >= 2) {
      const minScore = qTokens.length === 2 ? 0.72 : 0.62;
      const fuzzyHits = [];
      for (const fig of list) {
        if (!fig.name) continue;
        const score = computeFuzzySimilarity(qTokens, buildCharTokens(fig.name));
        if (score >= minScore) fuzzyHits.push({ fig, score });
      }
      if (fuzzyHits.length > 0) {
        fuzzyHits.sort((a, b) => b.score - a.score || b.fig.id - a.fig.id);
        return { items: fuzzyHits.slice(0, 30).map(x => x.fig), fuzzy: true };
      }
    }

    return { items: [], fuzzy: false };
  }

  async function getRandomFigure({ force = false } = {}) {
    const list = await getFigureList({ force });
    const pool = list.filter(f => f.name);
    if (!pool.length) return null;
    const idx = Math.floor(random() * pool.length) % pool.length;
    const fig = pool[idx];
    const img = await getFigureImagePayload(fig);
    return { ...fig, images: img ? [img] : [] };
  }

  // ==================== 4. 《崩坏四格》（/comic/崩坏四格） ====================

  async function getFourKomaData({ force = false } = {}) {
    return cachedFetch(
      'fourKoma',
      'fourkoma.json',
      COMIC_TTL_MS,
      async () => {
        const raw = await fetchJson(`${staticBase}/comic/${encodeURIComponent('崩坏四格')}/index.json`);
        const chapters = Array.isArray(raw?.chapters) ? raw.chapters : [];
        const episodes = [];
        let globalIdx = 0;

        chapters.forEach((ch, chIdx) => {
          const pages = Array.isArray(ch.pages) ? ch.pages : [];
          pages.forEach((pg, pgIdx) => {
            if (!pg?.path) return;
            globalIdx += 1;
            const title = cleanFourKomaPageTitle(pg.path, ch);
            episodes.push({
              seq: globalIdx,
              chapterIndex: chIdx + 1,
              pageIndex: pgIdx + 1,
              chapterTitle: String(ch.title || '').trim(),
              volume: String(ch.volume || '').trim(),
              chapterNo: String(ch.chapter || '').trim(),
              issueCode: parseFourKomaIssueCode(title),
              date: String(ch.date || '').trim(),
              title,
              path: String(pg.path),
            });
          });
        });

        return {
          totalChapters: chapters.length,
          episodes,
        };
      },
      { force },
    );
  }

  async function getFourKomaImagePayload(ep) {
    if (!ep?.path) return null;
    const encoded = encodePathSegments(ep.path);
    const url = `${staticBase}/comic/${encodeURIComponent('崩坏四格')}/${encoded}`;
    const key = `4koma-${crypto.createHash('sha1').update(ep.path).digest('hex').slice(0, 16)}`;
    return downloadAndCacheImage(url, key);
  }

  async function getRandomFourKoma({ force = false } = {}) {
    const data = await getFourKomaData({ force });
    const eps = data?.episodes || [];
    if (!eps.length) return null;
    const idx = Math.floor(random() * eps.length) % eps.length;
    const ep = eps[idx];
    const img = await getFourKomaImagePayload(ep);
    return { ...ep, images: img ? [img] : [] };
  }

  async function getLatestFourKoma({ force = false } = {}) {
    const data = await getFourKomaData({ force });
    const eps = data?.episodes || [];
    if (!eps.length) return null;
    const ep = eps[eps.length - 1];
    const img = await getFourKomaImagePayload(ep);
    return { ...ep, images: img ? [img] : [] };
  }

  async function searchFourKoma(rawQuery, { force = false } = {}) {
    const q = String(rawQuery || '').trim();
    const data = await getFourKomaData({ force });
    const eps = data?.episodes || [];
    if (!q) return { items: [...eps].reverse(), fuzzy: false, totalChapters: data?.totalChapters || 0 };

    // 精确话号如 "1-2" 或 "5-1"
    const issueMatch = q.match(/^(\d{1,3})\s*[-－—]\s*(\d{1,2})$/);
    if (issueMatch) {
      const code = `${Number(issueMatch[1])}-${Number(issueMatch[2])}`;
      const hits = eps.filter(e => e.issueCode === code);
      if (hits.length > 0) return { items: hits, fuzzy: false };
    }

    // 按期号如 "1" / "第1期" / "#321"
    const chMatch = q.match(/^(?:第\s*)?#?(\d{1,3})\s*(?:期|话)?$/);
    if (chMatch) {
      const num = Number(chMatch[1]);
      const byIndex = eps.filter(e => e.chapterIndex === num);
      if (byIndex.length > 0) return { items: byIndex, fuzzy: false };
      const byChapterNo = eps.filter(e => Number(e.chapterNo) === num);
      if (byChapterNo.length > 0) return { items: byChapterNo, fuzzy: false };
      return { items: [], fuzzy: false };
    }

    const tokens = splitTokens(q);
    const expandedGroups = tokens.map(tok => {
      const lower = tok.toLowerCase();
      const alts = FIGURE_ALIAS_EXPAND[tok] || FIGURE_ALIAS_EXPAND[lower] || [tok];
      return [...new Set([tok, ...alts].map(normalizeSearchKey).filter(Boolean))];
    });

    const hits = [];
    for (const ep of eps) {
      const hay = normalizeSearchKey(`${ep.title} ${ep.chapterTitle} ${ep.volume} ${ep.date}`);
      const ok = expandedGroups.every(group => group.some(alt => hay.includes(alt)));
      if (ok) hits.push(ep);
    }

    if (hits.length > 0) {
      // 如果搜的是篇名（如 学园篇 / 新篇）按时间正序方便连看，否则按最新倒序
      const isVolumeQuery = tokens.length === 1 && /篇$/.test(tokens[0]);
      return { items: isVolumeQuery ? hits : [...hits].reverse(), fuzzy: false };
    }

    const qTokens = buildCharTokens(stripConnectors(q));
    if (qTokens.length >= 2) {
      const minScore = qTokens.length === 2 ? 0.72 : 0.6;
      const fuzzyHits = [];
      for (const ep of eps) {
        const score = computeFuzzySimilarity(qTokens, buildCharTokens(ep.title));
        if (score >= minScore) fuzzyHits.push({ ep, score });
      }
      if (fuzzyHits.length > 0) {
        fuzzyHits.sort((a, b) => b.score - a.score || b.ep.seq - a.ep.seq);
        return { items: fuzzyHits.slice(0, 30).map(x => x.ep), fuzzy: true };
      }
    }

    return { items: [], fuzzy: false };
  }

  async function refreshAll() {
    localPack = loadLocalCgPacks({ root, packDirs: localPackDirs });
    mem.loginCgs = null;
    mem.latestLoginCg = null;
    mem.tags.clear();
    mem.categories.clear();
    mem.scenes = null;
    mem.figures = null;
    mem.fourKoma = null;
    const [cgs, scenes, figures, fourKoma] = await Promise.all([
      getAllLoginCgs({ force: true }),
      getSceneList({ force: true }),
      getFigureList({ force: true }),
      getFourKomaData({ force: true }),
    ]);
    return {
      loginCgCount: cgs.length,
      sceneCount: scenes.length,
      figureCount: figures.length,
      fourKomaCount: fourKoma?.episodes?.length || 0,
      localVersion: localPack.highestVersion || '',
    };
  }

  return {
    getAllLoginCgs,
    getLoginCgDetail,
    getLoginCgImagePayload,
    getLatestLoginCg,
    getTagLoginCgs,
    getCategoryLoginCgs,
    getLocalVersionCgs,
    getLocalVersionFigures,
    getCgsByVersion,
    getCgsByYear,
    getLocalPackInfo: () => localPack,
    searchLoginCgs,
    getRandomLoginCg,
    getSceneList,
    getSceneImagePayload,
    getLatestScene,
    getRandomScene,
    findScenes,
    getFigureList,
    getFigureImagePayload,
    searchFigures,
    getRandomFigure,
    getFourKomaData,
    getFourKomaImagePayload,
    getRandomFourKoma,
    getLatestFourKoma,
    searchFourKoma,
    refreshAll,
  };
}
