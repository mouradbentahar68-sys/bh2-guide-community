import { getConfig } from '../config/env.mjs';
import { createKnowledgeStore } from './loader.mjs';
import { createEquipService } from './equip-service.mjs';
import { createUpService } from './up-service.mjs';
import { createFactionService } from './faction-service.mjs';
import { createGuideService } from './guide-service.mjs';
import { createKnowledgeService } from './knowledge-service.mjs';
import { createCustomRuleStore, downloadIncomingImageBuffer, parseRuleCommand } from './custom-rules.mjs';
import { createIconSearchService, isImageSearchTrigger } from './icon-search.mjs';
import { createGroupAdminService } from './group-admin.mjs';
import { createFunTalkService } from './fun-talk.mjs';
import { createMiyousheService, normalizeConstellation } from './miyoushe-service.mjs';
import { createBbResService, isKnownCgCharacter } from './bbres-service.mjs';
import { createStigmaService } from './stigma-service.mjs';
import { normalizeEquipName } from '../guide-studio/data/equip-lookup.mjs';
import { createSocietyService, parseServerAlias } from './society-service.mjs';
import {
  renderPlayerRecordCard,
  renderBattleDetailCard,
  renderLevelDetailCard,
  renderSocietyRosterCard,
} from './society-renderer.mjs';

const SELECTION_TTL_MS = 60 * 1000; // 装备编号选择 1 分钟内有效

// 避让群内其他机器人的娱乐抽卡/第三方功能口令
const EXTERNAL_BOT_RE = /^(?:(?:公主|魔女|魔法少女|梦想)(?:十连|百连)|manosaba\b)/i;

export function normalizeReply(reply) {
  if (!reply) return null;
  if (typeof reply === 'string') {
    return { text: reply, images: [] };
  }
  const out = {
    text: String(reply.text || ''),
    images: Array.isArray(reply.images) ? reply.images : [],
  };
  if (Array.isArray(reply.segments) && reply.segments.length > 0) {
    out.segments = reply.segments;
  }
  if (Array.isArray(reply.actions) && reply.actions.length > 0) {
    out.actions = reply.actions;
  }
  return out;
}

function pngOrFallbackText(pngBuf, fallbackText) {
  if (pngBuf) {
    return {
      text: '',
      images: [{ mime: 'image/png', base64: pngBuf.toString('base64') }],
    };
  }
  return { text: fallbackText, images: [] };
}

export function createAssistant(options = {}) {
  const cfg = getConfig();
  const root = options.root || cfg.root;
  const guildDataDir = options.guildDataDir || cfg.guildDataDir;
  const nowFn = options.now || (() => Date.now());

  const store = options.store || createKnowledgeStore({
    root,
    guildDataDir,
  });
  const customRules = options.customRules || createCustomRuleStore({
    guildDataDir: store.guildDataDir,
    onebotWsUrl: options.onebotWsUrl ?? cfg.onebotWsUrl,
    imageFetcher: options.imageFetcher,
  });
  const groupAdmin = options.groupAdmin || createGroupAdminService({
    guildDataDir: store.guildDataDir,
    now: nowFn,
    random: options.random,
  });
  const funTalk = options.funTalk || createFunTalkService({
    guildDataDir: store.guildDataDir,
    now: nowFn,
    random: options.random,
    userCooldownMs: options.funTalkCooldownMs,
  });
  const miyousheService = options.miyousheService ?? createMiyousheService({
    root,
    cacheDir: options.miyousheCacheDir,
  });
  const bbresService = options.bbresService === null
    ? null
    : options.bbresService || createBbResService({
        root,
        cacheDir: options.bbresCacheDir,
        localPackDirs: options.localPackDirs,
        fetchImpl: options.bbresFetch,
        random: options.random,
        now: nowFn,
      });
  const societyService = options.societyService || createSocietyService({
    guildDataDir: store.guildDataDir,
    getCookie: options.getMiyousheCookie || (() => options.miyousheCookie ?? getConfig().miyousheCookie),
    fetchImpl: options.societyFetch,
  });
  const equipService = createEquipService({ store });
  const factionService = options.factionService ?? createFactionService({ root, now: nowFn });
  const iconSearchService = createIconSearchService({ root, equipService });
  const upService = options.upService || createUpService({
    root,
    equipService,
    cacheFile: options.upCacheFile,
    fetchImpl: options.upFetch,
  });
  const guideService = createGuideService({ store, miyousheService, bbresService });
  const stigmaService = options.stigmaService === null
    ? null
    : options.stigmaService || createStigmaService({
        root,
        miyousheService,
        bbresService,
        fetchImpl: options.stigmaFetch,
      });
  const knowledgeService = options.knowledgeService || createKnowledgeService({
    root,
    docsDir: options.knowledgeDocsDir,
    guildDataDir: store.guildDataDir,
  });
  const prefix = options.prefix ?? cfg.botPrefix ?? '';
  const adminSet = new Set((options.adminUsers || cfg.botAdminUsers || []).map(String));

  const pendingSelections = new Map();

  function sessionKeyOf(context = {}) {
    return `${context.adapter || 'bot'}:${context.groupId || 'dm'}:${context.userId || 'local'}`;
  }

  function pruneExpiredSelections(now) {
    for (const [k, v] of pendingSelections.entries()) {
      if (v.expiresAt < now) pendingSelections.delete(k);
    }
  }

  function checkAdmin(context = {}) {
    if (context.adapter === 'cli') return true;
    const uid = String(context.userId || '');
    if (uid && adminSet.has(uid)) return true;
    const role = String(context.senderRole || '').toLowerCase();
    if (role === 'owner' || role === 'admin') return true;
    if (context.adapter !== 'onebot' && adminSet.size === 0 && !role) return true;
    return false;
  }

  function buildGroupHelpText(groupId = '') {
    const lines = [
      '【群指令一览】',
      '· 水瓶配装 / 处女配装 … —— 12 星灵配装图（发「配装表」看列表）',
      '· 琪亚娜圣痕 / 卡琳圣痕 … —— 查角色圣痕图鉴卡与二代社区解析（发「圣痕列表」看全角色）',
      '· 节奏榜 / 使魔link / 割草搭配 / 祈愿解析 / 垃圾屋 / 最新测评',
      '· 攻略目录 / 查攻略 <词> / 黑话 <词> / 装备黑话 / 视频攻略 [词] —— 查攻略库、黑话与 220+ 装备俗称',
      '· 查询13.5 / 先遣服     —— 按版本号查测试服装备更新一图流',
      '· 阵营战 / 阵营战分数线 —— 查三阵营分数线、较上次变化和更新时间',
      '· cg / 10.0cg / 2020cg / 查cg <角色或词> / 阵营战cg / 联动cg / 剧情cg / 随机cg —— 查全历史开屏与剧情CG',
      '· 查立绘 <角色名> / 随机立绘 / 立绘更新 / 13.4立绘 —— 查全量角色立绘与版本立绘',
      '· 崩坏四格 / 最新四格 / 四格 <期号或词> —— 随机或检索《崩坏四格》漫画',
      '· 识图（附图或引用图片）—— 截图以图搜装备并出图鉴卡',
      '· 装备卡 <全名或别称>   —— 直出装备图鉴卡（支持俗称如：装备卡 玉米 / 装备卡 黑天鹅）',
      '· 查询装备 / 装备查询   —— 支持俗称与多词组合搜（管理员可发「学习黑话 别称=装备名」新增别称）',
      '· 查询up <装备名>       —— 查神器与使魔历史祈愿 UP 时间',
      '· 绑定[区服]玩家<UID>   —— 绑定账号（也可直接发「绑定 <UID>」）',
      '· 查询自己 / 查询@群友 / 团战明细 / 团本明细 / 查询社团',
      '· roll 数量 @目标 / 3d6 / 禁言我 / 舔我 / 舔他@ / 骂我 / 骂他@（嘴臭默认关闭，群管可「开启嘴臭」）',
    ];
    const chatTriggers = customRules.listRules(groupId).map(r => r.trigger);
    const fileTriggers = store.get().guild.commands
      .filter(c => !c.hidden && c.triggers?.length)
      .map(c => c.triggers[0]);
    const mergedCustom = [...new Set([...chatTriggers, ...fileTriggers])];
    if (mergedCustom.length > 0) {
      lines.push(`· 本群自定义：${mergedCustom.join('、')}（发「自定义列表」看详情）`);
    }
    return lines.join('\n');
  }

  function buildCustomRuleListText(groupId = '') {
    const chatRules = customRules.listRules(groupId);
    const fileCmds = store.get().guild.commands.filter(c => !c.hidden && c.triggers?.length);
    if (chatRules.length === 0 && fileCmds.length === 0) {
      return '当前暂无自定义回复规则。\n管理员可发「有人发关键词xxx你回xxx」（可附图）或「有人发xxx你回xxx」添加。';
    }

    const lines = ['【当前自定义回复】'];
    const exactList = chatRules.filter(r => r.matchType === 'exact');
    const kwList = chatRules.filter(r => r.matchType === 'keyword');

    if (exactList.length > 0) {
      lines.push(
        `· 精确匹配：${exactList.map(r => `${r.trigger}${r.images?.length ? '[图]' : ''}`).join('、')}`,
      );
    }
    if (kwList.length > 0) {
      lines.push(
        `· 关键词匹配：${kwList.map(r => `${r.trigger}${r.images?.length ? '[图]' : ''}`).join('、')}`,
      );
    }
    if (fileCmds.length > 0) {
      lines.push(
        `· 本地配置：${fileCmds.map(c => `${c.triggers[0]}${c.imageFile ? '[图]' : ''}`).join('、')}`,
      );
    }
    return lines.join('\n');
  }

  function saveSelectionSession(candidates, context, { kind = 'equip', page = 0, pageSize = 15, headerTitle = '' } = {}) {
    const now = nowFn();
    pruneExpiredSelections(now);
    pendingSelections.set(sessionKeyOf(context), {
      kind,
      items: candidates,
      page,
      pageSize,
      headerTitle,
      expiresAt: now + SELECTION_TTL_MS,
    });
  }

  function renderMediaSelectionPage(session) {
    const pageSize = session.pageSize || 15;
    const total = session.items.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const page = Math.max(0, Math.min(session.page || 0, totalPages - 1));
    const slice = session.items.slice(page * pageSize, (page + 1) * pageSize);

    const header = totalPages > 1
      ? `${session.headerTitle}（共 ${total} 条，第 ${page + 1}/${totalPages} 页）`
      : `${session.headerTitle}（共 ${total} 条）`;

    const lines = [header];
    slice.forEach((item, idx) => {
      const no = idx + 1;
      if (session.kind === 'cg') {
        const idPrefix = Number.isInteger(item.id) ? `#${item.id} ` : '';
        const dateTag = item.dateText ? ` (${item.dateText})` : '';
        const spineTag = String(item.type || '').toLowerCase() === 'spine' ? ' [动态]' : '';
        lines.push(`${no}. ${idPrefix}${item.name}${dateTag}${spineTag}`);
      } else if (session.kind === 'scene') {
        lines.push(`${no}. ${item}`);
      } else if (session.kind === 'figure') {
        const verTag = item.version ? ` [${item.version}]` : '';
        const faceTag = item.faceCount > 0 ? ` (${item.faceCount}表情)` : '';
        lines.push(`${no}. #${item.id} ${item.name || '未命名立绘'}${verTag}${faceTag}`);
      } else if (session.kind === 'fourkoma') {
        const dateTag = item.date ? ` (${item.date})` : '';
        lines.push(`${no}. ${item.title}${dateTag}`);
      } else if (session.kind === 'stigma') {
        lines.push(`${no}. ${item.displayLabel || item.fullName}`);
      }
    });

    const pageHints = [];
    if (page + 1 < totalPages) pageHints.push('「下一页」');
    if (page > 0) pageHints.push('「上一页」');
    const pageTip = pageHints.length > 0 ? `，回${pageHints.join('/')}翻页` : '';
    lines.push(`回复 1-${slice.length} 查看原图（1分钟内有效${pageTip}）`);

    return normalizeReply(lines.join('\n'));
  }

  async function renderMediaItemDirect(kind, item) {
    if (kind === 'stigma') {
      if (!stigmaService) return normalizeReply('当前未启用角色圣痕查询。');
      return normalizeReply(await stigmaService.renderStigmaReply(item));
    }
    if (!bbresService) {
      return normalizeReply('当前未启用第三学园资源源。');
    }
    try {
      let img = null;
      if (kind === 'cg') img = await bbresService.getLoginCgImagePayload(item);
      else if (kind === 'scene') img = await bbresService.getSceneImagePayload(item);
      else if (kind === 'figure') img = await bbresService.getFigureImagePayload(item);
      else if (kind === 'fourkoma') img = await bbresService.getFourKomaImagePayload(item);

      if (img) {
        return normalizeReply({ text: '', images: [img] });
      }
      return normalizeReply('图片拉取失败，请稍后再试。');
    } catch (err) {
      return normalizeReply(`拉取图片失败（${err.message || '网络异常'}），请稍后再试。`);
    }
  }

  async function replyMediaListOrSingle(kind, items, context, { headerTitle, emptyText }) {
    if (!items || items.length === 0) {
      return normalizeReply(emptyText);
    }
    if (items.length === 1) {
      pendingSelections.delete(sessionKeyOf(context));
      return renderMediaItemDirect(kind, items[0]);
    }
    saveSelectionSession(items, context, { kind, page: 0, pageSize: 15, headerTitle });
    return renderMediaSelectionPage(pendingSelections.get(sessionKeyOf(context)));
  }

  async function handleStigmaCommands(t, context) {
    if (!stigmaService) return undefined;

    if (/^(?:圣痕列表|角色圣痕|圣痕表|全部圣痕|圣痕目录|(?:查|查询|搜)\s*圣痕)$/.test(t)) {
      return normalizeReply(stigmaService.formatStigmaListReply());
    }

    // 1. 社区圣痕攻略/解析（如「布洛妮娅圣痕攻略」「卡琳圣痕解析」「红理惠圣痕攻略」）
    const guideMatch =
      t.match(/^(?:查|查询)?\s*([\u4e00-\u9fa5A-Za-z0-9·]{1,12}?)(?:的)?圣痕(?:攻略|解析|加点)$/) ||
      t.match(/^圣痕(?:攻略|解析)\s+(.+)$/);
    if (guideMatch) {
      const kw = guideMatch[1].trim();
      const { items } = stigmaService.searchCharacters(kw);
      if (items.length > 0) {
        const withGuide = items.find(x => x.guidePostId) || items[0];
        return normalizeReply(await stigmaService.formatCommunityGuideReply(withGuide));
      }
      return undefined;
    }

    // 2. 显式查询指令：查圣痕 <角色> / 查询圣痕 <角色> / 圣痕 <角色>
    const explicitMatch =
      t.match(/^(?:查|查询|搜)\s*圣痕\s*(.+)$/) ||
      t.match(/^圣痕\s+(.+)$/);
    if (explicitMatch) {
      const kw = explicitMatch[1].trim();
      if (!kw) return normalizeReply(stigmaService.formatStigmaListReply());
      const { items, fuzzy } = stigmaService.searchCharacters(kw);
      return replyMediaListOrSingle('stigma', items, context, {
        headerTitle: fuzzy ? `【未精确命中「${kw}」，猜你想找圣痕】` : `【角色圣痕：${kw}】`,
        emptyText: `未找到「${kw}」对应的角色圣痕，发「圣痕列表」可查看支持的角色。`,
      });
    }

    // 3. 自然触发词：<角色名>圣痕 / <角色名>的圣痕（仅命中已知角色，普通闲聊静默忽略）
    const suffixMatch = t.match(/^([\u4e00-\u9fa5A-Za-z0-9·]{1,12}?)(?:的)?圣痕$/);
    if (suffixMatch) {
      const kw = suffixMatch[1].trim();
      if (!kw) return undefined;
      const { items } = stigmaService.searchCharacters(kw, { allowFuzzy: true });
      if (items.length === 0) return undefined;
      return replyMediaListOrSingle('stigma', items, context, {
        headerTitle: `【角色圣痕：${kw}】`,
        emptyText: '',
      });
    }

    return undefined;
  }

  async function handleBbResArtworkCommands(t, context) {
    if (!bbresService) return undefined;

    // 1. 随机登录 CG
    if (/^(?:随机\s*cg|来张\s*cg|抽\s*cg)$/i.test(t)) {
      try {
        const res = await bbresService.getRandomLoginCg();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到随机 CG，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取随机 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    // 2. 剧情 / 场景 CG（最新 / 随机 / 列表 / 指定编号）
    if (/^(?:随机(?:剧情|场景)\s*cg|来张(?:剧情|场景)\s*cg)$/i.test(t)) {
      try {
        const res = await bbresService.getRandomScene();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到随机剧情 CG，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取剧情 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:最新)?(?:剧情|场景)\s*cg$/i.test(t)) {
      try {
        const res = await bbresService.getLatestScene();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到最新剧情 CG，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取剧情 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:最新)?(?:剧情|场景)\s*cg\s*(?:列表|合集|目录)$/i.test(t)) {
      try {
        const scenes = await bbresService.findScenes('');
        return replyMediaListOrSingle('scene', scenes, context, {
          headerTitle: '【剧情CG列表（按最新排序）】',
          emptyText: '暂未获取到剧情 CG 列表。',
        });
      } catch (err) {
        return normalizeReply(`获取剧情 CG 列表失败（${err.message || '网络异常'}）。`);
      }
    }

    const sceneCodeMatch =
      t.match(/^(?:(?:查|查询|搜)?\s*(?:剧情|场景)\s*cg|cg)\s*#?((?:cg|storycg_?)\d{2,6})$/i) ||
      t.match(/^(?:(?:查|查询|搜)?\s*(?:剧情|场景)\s*cg)\s*#?(\d{2,6})$/i);
    if (sceneCodeMatch) {
      const code = sceneCodeMatch[1].trim();
      try {
        const hits = await bbresService.findScenes(code);
        return replyMediaListOrSingle('scene', hits, context, {
          headerTitle: `【剧情CG查询：${code}】`,
          emptyText: `未找到编号「${code}」对应的剧情 CG。`,
        });
      } catch (err) {
        return normalizeReply(`查询剧情 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    // 3. 登录 CG 分类列表：阵营战 / 联动 / 动态 / 全部
    if (/^(?:阵营战|阵营)\s*cg(?:列表)?$/i.test(t)) {
      try {
        const items = await bbresService.getCategoryLoginCgs('faction');
        return replyMediaListOrSingle('cg', items, context, {
          headerTitle: '【阵营战CG】',
          emptyText: '暂未获取到阵营战 CG。',
        });
      } catch (err) {
        return normalizeReply(`获取阵营战 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:联动|合作)\s*cg(?:列表)?$/i.test(t)) {
      try {
        const items = await bbresService.getCategoryLoginCgs('cross');
        return replyMediaListOrSingle('cg', items, context, {
          headerTitle: '【联动CG】',
          emptyText: '暂未获取到联动 CG。',
        });
      } catch (err) {
        return normalizeReply(`获取联动 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:动态|spine)\s*cg(?:列表)?$/i.test(t)) {
      try {
        const items = await bbresService.getCategoryLoginCgs('spine');
        return replyMediaListOrSingle('cg', items, context, {
          headerTitle: '【动态CG】',
          emptyText: '暂未获取到动态 CG。',
        });
      } catch (err) {
        return normalizeReply(`获取动态 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:全屏\s*cg|看板\s*cg|全屏\s*cg\s*列表|看板\s*cg\s*列表)$/i.test(t)) {
      const items = await bbresService.getCategoryLoginCgs('poster');
      return replyMediaListOrSingle('cg', items, context, {
        headerTitle: '【全屏CG看板】',
        emptyText: '当前未配置本地全屏 CG 看板图库。',
      });
    }

    if (/^(?:活动大图|活动\s*cg|dlc\s*大图)$/i.test(t)) {
      const items = await bbresService.getCategoryLoginCgs('activity');
      return replyMediaListOrSingle('cg', items, context, {
        headerTitle: '【活动与DLC大图】',
        emptyText: '当前未配置本地活动大图图库。',
      });
    }

    if (/^(?:全部\s*cg|所有\s*cg|cg\s*列表|登录\s*cg\s*列表)$/i.test(t)) {
      try {
        const items = await bbresService.getAllLoginCgs();
        return replyMediaListOrSingle('cg', items, context, {
          headerTitle: '【全部登录CG】',
          emptyText: '暂未获取到登录 CG 列表。',
        });
      } catch (err) {
        return normalizeReply(`获取 CG 列表失败（${err.message || '网络异常'}）。`);
      }
    }

    // 4. 指定编号查登录 CG（如 cg #300 / cg 300）
    const cgIdMatch = t.match(/^cg\s*#?(\d{1,5})$/i);
    if (cgIdMatch) {
      const id = cgIdMatch[1];
      try {
        const res = await bbresService.searchLoginCgs(id);
        return replyMediaListOrSingle('cg', res.items, context, {
          headerTitle: `【CG查询：#${id}】`,
          emptyText: `未找到编号 #${id} 的登录 CG。`,
        });
      } catch (err) {
        return normalizeReply(`查询 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    // 5. 按角色 / 标签 / 标题搜登录 CG（排除版本号如「查询cg 13.4」，版本号交由红豆版本帖处理）
    if (/^(?:查|搜)\s*cg$/i.test(t)) {
      return normalizeReply('用法：查cg <角色名/标题/编号>，如：查cg 琪亚娜、查cg 生日、cg #300，或发「全部cg」「阵营战cg」「联动cg」「动态cg」「随机cg」。');
    }
    const cgSearchMatch = t.match(/^(?:查|查询|搜)\s*cg\s*(.+)$/i);
    if (cgSearchMatch) {
      const kw = cgSearchMatch[1].trim();
      if (kw && !/^\d{1,2}\.\d{1,2}$/.test(kw)) {
        try {
          const res = await bbresService.searchLoginCgs(kw);
          const title = res.fuzzy
            ? `【未精确命中「${kw}」，猜你想找${res.suggestion ? `：${res.suggestion}` : ''}】`
            : `【CG查询：${res.label || kw}】`;
          return replyMediaListOrSingle('cg', res.items, context, {
            headerTitle: title,
            emptyText: `未找到与「${kw}」相关的 CG（可尝试角色名或「全部cg」）。`,
          });
        } catch (err) {
          return normalizeReply(`查询 CG 失败（${err.message || '网络异常'}）。`);
        }
      }
    }

    // 6. 已知角色简称直查（如「琪亚娜cg」「希儿cg」「板鸭cg」，不触发普通闲聊）
    const charCgMatch = t.match(/^([\u4e00-\u9fa5A-Za-z]{1,8})\s*cg$/i);
    if (charCgMatch && isKnownCgCharacter(charCgMatch[1])) {
      const charName = charCgMatch[1].trim();
      try {
        const res = await bbresService.searchLoginCgs(charName);
        return replyMediaListOrSingle('cg', res.items, context, {
          headerTitle: `【CG查询：${charName}】`,
          emptyText: `暂未找到「${charName}」相关的登录 CG。`,
        });
      } catch (err) {
        return normalizeReply(`查询 CG 失败（${err.message || '网络异常'}）。`);
      }
    }

    // 7. 角色 / 剧情立绘搜索（/figure 1,955 套）
    if (/^(?:随机立绘|来张立绘|抽立绘)$/i.test(t)) {
      try {
        const res = await bbresService.getRandomFigure();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到随机立绘，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取随机立绘失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:查立绘|搜立绘|角色立绘)$/.test(t)) {
      return normalizeReply('用法：查立绘 <角色名或编号>，如：查立绘 拉妮艾特、立绘 琪亚娜、立绘 #31403，或发「随机立绘」。');
    }

    const figSearchMatch =
      t.match(/^(?:查|查询|搜|角色)\s*立绘\s*(.+)$/) ||
      t.match(/^立绘\s+(.+)$/) ||
      t.match(/^立绘\s*#(\d{1,6})$/);
    if (figSearchMatch) {
      const kw = figSearchMatch[1].trim();
      // 保留版本号（如 13.4 / 先遣服）走红豆立绘更新帖
      if (kw && !/^(?:更新|最新)$/.test(kw) && !/^(?:先遣服|测试服|\d{1,2}\.\d{1,2})/.test(kw)) {
        try {
          const res = await bbresService.searchFigures(kw);
          const title = res.fuzzy ? `【未精确命中「${kw}」，猜你想找立绘】` : `【立绘查询：${kw}】`;
          return replyMediaListOrSingle('figure', res.items, context, {
            headerTitle: title,
            emptyText: `未找到与「${kw}」相关的角色立绘。`,
          });
        } catch (err) {
          return normalizeReply(`查询立绘失败（${err.message || '网络异常'}）。`);
        }
      }
    }

    // 8. 《崩坏四格》（321 期 / 1,215 话）
    if (/^(?:崩坏[四4]格|随机[四4]格|来点[四4]格|[四4]格漫画)$/.test(t)) {
      try {
        const res = await bbresService.getRandomFourKoma();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到《崩坏四格》，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取《崩坏四格》失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:最新(?:崩坏)?[四4]格)$/.test(t)) {
      try {
        const res = await bbresService.getLatestFourKoma();
        if (res?.images?.length) return normalizeReply({ text: '', images: res.images });
        return normalizeReply('暂未获取到最新《崩坏四格》，请稍后再试。');
      } catch (err) {
        return normalizeReply(`获取《崩坏四格》失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:(?:崩坏)?[四4]格列表)$/.test(t)) {
      try {
        const res = await bbresService.searchFourKoma('');
        return replyMediaListOrSingle('fourkoma', res.items, context, {
          headerTitle: '【崩坏四格（按最新排序）】',
          emptyText: '暂未获取到《崩坏四格》列表。',
        });
      } catch (err) {
        return normalizeReply(`获取《崩坏四格》列表失败（${err.message || '网络异常'}）。`);
      }
    }

    if (/^(?:查|查询|搜)\s*(?:崩坏)?[四4]格$/.test(t)) {
      return normalizeReply('用法：查四格 <关键词/期号/话号>，如：四格 芽衣、四格 1、四格 1-2，或发「崩坏四格」「最新四格」。');
    }

    const fourKomaMatch =
      t.match(/^(?:查|查询|搜)\s*(?:崩坏)?[四4]格\s*(.+)$/) ||
      t.match(/^(?:崩坏)?[四4]格\s+(.+)$/) ||
      t.match(/^(?:崩坏)?[四4]格\s*(第?\s*#?\d{1,3}\s*(?:[-－—]\s*\d{1,2}|期|话)?)$/);
    if (fourKomaMatch) {
      const kw = fourKomaMatch[1].trim();
      if (kw) {
        try {
          const res = await bbresService.searchFourKoma(kw);
          const title = res.fuzzy ? `【未精确命中「${kw}」，猜你想找四格】` : `【崩坏四格：${kw}】`;
          return replyMediaListOrSingle('fourkoma', res.items, context, {
            headerTitle: title,
            emptyText: `未找到与「${kw}」相关的《崩坏四格》（可发「崩坏四格」随机看一话，或「四格 1」看第1期）。`,
          });
        } catch (err) {
          return normalizeReply(`查询《崩坏四格》失败（${err.message || '网络异常'}）。`);
        }
      }
    }

    return undefined;
  }

  async function handleEquipCardDirect(rawName, context) {
    const name = String(rawName || '').trim();
    if (!name) return normalizeReply('用法：装备卡 <装备全名>，例如：装备卡 莱茵的清算');
    const exact = equipService.findExactItem(name);
    if (exact) {
      return normalizeReply(await equipService.renderDetailReply(exact));
    }
    const cands = equipService.searchCandidates(name, { limit: 10 });
    if (cands.length === 1) {
      return normalizeReply(await equipService.renderDetailReply(cands[0]));
    }
    if (cands.length > 1) {
      saveSelectionSession(cands, context);
      return normalizeReply(
        equipService.renderCandidateListReply(cands, { headerTitle: `未找到全名「${name}」，相近结果` }),
      );
    }
    const fuzzy = equipService.suggestFuzzyCandidates(name, { limit: 8 });
    if (fuzzy.length > 0) {
      saveSelectionSession(fuzzy, context);
      return normalizeReply(
        equipService.renderCandidateListReply(fuzzy, { headerTitle: `未找到「${name}」，猜你想找` }),
      );
    }
    return normalizeReply(`未找到与「${name}」相关的装备。`);
  }

  async function handleEquipQuery(rawKeyword, context) {
    const keyword = String(rawKeyword || '').trim();
    if (!keyword) {
      return normalizeReply('用法：查询装备<关键词或多条件>，例如：查询装备莱茵 或 查询装备 角色系 喷雾 希露');
    }

    const candidates = equipService.searchCandidates(keyword, { limit: 30 });
    if (candidates.length === 1) {
      pendingSelections.delete(sessionKeyOf(context));
      return normalizeReply(await equipService.renderDetailReply(candidates[0]));
    }
    if (candidates.length > 1) {
      saveSelectionSession(candidates, context);
      return normalizeReply(equipService.renderCandidateListReply(candidates));
    }

    // 常规匹配为 0 时，启动错别字/同音字近似检索，返回提示列表并开启 1 分钟编号选卡
    const fuzzy = equipService.suggestFuzzyCandidates(keyword, { limit: 10 });
    if (fuzzy.length > 0) {
      saveSelectionSession(fuzzy, context);
      return normalizeReply(
        equipService.renderCandidateListReply(fuzzy, { headerTitle: `未找到「${keyword}」，猜你想找` }),
      );
    }

    return normalizeReply(`未找到与「${keyword}」匹配的装备。`);
  }

  async function handleImageSearch(context) {
    const incoming = Array.isArray(context.images) ? context.images : [];
    if (incoming.length === 0) {
      return normalizeReply('请附带装备图标截图发送「识图」，或引用回复群内图片发送「识图」（尽量单独截取单个装备图标）。');
    }
    let buf = null;
    try {
      buf = await downloadIncomingImageBuffer(incoming[0], {
        onebotWsUrl: options.onebotWsUrl ?? cfg.onebotWsUrl,
        imageFetcher: options.imageFetcher,
      });
    } catch (err) {
      return normalizeReply(`读取图片失败（${err.message || '网络异常'}），请重新发送截图再试。`);
    }
    if (!buf) {
      return normalizeReply('未能读取到图片内容，请直接附带装备图标截图发送「识图」。');
    }

    const res = iconSearchService.searchByImageBuffer(buf, { limit: 8 });
    if (!res.ok) {
      if (res.reason === 'no_index') {
        return normalizeReply('本地尚未准备装备图标索引，请先在服务端执行 npm run update 拉取图标数据。');
      }
      if (res.reason === 'too_wide') {
        return normalizeReply('截图长宽比过大，请尽量单独框选正方形装备图标后再试。');
      }
      return normalizeReply('未能识别出对应装备，请尽量单独截取清晰的装备图标后再试。');
    }

    if (res.confidentSingle) {
      pendingSelections.delete(sessionKeyOf(context));
      return normalizeReply(await equipService.renderDetailReply(res.matches[0].item));
    }

    const cands = res.matches.map(m => m.item);
    saveSelectionSession(cands, context);
    return normalizeReply(
      equipService.renderCandidateListReply(cands, { headerTitle: '以图搜装备 · 匹配候选' }),
    );
  }

  function handleAliasLearningCommands(t, context) {
    if (/^(?:别名列表|别称列表|装备黑话|已学黑话|装备别名)$/.test(t)) {
      const learned = store.listGuildAliases();
      const learnedEntries = Object.entries(learned);
      const totalCount = Object.keys(store.get().aliases || {}).length;
      const lines = [`【装备黑话与别称词典】（当前共收录 ${totalCount} 条）`];
      if (learnedEntries.length > 0) {
        lines.push(
          `· 本群/本地新增（${learnedEntries.length} 条）：` +
            learnedEntries.map(([al, ts]) => `${al}→${ts.join('/')}`).join('、'),
        );
      }
      lines.push(
        '· 常见内置别称示例：蛇眼→蛇眼驱雷、恰/恰卡纳→恰卡纳的通道、灾祸→灾祸之兽、心所→心之所在·此心安处、夜罗→罗生门·夜色无尽、音乐会→聚光音乐会、永生花→永生锦簇、玉米→尤姆·卡克斯的赐福、黑天鹅→奥吉莉亚的羽翼、歼星舰→帝国级埃塞克斯、小冰→“冰箱伴侣”小冰、ACC→A.C.C董事会最高标志、空想炮台→重音之核·Ⅸ、水瓶章/处女β/金牛α…',
      );
      lines.push('· 用法：所有别称均可直接用于「查询装备 <别称>」「装备卡 <别称>」「查询up <别称>」与「黑话 <别称>」。');
      lines.push('· 管理员新增/覆盖：发「学习黑话 别称=装备名」（删除发「删除黑话 别称」）。');
      return normalizeReply(lines.join('\n'));
    }

    const delMatch = t.match(/^(?:删除|移除|取消|忘掉)(?:装备)?(?:黑话|别名|别称)\s*(.+)$/);
    if (delMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可删除装备黑话别称。');
      const alias = delMatch[1].trim();
      if (!alias) return normalizeReply('用法：删除黑话 <别称>');
      const removed = store.removeAlias(alias);
      if (!removed) {
        const builtin = store.get().aliases?.[alias];
        if (builtin) {
          return normalizeReply(`「${alias}」属于默认内置别称（指向：${builtin.join('、')}），无需删除；若想改绑其他装备可发「学习黑话 ${alias}=新装备名」覆盖。`);
        }
        return normalizeReply(`未找到自定义别称「${alias}」（发「装备黑话」可查看当前自定义列表）。`);
      }
      const fallback = store.get().aliases?.[alias];
      const note = fallback ? `（已恢复默认内置映射：${fallback.join('、')}）` : '';
      return normalizeReply(`已删除自定义装备别称：「${alias}」${note}`);
    }

    const learnMatch = t.match(
      /^(?:学习|添加|新增|设置|教)(?:装备)?(?:黑话|别名|别称)(?:\s+(.+)|[：:]\s*(.+))$/,
    );
    if (learnMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可添加装备黑话别称。');
      const bodyStr = (learnMatch[1] || learnMatch[2] || '').trim();
      const pair =
        bodyStr.match(/^([^\s=＝:：→]+?)\s*(?:=|＝|->|→|:|：)\s*(.+)$/) ||
        bodyStr.match(/^([^\s=＝:：→]{1,16}?)\s+(?:是|指|对应)\s+(.+)$/) ||
        bodyStr.match(/^([^\s]+)\s+(.+)$/);
      if (!pair) {
        return normalizeReply('用法：学习黑话 <别称>=<装备名>，例如：学习黑话 红面包=红之布里欧修');
      }
      const rawAlias = pair[1].trim();
      const rawTarget = pair[2].trim();
      if (!rawAlias || !rawTarget) {
        return normalizeReply('用法：学习黑话 <别称>=<装备名>，例如：学习黑话 红面包=红之布里欧修');
      }
      if (/^\d+$/.test(rawAlias)) {
        return normalizeReply('别称不能是纯数字（避免与选卡编号冲突）。');
      }
      if ([...rawAlias].length > 18) {
        return normalizeReply('别称长度请控制在 18 个字以内。');
      }

      let resolved = equipService.findExactItem(rawTarget);
      if (!resolved) {
        const cands = equipService.searchCandidates(rawTarget, { limit: 10 });
        const uniqueTitles = [...new Set(cands.map(c => c.title))];
        if (uniqueTitles.length === 1) {
          resolved = cands[0];
        } else if (uniqueTitles.length > 1) {
          const sample = uniqueTitles.slice(0, 6).map((title, i) => `${i + 1}. ${title}`).join('\n');
          return normalizeReply(`「${rawTarget}」命中多件不同装备，请写完整全名重新绑定：\n${sample}`);
        } else {
          const fuzzy = equipService.suggestFuzzyCandidates(rawTarget, { limit: 5 });
          if (fuzzy.length > 0) {
            const sample = [...new Set(fuzzy.map(c => c.title))].map(x => `「${x}」`).join('、');
            return normalizeReply(`图鉴中未找到「${rawTarget}」，你是想绑定 ${sample} 吗？请用准确装备名重试。`);
          }
          return normalizeReply(`图鉴中未找到与「${rawTarget}」匹配的装备，请确认装备名称。`);
        }
      }

      if (normalizeEquipName(rawAlias) === normalizeEquipName(resolved.title)) {
        return normalizeReply(`「${rawAlias}」本身就是【${resolved.title}】的原名，无需重复添加。`);
      }

      store.learnAlias(rawAlias, [resolved.title]);
      return normalizeReply(
        `已学会装备黑话：「${rawAlias}」 → 【${resolved.title}】\n现可直接发「装备卡 ${rawAlias}」「查询装备 ${rawAlias}」「查询up ${rawAlias}」或「黑话 ${rawAlias}」。`,
      );
    }

    return undefined;
  }

  function formatUnifiedGlossaryReply(rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) {
      const base = knowledgeService.formatGlossaryReply('');
      const totalAliases = Object.keys(store.get().aliases || {}).length;
      return `${base}\n\n💡 另已收录 ${totalAliases} 条装备俗称（如：玉米、黑天鹅、歼星舰、心所、夜罗、蛇眼、空想炮台），发「装备黑话」看详情，或发「黑话 <俗称>」反查原名。`;
    }

    const normQ = normalizeEquipName(q);
    const aliases = store.get().aliases || {};
    const equipLines = [];

    // 1. 正向：按别称查对应装备（精确命中优先，其次包含匹配）
    const exactEquipTargets = [];
    const partialPairs = [];
    for (const [al, targets] of Object.entries(aliases)) {
      const normAl = normalizeEquipName(al);
      if (!normAl) continue;
      if (normAl === normQ) {
        for (const t of targets) {
          if (!exactEquipTargets.includes(t)) exactEquipTargets.push(t);
        }
      } else if (normQ.length >= 2 && normAl.includes(normQ)) {
        partialPairs.push(`${al}→${targets.join('/')}`);
      }
    }

    if (exactEquipTargets.length > 0) {
      const detailParts = exactEquipTargets.map(title => {
        const it = equipService.findExactItem(title);
        const tag = it ? `（${it.rarity || ''}★ ${it.baseType || (it.type === 'passiveSkill' ? '徽章' : it.type === 'costume' ? '服装' : it.type === 'pet' ? '使魔' : '装备')}）` : '';
        return `【${title}】${tag}`;
      });
      equipLines.push(`【装备黑话 · ${q}】`, `· 对应装备：${detailParts.join('、')}`);
      const sibAliases = equipService.findAliasesForTitle(exactEquipTargets[0]).filter(a => normalizeEquipName(a) !== normQ);
      if (sibAliases.length > 0) {
        equipLines.push(`· 同装备其他俗称：${sibAliases.slice(0, 6).join('、')}`);
      }
      equipLines.push(`· 快捷查询：可发「装备卡 ${q}」或「查询up ${q}」`);
    } else {
      // 2. 反向：输入装备名反查它的玩家俗称（如「黑话 尤姆·卡克斯的赐福」或「黑话 蛇眼驱雷」）
      const itemHit = equipService.findExactItem(q) || (equipService.searchCandidates(q, { limit: 3 }).length === 1 ? equipService.searchCandidates(q, { limit: 3 })[0] : null);
      if (itemHit) {
        const itemNicknames = equipService.findAliasesForTitle(itemHit.title);
        if (itemNicknames.length > 0) {
          equipLines.push(
            `【装备俗称反查 · ${itemHit.title}】`,
            `· 玩家常用别称：${itemNicknames.join('、')}`,
            `· 快捷查询：直接发「装备卡 ${itemNicknames[0]}」即可。`,
          );
        }
      }
      if (equipLines.length === 0 && partialPairs.length > 0) {
        equipLines.push(`【相近装备黑话】${partialPairs.slice(0, 6).join('、')}`);
      }
    }

    const kbHits = knowledgeService.searchGlossary(q, { limit: 4 });
    if (equipLines.length > 0 && kbHits.length > 0) {
      return `${equipLines.join('\n')}\n\n${knowledgeService.formatGlossaryReply(q)}`;
    }
    if (equipLines.length > 0) {
      return equipLines.join('\n');
    }
    return knowledgeService.formatGlossaryReply(q);
  }

  function handleGroupAdminAndTools(rawBody, t, context) {
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];

    // 1. 入群欢迎 / 退群信息 / 踢人信息 设置、关闭、查看与预览测试
    if (/^(?:群通知设置|查看迎新|查看入群欢迎|查看退群信息)$/.test(t)) {
      return normalizeReply(groupAdmin.formatNoticeSettingsSummary(context.groupId));
    }

    if (/^关闭(?:入群欢迎|入群提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改入群欢迎。');
      groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: false });
      return normalizeReply('已关闭本群入群欢迎。');
    }

    if (/^关闭(?:退群信息|退群提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改退群信息。');
      groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: false });
      return normalizeReply('已关闭本群退群提醒。');
    }

    if (/^关闭(?:踢人信息|踢人提醒)$/.test(t)) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可修改踢人信息。');
      groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: false });
      return normalizeReply('已关闭本群踢人提醒。');
    }

    const welcomeMatch = rawBody.match(/^设置(?:入群欢迎|入群提醒|欢迎词)(?:\s+([\s\S]+))?$/);
    if (welcomeMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置入群欢迎。');
      const tpl = (welcomeMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: false });
        return normalizeReply('已关闭本群入群欢迎。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { welcomeEnabled: true, welcomeTemplate: tpl });
      return normalizeReply(`已更新本群入群欢迎（可发「测试入群欢迎」预览效果）。`);
    }

    const leaveMatch = rawBody.match(/^设置(?:退群信息|退群提醒|退群词)(?:\s+([\s\S]+))?$/);
    if (leaveMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置退群信息。');
      const tpl = (leaveMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: false });
        return normalizeReply('已关闭本群退群提醒。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { leaveEnabled: true, leaveTemplate: tpl });
      return normalizeReply(`已更新本群退群提醒：${tpl}`);
    }

    const kickMatch = rawBody.match(/^设置(?:踢人信息|踢人提醒|踢人词)(?:\s+([\s\S]+))?$/);
    if (kickMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可设置踢人信息。');
      const tpl = (kickMatch[1] || '').trim();
      if (!tpl) {
        groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: false });
        return normalizeReply('已关闭本群踢人提醒。');
      }
      groupAdmin.updateGroupConfig(context.groupId, { kickEnabled: true, kickTemplate: tpl });
      return normalizeReply(`已更新本群踢人提醒：${tpl}`);
    }

    const testNoticeMatch = t.match(/^测试(入群欢迎|退群信息|踢人信息)$/);
    if (testNoticeMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可执行通知预览。');
      const kind = testNoticeMatch[1];
      const sampleQq = String(context.userId || '10001');
      const sampleName = String(context.senderName || '测试萌新');
      if (kind === '入群欢迎') {
        const rep = groupAdmin.buildMemberIncreaseReply({
          groupId: context.groupId,
          userId: sampleQq,
          userName: sampleName,
        });
        return normalizeReply(rep || '本群尚未开启入群欢迎，请先发送：设置入群欢迎 <欢迎文案>');
      }
      if (kind === '退群信息') {
        const rep = groupAdmin.buildMemberDecreaseReply({
          groupId: context.groupId,
          subType: 'leave',
          userId: sampleQq,
          userName: sampleName,
        });
        return normalizeReply(rep || '本群当前已关闭退群提醒。');
      }
      const rep = groupAdmin.buildMemberDecreaseReply({
        groupId: context.groupId,
        subType: 'kick',
        userId: '10002',
        userName: '测试成员',
        operatorId: sampleQq,
        operatorName: sampleName,
      });
      return normalizeReply(rep || '本群当前已关闭踢人提醒。');
    }

    // 2. 功能开关（启用/禁用禁言、抽签，以及开启/关闭嘴臭、舔人）
    const toggleMatch = t.match(/^(启用|禁用|开启|关闭|打开)(禁言|抽签|嘴臭|舔人)$/);
    if (toggleMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可切换群功能开关。');
      const verb = toggleMatch[1];
      const enabled = verb === '启用' || verb === '开启' || verb === '打开';
      const feat = toggleMatch[2];
      if (feat === '禁言') {
        groupAdmin.updateGroupConfig(context.groupId, { muteEnabled: enabled });
      } else if (feat === '抽签') {
        groupAdmin.updateGroupConfig(context.groupId, { rollEnabled: enabled });
      } else if (feat === '嘴臭') {
        groupAdmin.updateGroupConfig(context.groupId, { roastEnabled: enabled });
      } else {
        groupAdmin.updateGroupConfig(context.groupId, { flatterEnabled: enabled });
      }
      return normalizeReply(`已${enabled ? '开启' : '关闭'}本群「${feat}」功能。`);
    }

    // 2.5 群内互动：骂我 / 骂他@xxx（默认关闭，需管理员「开启嘴臭」）；舔我 / 舔他@xxx（彩虹屁情话）
    if (/^骂我$/.test(t) || (/^(?:骂他|骂她|骂它)$/.test(t)) || (/^骂$/.test(t) && (atUsers.length > 0 || context.mentioned || context.atAll))) {
      const cfg = groupAdmin.getGroupConfig(context.groupId);
      const res = funTalk.handleRoast({
        groupId: context.groupId,
        userId: context.userId,
        atUsers,
        atAll: Boolean(context.atAll),
        mentioned: Boolean(context.mentioned),
        selfTarget: /^骂我$/.test(t),
        enabled: cfg.roastEnabled,
      });
      return normalizeReply(res);
    }

    if (/^(?:舔我|夸我)$/.test(t) || (/^(?:舔他|舔她|舔它|夸他|夸她|夸它)$/.test(t)) || (/^(?:舔|夸)$/.test(t) && (atUsers.length > 0 || context.mentioned || context.atAll))) {
      const cfg = groupAdmin.getGroupConfig(context.groupId);
      const res = funTalk.handleFlatter({
        groupId: context.groupId,
        userId: context.userId,
        atUsers,
        atAll: Boolean(context.atAll),
        mentioned: Boolean(context.mentioned),
        selfTarget: /^(?:舔我|夸我)$/.test(t),
        enabled: cfg.flatterEnabled,
      });
      return normalizeReply(res);
    }

    // 3. 快捷禁言：禁言@目标（10分钟）、闭嘴@目标（10秒）、解禁@目标、禁言我（1分钟）
    if (/^禁言我$/.test(t)) {
      if (!groupAdmin.getGroupConfig(context.groupId).muteEnabled) return null;
      if (!context.userId) return normalizeReply('仅在群聊中支持自助禁言。');
      return normalizeReply({
        text: '满足你的要求，禁言 1 分钟。',
        actions: [{ type: 'ban', userId: String(context.userId), duration: 60 }],
      });
    }

    if (/^(?:禁言|闭嘴|解禁)$/.test(t) && atUsers.length > 0) {
      if (!groupAdmin.getGroupConfig(context.groupId).muteEnabled) return null;
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可使用禁言指令。');
      const duration = t === '禁言' ? 600 : t === '闭嘴' ? 10 : 0;
      const actions = atUsers.map(qq => ({ type: 'ban', userId: String(qq), duration }));
      const desc = duration === 0 ? '已解除禁言。' : `已执行禁言（${duration >= 60 ? `${duration / 60} 分钟` : `${duration} 秒`}）。`;
      return normalizeReply({ text: desc, actions });
    }

    // 4. 抽签：roll 数字 @目标（或管理员 @全体成员）
    const rollMatch = t.match(/^roll\s+(\d+)\s*$/i);
    if (rollMatch && (atUsers.length > 0 || context.atAll || /^roll\s+\d+$/i.test(t))) {
      const res = groupAdmin.handleRoll({
        groupId: context.groupId,
        count: Number(rollMatch[1]),
        atUsers,
        atAll: Boolean(context.atAll),
        groupMemberPool: context.groupMemberPool || [],
        isAdmin: checkAdmin(context),
        selfId: context.selfId || '',
      });
      return normalizeReply(res);
    }

    // 5. 掷骰子：数字1d数字2（最多 10 个，最大 9999 面，每人每分钟 1 次）
    const diceMatch = t.match(/^(\d{1,2})[dD](\d{1,4})$/);
    if (diceMatch) {
      const cnt = Number(diceMatch[1]);
      const faces = Number(diceMatch[2]);
      if (cnt >= 1 && cnt <= 10 && faces >= 2 && faces <= 9999) {
        return normalizeReply(
          groupAdmin.handleDice({
            groupId: context.groupId,
            userId: context.userId,
            diceCount: cnt,
            faceCount: faces,
          }),
        );
      }
    }

    return undefined;
  }

  async function handlePlayerAndSocietyCommands(t, context) {
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];

    const bindMatch =
      t.match(/^绑定([A-Za-z\u4e00-\u9fa5]{1,6}\d?)?玩家\s*(\d{3,12})$/i) ||
      t.match(/^绑定(?:账号)?\s*(?:([A-Za-z\u4e00-\u9fa5]{1,6}\d?)\s+)?(\d{3,12})$/i);
    if (bindMatch) {
      const srvRaw = (bindMatch[1] || '').trim();
      const srvCode = srvRaw ? parseServerAlias(srvRaw) : '';
      if (srvRaw && !srvCode) {
        return normalizeReply(`暂未识别区服「${srvRaw}」，支持：国服、混服1、混服2、B服1、B服2、UC服1、UC服2（也可直接发「绑定 ${bindMatch[2]}」自动识别）。`);
      }
      try {
        const rec = await societyService.bindUser({
          userId: context.userId,
          qqName: context.senderName || '',
          groupId: context.groupId,
          rawId: bindMatch[2],
          serverHint: srvCode,
        });
        const guildPart = rec.guild.name ? `｜社团：${rec.guild.name}` : '';
        return normalizeReply(`绑定成功：${rec.nickname || rec.uid}（${rec.serverLabel} UID ${rec.uid}${guildPart}）`);
      } catch (err) {
        return normalizeReply(`绑定失败：${err.message}`);
      }
    }

    if (/^(?:解绑|解绑账号)$/.test(t)) {
      const removed = societyService.unbindUser({ userId: context.userId, groupId: context.groupId });
      return normalizeReply(removed ? `已解绑账号：${removed.nickname || removed.uid}` : '你当前未绑定游戏账号。');
    }

    const proxyBindMatch = t.match(/^代绑\s*(?:([A-Za-z\u4e00-\u9fa5]{1,6}\d?)\s+)?(\d{3,12})$/i);
    if (proxyBindMatch && atUsers.length > 0) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可代绑他人账号。');
      const srvCode = proxyBindMatch[1] ? parseServerAlias(proxyBindMatch[1]) : '';
      try {
        const rec = await societyService.bindUser({
          userId: atUsers[0],
          qqName: '',
          groupId: context.groupId,
          rawId: proxyBindMatch[2],
          serverHint: srvCode,
        });
        return normalizeReply(`已为群友绑定：${rec.nickname || rec.uid}（${rec.serverLabel} UID ${rec.uid}）`);
      } catch (err) {
        return normalizeReply(`代绑失败：${err.message}`);
      }
    }

    const batchAddMatch = t.match(/^(?:添加团员|导入团员)\s*([\s\S]+)$/);
    if (batchAddMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可批量添加团员。');
      const rawTokens = batchAddMatch[1].split(/[\s,，;；、]+/).filter(Boolean);
      let srvHint = '';
      if (rawTokens.length > 1 && parseServerAlias(rawTokens[0])) {
        srvHint = parseServerAlias(rawTokens.shift());
      }
      try {
        const { added, failed } = await societyService.addGroupMembers({
          groupId: context.groupId,
          rawIds: rawTokens,
          serverHint: srvHint,
        });
        const parts = [`已成功录入 ${added.length} 名团员`];
        if (added.length > 0) {
          parts.push(`（${added.slice(0, 8).map(r => r.nickname || r.uid).join('、')}${added.length > 8 ? '…' : ''}）`);
        }
        if (failed.length > 0) {
          parts.push(`\n失败 ${failed.length} 条：${failed.slice(0, 3).map(f => `${f.id}(${f.reason})`).join('；')}`);
        }
        return normalizeReply(parts.join(''));
      } catch (err) {
        return normalizeReply(err.message);
      }
    }

    const removeMemberMatch = t.match(/^移除团员\s*(.*)$/);
    if (removeMemberMatch) {
      if (!checkAdmin(context)) return normalizeReply('仅群主或管理员可移除团员。');
      const targetKey = atUsers[0] || removeMemberMatch[1].trim();
      if (!targetKey) return normalizeReply('用法：移除团员 <UID或@群友>');
      const removed = societyService.removeGroupMember({
        groupId: context.groupId,
        targetUidOrQq: targetKey,
      });
      return normalizeReply(removed ? `已从本群社团名单移除：${removed.nickname || removed.uid}` : `未在本群名单中找到「${targetKey}」。`);
    }

    const battleDetailMatch = t.match(/^(?:团战明细|查询团战)(?:\s+([\s\S]*))?$/);
    if (battleDetailMatch) {
      let rest = String(battleDetailMatch[1] || '').trim();
      let matchIdx = 0;
      const idxTag = rest.match(/(?:^|\s)#?([1-4])$/);
      if (idxTag && (rest.startsWith('#') || rest.includes(' #'))) {
        matchIdx = Number(idxTag[1]) - 1;
        rest = rest.slice(0, idxTag.index).trim();
      }
      const target = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers,
        argText: rest,
        groupId: context.groupId,
      });
      if (target.error) return normalizeReply(target.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(target.uid, target.server);
        const png = renderBattleDetailCard(rec, matchIdx);
        const cur = rec.battles[matchIdx] || rec.battles[0];
        const fallback = cur
          ? `【${rec.nickname} 团战明细】对阵 ${cur.opponentName}（${cur.mapName}）贡献 ${cur.totalRatePct}%（${cur.hits.length}刀）\n` +
            cur.hits.map(h => `#${h.index} ${h.enterText} ${h.pointLabel} ${h.passSec}s ${h.ratePct}%`).join('\n')
          : `${rec.nickname} 暂无近期团战记录。`;
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询团战明细失败：${err.message}`);
      }
    }

    const stageDetailMatch = t.match(/^(?:团本明细|查询团本)(?:\s+([\s\S]*))?$/);
    if (stageDetailMatch) {
      const rest = String(stageDetailMatch[1] || '').trim();
      const target = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers,
        argText: rest,
        groupId: context.groupId,
      });
      if (target.error) return normalizeReply(target.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(target.uid, target.server);
        const png = renderLevelDetailCard(rec);
        const fallback =
          `【${rec.nickname} 团本明细】${rec.stage.mapName} 总贡献 ${rec.stage.totalRatePct}%（${rec.stage.hits.length}刀）\n` +
          rec.stage.hits.map(h => `#${h.index} ${h.enterText} ${h.stageLabel} ${h.ratePct}%`).join('\n');
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询团本明细失败：${err.message}`);
      }
    }

    const societyMatch =
      t.match(/^查询社团(?:\s*#\s*(团本|团战))?$/) ||
      t.match(/^(团本|团战)统计$/);
    if (societyMatch) {
      const modeWord = societyMatch[1] || '团本';
      const sortBy = modeWord === '团战' ? 'battle' : 'stage';
      try {
        const report = await societyService.queryGroupSocietyReport({
          groupId: context.groupId,
          sortBy,
        });
        if (report.empty) {
          return normalizeReply(
            '本群暂未登记任何团员账号。\n· 群友可发送「绑定 <游戏UID>」自助登记\n· 管理员可发送「添加团员 <UID1> <UID2> …」批量录入',
          );
        }
        const png = renderSocietyRosterCard(report);
        const fallback =
          `【${report.guildName}】团本排行:${report.stageRank || '-'} 团战排行:${report.battleRank || '-'}\n` +
          report.rows
            .map(r => (r.ok ? `${r.nickname}(${r.uid}) 团本:${r.stagePctText} 团战:${r.battlePctText}` : `${r.nickname}(${r.uid}) ${r.errorShort}`))
            .join('\n');
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询社团失败：${err.message}`);
      }
    }

    let playerTarget = null;
    if (/^查询自己$/.test(t) || (/^查询$/.test(t) && atUsers.length > 0)) {
      playerTarget = societyService.resolveBoundTarget({
        userId: context.userId,
        atUsers: /^查询自己$/.test(t) ? [] : atUsers,
        groupId: context.groupId,
      });
    } else {
      const pMatch = t.match(/^查询([A-Za-z\u4e00-\u9fa5]{1,6}\d?)?玩家\s*(\d{3,12})$/i);
      if (pMatch) {
        const srvRaw = (pMatch[1] || '').trim();
        const srvCode = srvRaw ? parseServerAlias(srvRaw) : '';
        if (srvRaw && !srvCode) {
          return normalizeReply(`暂未识别区服「${srvRaw}」，可直接发送「查询玩家${pMatch[2]}」自动识别。`);
        }
        playerTarget = { uid: pMatch[2], server: srvCode };
      }
    }

    if (playerTarget) {
      if (playerTarget.error) return normalizeReply(playerTarget.error);
      try {
        const rec = await societyService.fetchFullPlayerRecord(playerTarget.uid, playerTarget.server);
        const png = renderPlayerRecordCard(rec);
        const fallback = `${rec.nickname}（${rec.serverLabel} UID ${rec.uid}）LV.${rec.level}｜社团：${rec.guild.name || '-'}｜团本 ${rec.stage.totalRatePct}%｜最新团战 ${rec.battles[0]?.totalRatePct || '0.0'}%`;
        return normalizeReply(pngOrFallbackText(png, fallback));
      } catch (err) {
        return normalizeReply(`查询失败：${err.message}`);
      }
    }

    return undefined;
  }

  function handleGroupNotice(event = {}) {
    if (event.noticeType === 'group_increase') {
      return normalizeReply(
        groupAdmin.buildMemberIncreaseReply({
          groupId: event.groupId,
          userId: event.userId,
          userName: event.userName,
        }),
      );
    }
    if (event.noticeType === 'group_decrease') {
      return normalizeReply(
        groupAdmin.buildMemberDecreaseReply({
          groupId: event.groupId,
          subType: event.subType,
          userId: event.userId,
          userName: event.userName,
          operatorId: event.operatorId,
          operatorName: event.operatorName,
        }),
      );
    }
    return null;
  }

  async function handleMessage(rawText, context = {}) {
    const trimmed = String(rawText || '').trim();
    const atUsers = Array.isArray(context.atUsers) ? context.atUsers : [];
    if (!trimmed && atUsers.length === 0 && !context.atAll) return null;

    let body = trimmed;
    let hasPrefix = false;
    if (prefix && body.startsWith(prefix)) {
      body = body.slice(prefix.length).trim();
      hasPrefix = true;
    } else if (body.startsWith('/') || body.startsWith('#')) {
      body = body.slice(1).trim();
      hasPrefix = true;
    }

    if (prefix && !hasPrefix && !context.mentioned) {
      return null;
    }

    const t = body.trim();
    if (!t) return null;

    // 0. 群聊自定义规则管理（有人发[关键词]A你回B / 不再回复[关键词]A / 自定义列表）
    const ruleCmd = parseRuleCommand(t);
    if (ruleCmd) {
      if (ruleCmd.action === 'list') {
        return normalizeReply(buildCustomRuleListText(context.groupId));
      }
      if (ruleCmd.action === 'upsert') {
        if (!checkAdmin(context)) {
          return normalizeReply('仅群主或管理员可设置自定义回复。');
        }
        const res = await customRules.upsertRule({
          groupId: context.groupId,
          matchType: ruleCmd.matchType,
          trigger: ruleCmd.trigger,
          replyText: ruleCmd.replyText,
          incomingImages: context.images || [],
          userId: context.userId,
        });
        return normalizeReply(res.message);
      }
      if (ruleCmd.action === 'delete') {
        if (!checkAdmin(context)) {
          if (customRules.hasMatchingRule({
            groupId: context.groupId,
            matchType: ruleCmd.matchType,
            trigger: ruleCmd.trigger,
            fallbackKeyword: ruleCmd.fallbackKeyword,
          })) {
            return normalizeReply('仅群主或管理员可删除自定义回复。');
          }
          return null;
        }
        const res = customRules.deleteRule({
          groupId: context.groupId,
          matchType: ruleCmd.matchType,
          trigger: ruleCmd.trigger,
          fallbackKeyword: ruleCmd.fallbackKeyword,
        });
        return normalizeReply(res.message);
      }
    }

    // 1. 1 分钟内的编号选择与翻页（覆盖装备、CG、剧情CG、角色立绘、崩坏四格）
    if (!hasPrefix && /^(?:下一页|下页|后一页|上一页|上页|前一页)$/i.test(t)) {
      const now = nowFn();
      const sKey = sessionKeyOf(context);
      const pending = pendingSelections.get(sKey);
      if (!pending || pending.expiresAt < now || pending.kind === 'equip') {
        if (pending && pending.expiresAt < now) pendingSelections.delete(sKey);
        return null;
      }
      const pageSize = pending.pageSize || 15;
      const totalPages = Math.max(1, Math.ceil(pending.items.length / pageSize));
      const isNext = /^(?:下一页|下页|后一页)$/.test(t);
      const nextPage = isNext ? (pending.page || 0) + 1 : (pending.page || 0) - 1;
      if (nextPage < 0) return normalizeReply('已经是第 1 页了。');
      if (nextPage >= totalPages) return normalizeReply('已经是最后一页了。');
      pending.page = nextPage;
      pending.expiresAt = now + SELECTION_TTL_MS;
      return renderMediaSelectionPage(pending);
    }

    if (!hasPrefix && /^\d{1,2}$/.test(t)) {
      const now = nowFn();
      const sKey = sessionKeyOf(context);
      const pending = pendingSelections.get(sKey);
      if (!pending || pending.expiresAt < now) {
        if (pending) pendingSelections.delete(sKey);
        return null;
      }
      const idx = Number(t);
      if (pending.kind === 'equip') {
        if (idx >= 1 && idx <= pending.items.length) {
          return normalizeReply(await equipService.renderDetailReply(pending.items[idx - 1]));
        }
        return null;
      }
      const pageSize = pending.pageSize || 15;
      const start = (pending.page || 0) * pageSize;
      const pageCount = Math.min(pageSize, pending.items.length - start);
      if (idx >= 1 && idx <= pageCount) {
        pending.expiresAt = now + SELECTION_TTL_MS;
        return renderMediaItemDirect(pending.kind, pending.items[start + idx - 1]);
      }
      return null;
    }

    if (!hasPrefix && !context.mentioned && EXTERNAL_BOT_RE.test(t)) {
      return null;
    }

    // 2. 公开菜单「群指令」与隐藏管理员指令「刷新攻略」
    if (/^群指令$/i.test(t) || ((hasPrefix || context.mentioned) && /^(?:群指令|help|帮助|指令)$/i.test(t))) {
      return normalizeReply(buildGroupHelpText(context.groupId));
    }

    if (/^(?:刷新攻略|重载攻略)$/i.test(t)) {
      if (!checkAdmin(context)) {
        return null;
      }
      const snap = store.reload();
      const chatList = customRules.reload();
      const kbState = knowledgeService.reload();
      stigmaService?.clearCache?.();
      let remoteNote = '';
      if (miyousheService) {
        try {
          await miyousheService.getTopicPost('tier', { force: true, maxImages: 0 });
          remoteNote = '，已同步米游社最新攻略列表';
        } catch {
          remoteNote = '（米游社远端刷新失败，保留本地缓存）';
        }
      }
      if (bbresService?.refreshAll) {
        try {
          const stats = await bbresService.refreshAll();
          remoteNote += `，已同步第三学园（CG ${stats.loginCgCount} / 剧情 ${stats.sceneCount} / 立绘 ${stats.figureCount} / 四格 ${stats.fourKomaCount}）`;
        } catch {
          remoteNote += '（第三学园刷新失败，保留本地缓存）';
        }
      }
      return normalizeReply(
        `已刷新配置（群聊规则 ${chatList.length} 条，本地配置 ${snap.guild.commands.length} 条，知识库 ${kbState.docs.length} 篇/${kbState.sections.length} 节）${remoteNote}。`,
      );
    }

    // 3. 群管理设置、禁言、装备黑话学习与抽签骰子
    const aliasAdminReply = handleAliasLearningCommands(t, context);
    if (aliasAdminReply !== undefined) {
      return aliasAdminReply;
    }

    const adminToolReply = handleGroupAdminAndTools(body, t, context);
    if (adminToolReply !== undefined) {
      return adminToolReply;
    }

    // 4. 精确自定义指令（群内「有人发A你回B」、精确等于关键词触发词的规则优先，其次本地 guild-data/）
    const exactChatHit = customRules.matchExact(context.groupId, t)
      || customRules.matchKeywordExactTrigger?.(context.groupId, t);
    if (exactChatHit) {
      return normalizeReply(exactChatHit);
    }
    const customFileHit = guideService.matchCustomCommand(t);
    if (customFileHit) {
      return normalizeReply(customFileHit);
    }

    if (/^阵营战(?:\s*(?:实时分数线|分数线|实物线))?$/.test(t)) {
      return normalizeReply(await factionService.queryScores());
    }

    // 5. 账号绑定、玩家战绩卡、团战/团本逐刀明细与全团统计长图
    const societyReply = await handlePlayerAndSocietyCommands(t, context);
    if (societyReply !== undefined) {
      return societyReply;
    }

    // 6. 图鉴系列指令：装备卡 <全名> / 查询装备|装备查询 <关键词或多条件> / 查询up|up查询 <装备名>
    const cardMatch = t.match(/^装备卡\s*(.+)$/);
    if (cardMatch) {
      return handleEquipCardDirect(cardMatch[1], context);
    }

    const equipMatch = t.match(/^(?:查询装备|装备查询)(?:\s*(.*))$/);
    if (equipMatch) {
      return handleEquipQuery(equipMatch[1], context);
    }

    const upMatch = t.match(/^(?:查询\s*up|up\s*查询)\s*(.+)$/i);
    if (upMatch) {
      return normalizeReply(await upService.queryUpHistory(upMatch[1]));
    }

    if (isImageSearchTrigger(t)) {
      return handleImageSearch(context);
    }

    // 7. 社区公开攻略（宽泛的关键词包含匹配放在所有内置指令之后，避免如「关键词1回2」截胡「13.5cg」「四格 1」等明确指令）
    if (/^(?:垃圾屋|共鸣屋)(?:推荐|推荐表|兑换表)?$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('trash'));
    }
    if (/^(?:星灵)?节奏榜$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('tier'));
    }
    if (/^(?:使魔\s*link(?:\s*搭配)?|link\s*搭配|link\s*表)$/i.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('link'));
    }
    if (/^(?:割草搭配|割草配装|割草攻略|割草一图流)$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('mow'));
    }
    if (/^(?:祈愿解析|当期祈愿)$/.test(t)) {
      return normalizeReply(await guideService.formatMiyousheTopicReply('wish'));
    }
    const reviewMatch = t.match(/^(?:最新测评|装备测评)(?:\s+(.+))?$/) || t.match(/^测评\s+(.+)$/);
    if (reviewMatch) {
      return normalizeReply(await guideService.formatReviewReply((reviewMatch[1] || '').trim()));
    }
    const betaMatch =
      t.match(/^查询\s*(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)(?:\s*(?:测试服|先遣服|版本|速览|一图流))?$/i) ||
      t.match(/^(?:查询)?\s*(?:测试服|先遣服)\s*(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)?(?:\s*(?:速览|一图流))?$/i) ||
      t.match(/^(\d{1,2}\.\d{1,2}(?:\s*(?:beta|b)\s*\d+)?)\s*(?:测试服|先遣服)(?:\s*(?:速览|一图流))?$/i);
    if (betaMatch) {
      return normalizeReply(await guideService.formatBetaReply((betaMatch[1] || '').trim()));
    }
    if (/^(?:cg|登录\s*cg|最新\s*cg|最新登录\s*cg)$/i.test(t)) {
      return normalizeReply(await guideService.formatArtworkReply('cg', '', { loginOnly: true }));
    }
    const bbresReply = await handleBbResArtworkCommands(t, context);
    if (bbresReply !== undefined) {
      return bbresReply;
    }
    const cgYearMatch =
      t.match(/^(?:查|查询|搜)?\s*(20[1-3]\d)\s*(?:年)?\s*(?:开屏|登录)?\s*cg$/i) ||
      t.match(/^(?:查|查询|搜)\s*cg\s*(20[1-3]\d)\s*年?$/i);
    if (cgYearMatch && bbresService?.getCgsByYear) {
      const year = cgYearMatch[1];
      const res = await bbresService.getCgsByYear(year);
      return replyMediaListOrSingle('cg', res.items, context, {
        headerTitle: `【${year} 年历代开屏 CG】`,
        emptyText: `未查到 ${year} 年的开屏 CG（当前收录 2014~2026 年）。`,
      });
    }

    const cgVerMatch =
      t.match(/^(?:查\s*cg|查询\s*cg|剧情\s*cg|cg\s*更新)(?:\s*(\d{1,2}\.(?:\d{1,2}|x)))?$/i) ||
      t.match(/^(?:查询)?\s*(\d{1,2}\.(?:\d{1,2}|x))\s*(?:版本)?\s*(?:开屏|登录|剧情)?\s*cg(?:更新)?$/i);
    if (cgVerMatch) {
      const ver = (cgVerMatch[1] || '').trim();
      if (ver && bbresService?.getCgsByVersion) {
        const res = await bbresService.getCgsByVersion(ver);
        if (res.items.length > 0) {
          const w = res.window;
          const titleNote = w?.title && !w.title.includes(ver) ? `·${w.title}` : '';
          const approxNote = w?.approximate ? ' 估算时期' : '';
          return replyMediaListOrSingle('cg', res.items, context, {
            headerTitle: `【${ver}${titleNote} 开屏 CG${approxNote}】`,
            emptyText: '',
          });
        }
      }
      return normalizeReply(await guideService.formatArtworkReply('cg', ver));
    }
    if (/^(?:立绘更新|最新立绘|新立绘|查询立绘)$/.test(t)) {
      return normalizeReply(await guideService.formatArtworkReply('art', ''));
    }
    const artVerMatch = t.match(
      /^(?:查询)?\s*((?:先遣服|测试服)(?:\s*\d{1,2}\.\d{1,2})?(?:\s*beta\d*)?|\d{1,2}\.\d{1,2}(?:\s*(?:先遣服|测试服|beta\d*))?)\s*(?:版本)?\s*立绘(?:更新)?$/i,
    );
    if (artVerMatch) {
      const artQ = (artVerMatch[1] || '').trim();
      const plainVer = artQ.match(/^(\d{1,2}\.\d{1,2})$/)?.[1] || '';
      const remoteArt = await guideService.formatArtworkReply('art', artQ);
      if (plainVer && bbresService?.getLocalVersionFigures && (!remoteArt?.images?.length)) {
        const localVerFigs = bbresService.getLocalVersionFigures(plainVer);
        if (localVerFigs.length > 0) {
          return replyMediaListOrSingle('figure', localVerFigs, context, {
            headerTitle: `【${plainVer} 版本新增立绘】`,
            emptyText: '',
          });
        }
      }
      return normalizeReply(remoteArt);
    }

    // 9. 角色圣痕图鉴卡（xxx圣痕 / 圣痕列表 / xxx圣痕攻略）与 12 星灵配装图
    const stigmaReply = await handleStigmaCommands(t, context);
    if (stigmaReply !== undefined) {
      return stigmaReply;
    }

    if (/^(?:配装|配装表|星灵配装|星灵配装表|配装列表)$/.test(t)) {
      return normalizeReply(await guideService.formatBuildReply(''));
    }
    const suffixBuild = t.match(/^([\u4e00-\u9fa5A-Za-z0-9·]{2,12}?)(?:配装(?:表|图)?|攻略)$/);
    if (suffixBuild && normalizeConstellation(suffixBuild[1])) {
      return normalizeReply(await guideService.formatBuildReply(suffixBuild[1].trim()));
    }

    // 10. 开源攻略知识库（公开 docs/guides/ + 私有 guild-data/guides/）
    if (/^(?:攻略目录|攻略库|攻略导航|攻略合集)$/.test(t)) {
      return normalizeReply(knowledgeService.formatMenuReply());
    }
    if (/^(?:萌新攻略|入坑攻略|新手攻略)$/.test(t)) {
      return normalizeReply(knowledgeService.formatDocOverviewReply('onboarding-and-return'));
    }
    if (/^(?:回坑攻略|回归攻略|老玩家回归|回归指引)$/.test(t)) {
      return normalizeReply(knowledgeService.formatSearchReply('老玩家回坑速查清单'));
    }
    const kbQueryMatch = t.match(/^(?:查攻略|攻略查询|搜攻略)(?:\s*(.*))$/) || t.match(/^攻略\s+(.+)$/);
    if (kbQueryMatch) {
      return normalizeReply(knowledgeService.formatSearchReply((kbQueryMatch[1] || '').trim()));
    }
    const glossaryMatch =
      t.match(/^(?:黑话|术语)$/) ||
      t.match(/^(?:黑话|术语)\s+(.+)$/) ||
      t.match(/^(?:查黑话|查术语)\s*(.*)$/);
    if (glossaryMatch) {
      return normalizeReply(formatUnifiedGlossaryReply((glossaryMatch[1] || '').trim()));
    }
    const videoMatch =
      t.match(/^(?:视频攻略|b站攻略|查视频)$/i) ||
      t.match(/^(?:视频攻略|b站攻略|查视频)\s+(.+)$/i);
    if (videoMatch) {
      return normalizeReply(knowledgeService.formatVideosReply((videoMatch[1] || '').trim()));
    }

    // 11. 宽泛的关键词包含匹配规则（兜底：避免截胡上方明确内置指令，但保留日常对话关键词触发）
    const keywordChatHit = customRules.matchKeyword(context.groupId, t);
    if (keywordChatHit) {
      return normalizeReply(keywordChatHit);
    }

    if (context.mentioned) {
      return normalizeReply('发送「群指令」可查看支持的指令列表。');
    }

    return null;
  }

  return {
    store,
    customRules,
    groupAdmin,
    societyService,
    miyousheService,
    bbresService,
    stigmaService,
    equipService,
    upService,
    guideService,
    knowledgeService,
    handleMessage,
    handleGroupNotice,
    get helpText() {
      return buildGroupHelpText();
    },
  };
}
