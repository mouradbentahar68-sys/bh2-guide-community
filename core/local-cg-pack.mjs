import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config/env.mjs';

const IMG_EXT_RE = /\.(?:png|jpe?g|webp|gif)$/i;

function compareSemverDesc(a, b) {
  const pa = String(a || '').split('.').map(n => Number(n) || 0);
  const pb = String(b || '').split('.').map(n => Number(n) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function extractVersionTag(str) {
  const m = String(str || '').match(/(\d{1,2}\.\d{1,2}(?:\.\d+)?)/);
  return m ? m[1] : '';
}

function majorMinor(ver) {
  const m = String(ver || '').match(/^(\d{1,2}\.\d{1,2})/);
  return m ? m[1] : '';
}

function parseLoginCgFilename(fileName, packVersion, latestLoginCg) {
  const stem = fileName.replace(IMG_EXT_RE, '');
  const noSize = stem.replace(/_\d{3,4}x\d{3,4}$/i, '');
  const parts = noSize.split('_').filter(Boolean);

  let order = 0;
  let idx = 0;
  if (parts[0] && /^\d{1,3}$/.test(parts[0])) {
    order = Number(parts[0]);
    idx = 1;
  }

  let version = '';
  let isClassic = false;
  if (parts[idx]) {
    if (/^\d{1,2}\.\d{1,2}$/.test(parts[idx])) {
      version = parts[idx];
      idx += 1;
    } else if (/^\d{1,2}\.x$/i.test(parts[idx])) {
      version = parts[idx];
      idx += 1;
    } else if (parts[idx] === '经典') {
      isClassic = true;
      idx += 1;
    }
  }

  const labelParts = parts.slice(idx).filter(p => !/^(?:APK内置)?登录CG$/i.test(p));
  const rawTitle = labelParts.join('·') || noSize;
  const name = rawTitle.replace(/登录CG$/i, '').trim() || rawTitle;
  const fullText = `${version} ${parts.slice(idx).join(' ')}`.trim();

  // 同版本优先展示索引指定的当前开屏，其余按原序号排列，保留原图 ID。
  const rank = fileName === latestLoginCg ? -1 : order;
  let sortWeight = 0;
  if (!isClassic && /^\d{1,2}\.\d{1,2}$/.test(version)) {
    const [maj, min] = version.split('.').map(Number);
    sortWeight = maj * 10000 + min * 100 - rank;
  } else if (!isClassic && /^\d{1,2}\.x$/i.test(version)) {
    const maj = Number(version.split('.')[0]) || 13;
    sortWeight = maj * 10000 + 45 - rank;
  } else if (!isClassic && packVersion) {
    const [maj, min] = majorMinor(packVersion).split('.').map(Number);
    sortWeight = (maj || 0) * 10000 + (min || 0) * 100 - rank;
  } else {
    sortWeight = 1000 - order;
  }

  const isFaction = /阵营战/.test(fullText);
  return {
    id: `L${majorMinor(packVersion).replace('.', '') || '0'}-${order || 0}`,
    localId: `login:${fileName}`,
    order,
    version,
    isClassic,
    isFaction,
    name,
    rawName: noSize,
    searchText: `${name} ${fullText} ${version ? `${version}版本` : ''}`.trim(),
    type: 'LocalLogin',
    dateText: version ? `${version}登录` : (isClassic ? '经典登录' : `${majorMinor(packVersion)}登录`),
    sortWeight,
  };
}

function parseNumberedPosterOrFigure(fileName, meta = null) {
  const stem = fileName.replace(IMG_EXT_RE, '');
  const noSize = stem.replace(/_\d{3,4}x\d{3,4}$/i, '');
  const m = noSize.match(/^(\d{3,6})_(.+)$/);
  const id = Number(meta?.id) || (m ? Number(m[1]) : 0);
  const name = String(meta?.name || (m ? m[2] : noSize)).trim();
  const w = Number(meta?.w) || 0;
  const h = Number(meta?.h) || 0;
  return { id, name, w, h };
}

function parseSceneCode(fileName) {
  const stem = fileName.replace(IMG_EXT_RE, '');
  const noSize = stem.replace(/_\d{3,4}x\d{3,4}$/i, '');
  return noSize.trim();
}

function findSubDir(packDir, prefixOrPattern) {
  try {
    const entries = fs.readdirSync(packDir, { withFileTypes: true });
    const hit = entries.find(e => e.isDirectory() && prefixOrPattern.test(e.name));
    return hit ? path.join(packDir, hit.name) : '';
  } catch {
    return '';
  }
}

function listImages(dir) {
  if (!dir || !fs.existsSync(dir)) return [];
  try {
    return fs
      .readdirSync(dir)
      .filter(f => IMG_EXT_RE.test(f) && !f.startsWith('.'))
      .sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }));
  } catch {
    return [];
  }
}

/**
 * 扫描本地解包 CG / 立绘资源包（如 cache/local-cg-13.5/）。
 * 目录不存在时返回空结构，完全不影响开源仓库在无本地缓存环境下的默认行为。
 */
export function loadLocalCgPacks({ root = PROJECT_ROOT, packDirs = null } = {}) {
  let dirs = [];
  if (Array.isArray(packDirs)) {
    dirs = packDirs.filter(d => d && fs.existsSync(d));
  } else {
    const cacheRoot = path.join(root, 'cache');
    if (fs.existsSync(cacheRoot)) {
      try {
        dirs = fs
          .readdirSync(cacheRoot, { withFileTypes: true })
          .filter(e => e.isDirectory() && /^local-cg-/i.test(e.name))
          .map(e => ({
            dir: path.join(cacheRoot, e.name),
            ver: extractVersionTag(e.name),
          }))
          .sort((a, b) => compareSemverDesc(a.ver, b.ver))
          .map(x => x.dir);
      } catch {}
    }
  }

  const loginCgs = [];
  const fullCgPosters = [];
  const figures = [];
  const sceneFileMap = new Map(); // code (UPPER) -> { code, filePath, packVersion }
  const activities = [];
  let highestVersion = '';
  let highestPackMtimeMs = 0;

  for (const packDir of dirs) {
    let manifest = {};
    const indexPath = path.join(packDir, 'index.json');
    try {
      if (fs.existsSync(indexPath)) {
        manifest = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      }
    } catch {}

    const packVersion = String(manifest.version || extractVersionTag(path.basename(packDir)) || '').trim();
    if (packVersion && (!highestVersion || compareSemverDesc(packVersion, highestVersion) < 0)) {
      highestVersion = packVersion;
    }

    try {
      const st = fs.statSync(fs.existsSync(indexPath) ? indexPath : packDir);
      if (st.mtimeMs > highestPackMtimeMs) highestPackMtimeMs = st.mtimeMs;
    } catch {}

    // 1. 01_登录CG
    const loginDir = findSubDir(packDir, /^01_|登录\s*CG/i);
    for (const file of listImages(loginDir)) {
      const parsed = parseLoginCgFilename(file, packVersion, manifest.latest_login_cg);
      const filePath = path.join(loginDir, file);
      let mtimeMs = highestPackMtimeMs;
      try { mtimeMs = fs.statSync(filePath).mtimeMs; } catch {}
      loginCgs.push({
        ...parsed,
        packVersion,
        filePath,
        dateMs: mtimeMs,
        source: 'local-login',
      });
    }

    // 2. 02_全屏CG看板
    const posterDir = findSubDir(packDir, /^02_|全屏\s*CG/i);
    const posterMetaByFile = new Map((manifest.fullcg_posters || []).map(x => [x.file, x]));
    for (const file of listImages(posterDir)) {
      const meta = posterMetaByFile.get(file) || null;
      const { id, name, w, h } = parseNumberedPosterOrFigure(file, meta);
      const filePath = path.join(posterDir, file);
      // 13.5 周期内的最新看板（id >= 2215）标上 13.5 便于按版本搜
      const guessedVer = id >= 2215 ? majorMinor(packVersion) || '13.5' : id >= 2195 ? '13.4' : '';
      fullCgPosters.push({
        id,
        localId: `poster:${id || file}`,
        name,
        version: guessedVer,
        searchText: `${name} ${guessedVer ? `${guessedVer} ${guessedVer}版本` : ''} 全屏CG 看板CG`.trim(),
        type: 'FullCG',
        dateText: guessedVer ? `${guessedVer}看板CG` : '全屏CG',
        w,
        h,
        filePath,
        packVersion,
        source: 'local-poster',
      });
    }

    // 3. 03_新增立绘
    const figDir = findSubDir(packDir, /^03_|新增立绘|立绘/i);
    const figMetaByFile = new Map((manifest.new_figures || []).map(x => [x.file, x]));
    for (const file of listImages(figDir)) {
      const meta = figMetaByFile.get(file) || null;
      const { id, name, w, h } = parseNumberedPosterOrFigure(file, meta);
      const filePath = path.join(figDir, file);
      const guessedVer = id >= 2213 ? majorMinor(packVersion) || '13.5' : id >= 2195 ? '13.4' : '';
      figures.push({
        id,
        name,
        path: '',
        faceCount: 0,
        l2d: Number(meta?.l2d) || 0,
        version: guessedVer,
        w,
        h,
        filePath,
        packVersion,
        source: 'local-figure',
      });
    }

    // 4. 04_最新剧情CG
    const sceneDir = findSubDir(packDir, /^04_|剧情\s*CG/i);
    for (const file of listImages(sceneDir)) {
      const code = parseSceneCode(file);
      if (!code) continue;
      const upper = code.toUpperCase();
      if (!sceneFileMap.has(upper)) {
        sceneFileMap.set(upper, {
          code,
          filePath: path.join(sceneDir, file),
          packVersion,
        });
      }
    }

    // 5. 05_活动与DLC大图
    const actDir = findSubDir(packDir, /^05_|活动/i);
    for (const file of listImages(actDir)) {
      const code = parseSceneCode(file);
      activities.push({
        id: `act:${code}`,
        name: code,
        filePath: path.join(actDir, file),
        packVersion,
      });
    }
  }

  loginCgs.sort((a, b) => b.sortWeight - a.sortWeight);
  fullCgPosters.sort((a, b) => b.id - a.id);
  figures.sort((a, b) => b.id - a.id);

  // 本地剧情 CG 按自然编号排序（CG10xxx 排在最新端）
  const localScenes = [...sceneFileMap.values()].sort((a, b) => {
    const aNum = (a.code.match(/^CG(\d+)$/i) || [])[1];
    const bNum = (b.code.match(/^CG(\d+)$/i) || [])[1];
    if (aNum && bNum) return Number(aNum) - Number(bNum);
    return a.code.localeCompare(b.code, 'en', { numeric: true });
  });

  return {
    loaded: dirs.length > 0,
    packDirs: dirs,
    highestVersion,
    highestMajorMinor: majorMinor(highestVersion),
    highestPackMtimeMs,
    loginCgs,
    fullCgPosters,
    figures,
    localScenes,
    sceneFileMap,
    activities,
  };
}
