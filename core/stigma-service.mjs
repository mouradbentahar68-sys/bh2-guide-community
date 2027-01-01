import fs from 'node:fs';
import path from 'node:path';
import { PROJECT_ROOT } from '../config/env.mjs';
import { buildCharTokens, computeFuzzySimilarity, stripConnectors } from './fuzzy-match.mjs';
import { renderGen1StigmaCard, renderGen2StigmaCard } from './stigma-renderer.mjs';

const MIYOUSHE_API = 'https://bbs-api.miyoushe.com';
const MIYOUSHE_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Referer: 'https://www.miyoushe.com/',
};

// 全 18 位一代角色映射（严格对应 public/data/talent.json 4001~4018 与 public/icons/characters/001~018.png）
export const GEN1_CHARACTERS = [
  { id: '4001', icon: '001.png', shortName: '琪亚娜', fullName: '琪亚娜·卡斯兰娜', aliases: ['草履虫', 'kiana', '一代琪亚娜'], tagline: '手枪双持/连射体系 · 通用 +5%全伤 & +15%补给' },
  { id: '4002', icon: '002.png', shortName: '芽衣', fullName: '雷电芽衣', aliases: ['雷电芽衣', 'mei', '煮饭婆'], tagline: '近战/雷伤/减CD与额外助战 · 通用 +10%爆伤 & 减CD' },
  { id: '4003', icon: '003.png', shortName: '布洛妮娅', fullName: '布洛妮娅·扎伊切克', aliases: ['板鸭', '布洛尼亚', '小鸭鸭', '一代布洛妮娅', '一代板鸭', 'bronya'], tagline: '重装小兔自毁真伤 & 火箭护盾 · 通用免疫/减伤' },
  { id: '4004', icon: '004.png', shortName: '姬子', fullName: '无量塔姬子', aliases: ['无量塔姬子', '姬子阿姨'], tagline: '压血回盾高容错 & 近战/火箭强化' },
  { id: '4005', icon: '005.png', shortName: '德丽莎', fullName: '德丽莎·阿波卡利斯', aliases: ['德莉莎', '学园长', '大姨妈'], tagline: '放置/回复/护盾辅助（挂自动记得关闭祈祷）' },
  { id: '4006', icon: '006.png', shortName: '希儿', fullName: '希儿·芙乐艾', aliases: ['seele', '希尔'], tagline: '60级霰弹额外弹道（双鱼体系核心） & 量子闪避' },
  { id: '4007', icon: '007.png', shortName: '杏', fullName: '杏·玛尔', aliases: ['杏玛尔', '杏·玛尔'], tagline: '连击时间延长（幻海解限常用） & 投掷武器强化' },
  { id: '4008', icon: '008.png', shortName: '九霄', fullName: '蓬莱寺九霄', aliases: ['蓬莱寺九霄', '救世主'], tagline: '高额全伤/双持爆发与逆转因果保命' },
  { id: '4009', icon: '009.png', shortName: '伊瑟琳', fullName: '伊瑟琳·利维休斯', aliases: ['博士', '伊瑟林'], tagline: '步枪/放置炮台机械联动 & 护盾回流' },
  { id: '4010', icon: '010.png', shortName: '符华', fullName: '符华', aliases: ['班长', '赤鸢', '上仙'], tagline: '近战/连击仙气增伤与闪避反击体系' },
  { id: '4011', icon: '011.png', shortName: '辉火', fullName: '无色辉火', aliases: ['无色辉火', '辉火大小姐', '一代辉火', '一代无色辉火'], tagline: '狙击蓄力/备弹/爆伤强化（通用狙击蓄力移速）' },
  { id: '4012', icon: '012.png', shortName: '西琳', fullName: '西琳', aliases: ['河豚', '空之律者'], tagline: '喷雾体系核心 · 通用 +15%喷雾伤害 & 喷雾减负重' },
  { id: '4013', icon: '013.png', shortName: '丽塔', fullName: '丽塔·洛丝薇瑟', aliases: ['丽塔', '女仆长'], tagline: '霰弹/冰霜/流血体系 · 通用流血冻伤易伤 +20%' },
  { id: '4014', icon: '014.png', shortName: '宁蒂', fullName: '宁蒂·阿波卡利斯', aliases: ['宁蒂'], tagline: '潜行背击增伤 & 特殊使魔同调率消耗减免' },
  { id: '4015', icon: '015.png', shortName: '迦娜', fullName: '迦娜', aliases: ['加娜', '迦娜酱'], tagline: '克苏鲁系列专属计数与高额常驻减伤' },
  { id: '4016', icon: '016.png', shortName: '芙兰', fullName: '芙兰', aliases: ['黑猫', '老板娘'], tagline: '天魔系列 & 放置人形强化 · 通用 +10%金币 & 人形移速' },
  { id: '4017', icon: '017.png', shortName: '菲米莉丝', fullName: '菲米莉丝', aliases: ['菲米丽丝', 'ai娘', '小菲'], tagline: '序列指令组合增益 · 通用 +600生命 / +15%回弹 / 低血自奶' },
  { id: '4018', icon: '018.png', shortName: '诗音', fullName: '诗音', aliases: ['诗音酱'], tagline: '狙击/特殊亲密度增伤 · 通用「指狐为约」亲密度获取翻倍' },
];

// 二代角色元数据（含本地 gen2.json 完整数据角色 + 社区 auth=2 解析帖索引）
export const GEN2_META = [
  {
    id: 'karin',
    shortName: '卡琳',
    fullName: '卡琳',
    aliases: ['卡林', '二代卡琳'],
    tagline: '近战体系二代角色 · 处决斩杀 & 幻想大剑范围真伤',
    guidePostId: '43651498',
    guideAuthor: '攻略组崩崩泥头车',
    guideTitle: '【百日挑战90】卡琳角色圣痕技能解析',
  },
  {
    id: 'akulia',
    shortName: '阿库莉亚',
    fullName: '阿库莉亚',
    aliases: ['阿库利亚', '阿库', '二代阿库莉亚'],
    tagline: '喷雾体系二代角色 · 爆发易伤与全属性喷雾增幅',
    guidePostId: '50763335',
    guideAuthor: '攻略组崩崩泥头车',
    guideTitle: '【阿库莉亚】角色圣痕技能解析',
  },
  {
    id: 'laniette',
    shortName: '拉妮艾特',
    fullName: '拉妮艾特',
    aliases: ['拉尼艾特', '拉妮', '拉妮大小姐', '二代拉妮艾特'],
    tagline: '放置-炮台体系二代角色 · 全屏聚怪与高频真伤爆发',
    guidePostId: '62960119',
    guideAuthor: '攻略组崩崩泥头车',
    guideTitle: '【拉妮艾特·圣痕】你愿意和我玩一辈子炮台吗？一休尼~',
  },
  {
    id: 'bronya2',
    shortName: '布洛妮娅',
    fullName: '布洛妮娅·银狼归来',
    aliases: ['布洛妮娅', '板鸭', '布洛尼亚', '大鸭鸭', '银狼', '银狼归来', '二代布洛妮娅', '二代板鸭'],
    tagline: '单兵火箭体系二代角色 · 重装大兔召唤与高额火箭加成',
    guidePostId: '67711299',
    guideAuthor: '攻略组崩崩泥头车',
    guideTitle: '【布洛妮娅·圣痕】复活吧！我！的！姐！妹！',
  },
  {
    id: 'honglihui',
    shortName: '红理惠',
    fullName: '红理惠',
    aliases: ['红理惠二代', '二代红理惠'],
    tagline: '特殊/喷雾体系二代角色 · 压血转化血液能量与高额特武加攻',
    guidePostId: '57335193',
    guideAuthor: '攻略组崩崩泥头车',
    guideTitle: '【红理惠】角色圣痕技能解析',
  },
  {
    id: 'tiara',
    shortName: '蒂亚拉',
    fullName: '蒂亚拉·星灯',
    aliases: ['蒂亚拉星灯', '星灯', '二代蒂亚拉'],
    avatarQuery: '蒂亚拉',
    tagline: '放置-人形/喷雾体系二代角色 · 超频人形与灵魂骇入全屏爆发',
    guidePostId: '74594374',
    guideAuthor: '红贽空想',
    guideTitle: '蒂亚拉·星灯——角色机制解析',
  },
  {
    id: 'huanglan',
    shortName: '煌岚',
    fullName: '煌岚',
    aliases: ['煌嵐', '二代煌岚'],
    tagline: '自动步枪/喷雾体系二代角色 · 移速转步枪攻击与灼彩暴伤领域',
    guidePostId: '71776075',
    guideAuthor: '红贽空想',
    guideTitle: '煌嵐——角色机制解析',
  },
  {
    id: 'kaguya2',
    shortName: '无色辉火',
    fullName: '无色辉火·赤烬重燃',
    aliases: ['辉火', '赤烬辉火', '赤烬重燃', '二代辉火', '二代无色辉火'],
    avatarQuery: '无色辉火【赤烬重燃】',
    tagline: '狙击/喷雾体系二代角色 · 蓄力全伤加成与无色火焰全屏真伤',
  },
];

function normKey(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\s·•・\-—_~～!！?？，,。.:：'"]/g, '');
}

export function createStigmaService({
  root = PROJECT_ROOT,
  miyousheService = null,
  bbresService = null,
  fetchImpl = globalThis.fetch,
} = {}) {
  let cachedTalent = null;
  let cachedGen2 = null;
  let uidTitleMap = null;
  const renderedPngCache = new Map();
  const communityPostCache = new Map();

  function loadTalentData() {
    if (cachedTalent) return cachedTalent;
    const file = path.join(root, 'public', 'data', 'talent.json');
    cachedTalent = JSON.parse(fs.readFileSync(file, 'utf8'));
    uidTitleMap = new Map();
    for (const nodes of Object.values(cachedTalent.talents || {})) {
      for (const n of nodes) {
        if (n?.uid && n?.title) uidTitleMap.set(String(n.uid), String(n.title));
      }
    }
    return cachedTalent;
  }

  function loadGen2Data() {
    if (cachedGen2) return cachedGen2;
    const file = path.join(root, 'public', 'data', 'gen2.json');
    cachedGen2 = JSON.parse(fs.readFileSync(file, 'utf8'));
    return cachedGen2;
  }

  function resolveTalentRefs(text) {
    loadTalentData();
    return String(text || '')
      .replace(/#TD(\d+)/g, (_, uid) => uidTitleMap.get(uid) || `#TD${uid}`)
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getCatalog() {
    const dupGen1ShortNames = new Set(['布洛妮娅', '辉火']);
    const gen1List = GEN1_CHARACTERS.map(c => ({
      ...c,
      gen: 1,
      key: `gen1:${c.id}`,
      displayLabel: dupGen1ShortNames.has(c.shortName) ? `${c.fullName}（一代）` : c.fullName,
    }));
    const gen2List = GEN2_META.map(c => ({
      ...c,
      gen: 2,
      key: `gen2:${c.id}`,
      displayLabel: `${c.fullName}（二代）`,
    }));
    return [...gen1List, ...gen2List];
  }

  function searchCharacters(rawQuery, { allowFuzzy = true } = {}) {
    const q = String(rawQuery || '').trim();
    if (!q) return { items: [], fuzzy: false };
    const nq = normKey(q);
    if (!nq) return { items: [], fuzzy: false };

    const catalog = getCatalog();
    const exactHits = [];
    const partialHits = [];

    for (const entry of catalog) {
      const names = [entry.shortName, entry.fullName, ...(entry.aliases || [])].map(normKey).filter(Boolean);
      if (names.includes(nq)) {
        exactHits.push(entry);
        continue;
      }
      if (nq.length >= 2 && names.some(n => n.includes(nq) || (n.length >= 2 && nq.includes(n)))) {
        partialHits.push(entry);
      }
    }

    if (exactHits.length > 0) return { items: exactHits, fuzzy: false };
    if (partialHits.length > 0) return { items: partialHits, fuzzy: false };

    if (allowFuzzy) {
      const qTokens = buildCharTokens(stripConnectors(q));
      if (qTokens.length >= 2) {
        const minScore = qTokens.length === 2 ? 0.72 : 0.65;
        const scored = [];
        for (const entry of catalog) {
          const candidates = [entry.shortName, entry.fullName, ...(entry.aliases || [])];
          let best = 0;
          for (const cand of candidates) {
            const s = computeFuzzySimilarity(qTokens, buildCharTokens(cand));
            if (s > best) best = s;
          }
          if (best >= minScore) scored.push({ entry, score: best });
        }
        if (scored.length > 0) {
          scored.sort((a, b) => b.score - a.score);
          const topScore = scored[0].score;
          // 只保留与最高分相近的候选（如布洛妮娅一/二代同分）
          const top = scored.filter(x => x.score >= topScore - 0.05).slice(0, 4).map(x => x.entry);
          return { items: top, fuzzy: true };
        }
      }
    }

    return { items: [], fuzzy: false };
  }

  function buildGen1ViewData(entry) {
    const talent = loadTalentData();
    const rawNodes = talent.talents?.[entry.id] || [];
    const groups = {
      universal: [],
      normal: [],
      ultimate: [],
      hidden: [],
    };

    const nodeByUid = new Map();
    const treeNodes = [];
    const gridNodes = [];

    for (const n of rawNodes) {
      const desc = resolveTalentRefs(n.maxLvDesc || n.desc || '');
      const isUniversal = n.type === '3' || n.typeCN === '通用天赋' || /通用于所有角色/.test(desc);
      const item = {
        uid: String(n.uid),
        title: String(n.title || '').trim(),
        maxLevel: n.maxLevel ? String(n.maxLevel) : '',
        desc,
        type: String(n.type || ''),
        typeCN: String(n.typeCN || ''),
        isUniversal,
        isInitial: n.type === '1' || n.typeCN === '初始天赋',
        isUltimate: n.type === '4' || n.typeCN === '终极天赋',
        corX: Number(n.corX),
        corY: Number(n.corY),
        parents: Array.isArray(n.parents) ? n.parents.map(String).filter(p => p && p !== '0') : [],
        badge: '',
      };

      nodeByUid.set(item.uid, item);

      if (Number(n.uid) < 1000) {
        treeNodes.push(item);
      } else {
        gridNodes.push(item);
      }

      if (isUniversal) {
        if (n.type === '6') item.badge = '替换';
        else if (n.type === '8') item.badge = '亲密';
        groups.universal.push(item);
      } else if (item.isInitial) {
        item.badge = '初始';
        groups.normal.unshift(item);
      } else if (item.isUltimate) {
        groups.ultimate.push(item);
      } else if (n.type === '5' || n.typeCN === '隐藏天赋') {
        groups.hidden.push(item);
      } else {
        if (n.type === '7') item.badge = '使魔';
        groups.normal.push(item);
      }
    }

    // 严格按 talent.extra 中的 3 行 × 4 列顺序组织底部 60 级圣痕（自动去重如 4013 重复行）
    const gridSet = new Set(gridNodes.map(n => n.uid));
    const usedGrid = new Set();
    const extraRows = [];
    for (const row of Object.values(talent.extra || {})) {
      if (!Array.isArray(row) || !row.some(id => gridSet.has(String(id)))) continue;
      const mapped = [];
      for (const id of row) {
        const key = String(id);
        if (gridSet.has(key) && !usedGrid.has(key) && nodeByUid.has(key)) {
          usedGrid.add(key);
          mapped.push(nodeByUid.get(key));
        }
      }
      if (mapped.length > 0) extraRows.push(mapped);
    }
    const leftovers = gridNodes.filter(n => !usedGrid.has(n.uid));
    for (let i = 0; i < leftovers.length; i += 4) {
      extraRows.push(leftovers.slice(i, i + 4));
    }

    return {
      ...entry,
      totalCount: rawNodes.length,
      groups,
      treeNodes,
      extraRows,
    };
  }

  function buildGen2ViewData(entry) {
    const gen2 = loadGen2Data();
    const raw = (gen2.characters || []).find(c => c.id === entry.id);
    if (!raw) return null;

    return {
      ...entry,
      maxBaseLevel: raw.maxBaseLevel,
      baseSummary: raw.baseSummary,
      activeInfo: raw.activeInfo,
      masterySkills: raw.masterySkills,
      limitBreakNodes: raw.limitBreakNodes,
      hasCommunityGuide: Boolean(entry.guidePostId),
    };
  }

  function loadGen1AvatarBuffer(entry) {
    if (!entry.icon) return null;
    const file = path.join(root, 'public', 'icons', 'characters', entry.icon);
    try {
      if (fs.existsSync(file)) return fs.readFileSync(file);
    } catch {}
    return null;
  }

  async function loadGen2AvatarBuffer(entry) {
    if (!bbresService?.searchFigures) return null;
    const queries = [...new Set([entry.avatarQuery, entry.fullName, entry.shortName].filter(Boolean))];
    for (const q of queries) {
      try {
        const res = await bbresService.searchFigures(q);
        const fig = res?.items?.[0];
        if (!fig) continue;
        const img = await bbresService.getFigureImagePayload(fig);
        if (img?.base64) return Buffer.from(img.base64, 'base64');
      } catch {}
    }
    return null;
  }

  function formatPlainStigmaFallback(entry, viewData) {
    if (entry.gen === 1) {
      const lines = [`【${viewData.fullName} · 圣痕一览】`];
      if (viewData.groups.universal.length) {
        lines.push('▶ 通用圣痕（必点）');
        for (const n of viewData.groups.universal) lines.push(`· ${n.title}：${n.desc}`);
      }
      if (viewData.groups.ultimate.length) {
        lines.push('▶ 50级终极圣痕');
        for (const n of viewData.groups.ultimate) lines.push(`· ${n.title}：${n.desc}`);
      }
      return lines.join('\n');
    }
    const lines = [`【${viewData.fullName} · 二代圣痕一览】`];
    if (viewData.baseSummary.length) {
      lines.push(`▶ 基础Lv.50：${viewData.baseSummary.map(s => `${s.label} ${s.value}`).join('｜')}`);
    }
    if (viewData.activeInfo) {
      lines.push(`▶ 终结技·${viewData.activeInfo.name}（${viewData.activeInfo.metaText}）`);
    }
    for (const sk of viewData.masterySkills) {
      lines.push(`▶ ${sk.name}：${(sk.branches || []).map(b => `${b.type}:${b.text}`).join(' / ')}`);
    }
    for (const lb of viewData.limitBreakNodes) {
      lines.push(`· ${lb.degree}度 ${lb.name}：${lb.effect}`);
    }
    return lines.join('\n');
  }

  async function fetchCommunityGuideImages(entry, { maxImages = 4 } = {}) {
    if (!entry.guidePostId) return null;
    const cacheKey = `${entry.guidePostId}:${maxImages}`;
    const cached = communityPostCache.get(cacheKey);
    if (cached && Date.now() - cached.ts < 6 * 3600e3) {
      return cached.value;
    }

    const res = await fetchImpl(`${MIYOUSHE_API}/post/wapi/getPostFull?post_id=${entry.guidePostId}`, {
      headers: MIYOUSHE_HEADERS,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (body.retcode !== 0 || !body.data?.post?.post) {
      throw new Error(body.message || `retcode ${body.retcode}`);
    }
    const p = body.data.post.post;
    // 严格遵守版权：仅转发授权允许规范转载（republish_authorization === 2）的帖子图片
    const allowRepost = Number(p.republish_authorization) === 2;
    const url = `https://www.miyoushe.com/bh2/article/${p.post_id}`;
    const author = body.data.post.user?.nickname || entry.guideAuthor || '米游社作者';

    let ops = [];
    try {
      ops = JSON.parse(p.structured_content || '[]');
    } catch {}

    // 优先挑分辨率较大的解析图（跳过顶部小表情/分割线）
    const candidateUrls = [];
    for (const op of ops) {
      const imgUrl = op?.insert?.image;
      if (!imgUrl) continue;
      const w = Number(op?.attributes?.width) || 0;
      const h = Number(op?.attributes?.height) || 0;
      if (w > 0 && h > 0 && (w < 400 || h < 200)) continue;
      candidateUrls.push(imgUrl);
    }
    const chosenUrls = (candidateUrls.length ? candidateUrls : p.images || []).slice(0, maxImages);

    const images = [];
    if (allowRepost) {
      for (const u of chosenUrls) {
        try {
          const imgRes = await fetchImpl(`${u}?x-oss-process=image/format,jpg/quality,q_90`, {
            headers: MIYOUSHE_HEADERS,
            signal: AbortSignal.timeout(15000),
          });
          if (imgRes.ok) {
            const buf = Buffer.from(await imgRes.arrayBuffer());
            if (buf.length > 0) {
              images.push({ url: u, mime: 'image/jpeg', base64: buf.toString('base64') });
            }
          }
        } catch {}
      }
    }

    const value = {
      title: p.subject || entry.guideTitle,
      author,
      url,
      allowRepost,
      totalImages: (p.images || []).length,
      images,
    };
    communityPostCache.set(cacheKey, { ts: Date.now(), value });
    return value;
  }

  async function renderStigmaReply(entry) {
    if (!entry) return null;

    // 社区解析直达型（如红理惠/蒂亚拉/煌岚，本地 gen2.json 暂未录入完整数值时）
    if (entry.communityOnly) {
      return formatCommunityGuideReply(entry);
    }

    const cachedPng = renderedPngCache.get(entry.key);
    if (cachedPng) {
      return {
        text: '',
        images: [{ mime: 'image/png', base64: cachedPng.toString('base64') }],
      };
    }

    if (entry.gen === 1) {
      const viewData = buildGen1ViewData(entry);
      const avatarBuf = loadGen1AvatarBuffer(entry);
      const png = renderGen1StigmaCard(viewData, { avatarBuf });
      if (png) {
        renderedPngCache.set(entry.key, png);
        return {
          text: '',
          images: [{ mime: 'image/png', base64: png.toString('base64') }],
        };
      }
      return { text: formatPlainStigmaFallback(entry, viewData), images: [] };
    }

    const viewData = buildGen2ViewData(entry);
    if (!viewData) {
      return formatCommunityGuideReply(entry);
    }
    const avatarBuf = await loadGen2AvatarBuffer(entry);
    const png = renderGen2StigmaCard(viewData, { avatarBuf });
    if (png) {
      renderedPngCache.set(entry.key, png);
      return {
        text: '',
        images: [{ mime: 'image/png', base64: png.toString('base64') }],
      };
    }
    return { text: formatPlainStigmaFallback(entry, viewData), images: [] };
  }

  async function formatCommunityGuideReply(entry) {
    if (!entry?.guidePostId) {
      return {
        text: `「${entry?.fullName || ''}」暂无单独社区圣痕解析帖，可发「${entry?.shortName || ''}圣痕」查看圣痕图鉴卡。`,
        images: [],
      };
    }
    try {
      const guide = await fetchCommunityGuideImages(entry, { maxImages: 4 });
      if (!guide) {
        return { text: `暂未获取到「${entry.fullName}」圣痕解析帖。`, images: [] };
      }
      const note = `【${guide.title}】\n作者：米游社 @${guide.author}\n完整长文：${guide.url}`;
      if (guide.images.length > 0) {
        return { text: note, images: guide.images };
      }
      return { text: note, images: [] };
    } catch (err) {
      return {
        text: `获取「${entry.fullName}」圣痕解析失败（${err.message || '网络异常'}），原帖：https://www.miyoushe.com/bh2/article/${entry.guidePostId}`,
        images: [],
      };
    }
  }

  function formatStigmaListReply() {
    const gen1Names = GEN1_CHARACTERS.map(c => c.shortName).join('、');
    const gen2Cards = GEN2_META.map(c => c.fullName).join('、');
    return {
      text: [
        '【角色圣痕查询一览】',
        `· 一代角色（18位）：${gen1Names}`,
        `· 二代圣痕卡（8位）：${gen2Cards}`,
        '直接发送「<角色名>圣痕」即可查看图鉴卡（如：琪亚娜圣痕、卡琳圣痕、大鸭鸭圣痕、红理惠圣痕、蒂亚拉圣痕、煌岚圣痕、二代辉火圣痕）。',
        '二代角色另支持发「<角色名>圣痕攻略」查看米游社机制解析帖。',
      ].join('\n'),
      images: [],
    };
  }

  return {
    getCatalog,
    searchCharacters,
    renderStigmaReply,
    formatCommunityGuideReply,
    formatStigmaListReply,
    clearCache() {
      renderedPngCache.clear();
      communityPostCache.clear();
    },
  };
}
