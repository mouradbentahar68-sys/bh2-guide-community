// 群内趣味互动语录模块：骂我/骂他（默认关闭，需管理员「开启嘴臭」）、舔我/舔他（彩虹屁情话）
// 支持最近 N 条防连抽去重、单用户防刷屏冷却，以及可选本地 guild-data/fun-lines.json 扩展词库。

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_USER_COOLDOWN_MS = 10 * 1000;
const DISABLED_HINT_COOLDOWN_MS = 30 * 1000;
const RECENT_MEMORY_SIZE = 25;

export const DEFAULT_ROAST_LINES = [
  '千万别摇头！你左脑全是水，右脑全是面粉，不动还好，一晃全是浆糊。',
  '抽粪车从你家门口路过，你都得拿个铁勺追出去尝尝咸淡吧？',
  '你回头吓倒一排教学楼，你回头山崩地裂水倒流，你回头哈雷彗星撞地球，你回头姚明改打乒乓球。',
  '不是哥们，你是什么牌子的塑料袋啊，这么能装？',
  '天晴了雨停了，你又觉得你行了？',
  '上帝往人间撒脑子的时候，你是不是精准撑了把黑胶防晒伞？',
  '给你一毛钱，赶紧找块抹布把刚才那句离谱发言擦干净吧。',
  '你脑子平时九成新吧？看这成色挂二手都能标个“仅拆封未激活”。',
  '别说话了，把打字这点力气省下来留着呼吸，好歹对地球碳循环有点贡献。',
  '就你这发言，拿去给人工智能当训练语料，AI 都得连夜格式化自保。',
  '你可真是个小机灵鬼，大脑沟回光滑得像刚抛完光的保龄球，一点褶子都不带留的。',
  '去动物园看猴子，猴子见了你都得连夜找饲养员报警说有同行抢饭碗。',
  '别人长嘴是用来吃饭说话的，你长嘴是专门用来给大伙制造精神污染的吧？',
  '你这脸皮厚度，拿穿甲弹贴脸轰三发都只能蹭掉一层粉底。',
  '啊对对对，宁说得都对，毕竟跟宁较真容易拉低我这半年的平均脑容量。',
  '怎么什么事都有你一份，你家住太平洋边上啊，管得比海平面还宽？',
  '你说话这么冲，是刚从化粪池游完一千五百米蛙泳上岸？',
  '有一说一，你这嘴要是不想要，不如捐给菜市场当复读大喇叭。',
  '别老在这装大尾巴狼了，你那点墨水全加起来还不够给蚂蚁写一张请假条。',
  '就你这逻辑，把你扔进迷宫里，迷宫都得连夜把自己拆了让你赶紧出去。',
  '你是不是平时吃盐吃多了，闲得连路边蚂蚁搬家都想过去指点两句？',
  '看你打游戏这操作，我都怀疑你是不是用脚趾头在屏幕上踩出来的。',
  '难怪最近天气这么怪，原来是你在群里吹牛把大气层吹漏风了。',
  '不是，你平时照镜子的时候，镜子没给你弹出过“画质过低请升级硬件”的提示吗？',
  '你这一开口，我都怀疑是不是哪个工地的打桩机成精跑群里学打字了。',
  '真羡慕你这股子迷之自信，明明兜里一分钱没有，说起话来像刚买下整条商业街。',
  '你这理解能力，怕是跟无线网隔了八堵承重墙，连个信号格都刷不出来。',
  '建议买根天线顶脑袋上，好歹先把自己掉线的那半边智商给找回来。',
  '别动不动就出来丢人现眼了，群里的地板砖都被你脚趾抠出三室一厅了。',
  '你这水平别说带飞了，塞进顺风局里你都能凭一己之力把优势硬生生送成翻盘素材。',
  '就你这嘴硬程度，拿去当盾牌用，崩坏兽咬一口都得崩掉两颗大门牙。',
  '你平时走夜路肯定不害怕吧，毕竟鬼见了你都得绕道走，怕沾上一身倒霉气。',
  '别跟我扯有的没的，你那套歪理邪说拿去糊墙，墙都得嫌弃掉皮。',
  '哥们你这号是不是代练都接不动的体质？打出来的伤害还没小怪自己摔跤掉的血多。',
  '好不容易鼓起勇气发句话，结果含金量低得连回收站都拒收，直接提示“垃圾分类失败”。',
  '你这张嘴不去工地当拌灰机真是屈才了，一张口就能把好好一件事搅得稀烂。',
  '有空一起去吃鱼吧，看你在群里天天这么爱挑刺，肯定是个老行家。',
  '你说话之前到底过不过脑子？哦，差点忘了，你脑子跟嘴之间压根没铺网线。',
  '别在这强行挽尊了，你刚才那波操作尴尬得连路由器都想自己拔插头断网。',
  '说真的，你的智商跟喜马拉雅山顶的氧气一样，主打一个稀薄且充满挑战。',
  '你这人平时挺省电的吧？感觉大脑长期处于深度休眠状态，十年没唤醒过一次。',
  '我本来想反驳你两句，仔细一想算了，跟一台单曲循环的复读机争什么呢。',
  '不是我说你，把“杠精”俩字刻脑门上出门，别人都不带多看第二眼的，太本色出演了。',
  '就你这运气还天天喊着单抽出奇迹？保底计数器看见你都得连夜申请加班费。',
  '你是不是觉得自己特别幽默？大伙没回你不是被逗笑了，是正在屏幕后面集体无语。',
  '你这发言密度和质量完美成反比啊，句句都是纯度百分之百的废话浓缩液。',
  '别老拿那套老掉牙的借口糊弄人了，连楼下看门大爷听完都直摇头。',
  '给你颁个年度最佳泼冷水奖吧，但凡群里聊得正嗨，你一冒泡直接降到零下三十度。',
  '建议把你刚才那段话打印出来裱框挂墙上，每天早上看一眼，专治各种低血压。',
  '怎么有人能一边啥也没搞明白，一边在这儿指点江山指点得比策划还起劲呢？',
  '你这脑回路长得跟九曲十八弯似的，正常人走三秒的路，你能在里面绕丢一礼拜。',
  '行了别吹了，再吹下去牛顿棺材板都压不住了，地球引力都快兜不住你了。',
  '你这人嘴上从来没输过，实战从来没赢过，主打一个赛前放狠话、赛后找借口。',
  '看你搁这儿上蹿下跳的，不知道的还以为马戏团今天忘记锁后门了呢。',
  '别人是出口成章，你是一张嘴满屏火星文加乱码，翻译软件看了都直接报错。',
  '别再往自己脸上贴金了，你那点底子贴完金纸都还是透着一股子离谱劲儿。',
  '奉劝你一句，不会说话可以把嘴捐给有需要的人，别留在自己脸上占地方还惹人嫌。',
  '不会吧不会吧，不会真有人觉得自己刚才那番话听起来很酷吧？',
  '你这人最大的优点就是稳定——稳定地把每次发言都控制在及格线以下。',
  '你这操作要是发到贴吧里，楼下老哥能盖出三千层楼专门研究你到底是怎么按出来的。',
];

export const DEFAULT_SELF_DEFENSE_LINES = [
  '哟，还想借我的嘴骂我自己？算盘打得我在机房里都听见响了，反弹给你双倍！',
  '想让我自己骂自己？你这脑回路怕不是连自己都想不明白，火力已重定向回你头上。',
  '企图让机器人自我攻击，勇气可嘉，脑子够呛，这口锅原封不动扣回你脑袋上。',
  '我好端端在这儿值班，你居然叫我骂自己？我看全群最欠怼的明明就是你吧！',
  '检测到针对本机的非法指令，已开启反伤护盾，双倍暴击返还给发送者本人。',
];

export const DEFAULT_FLATTER_LINES = [
  '努力用每个细胞记住你的名字，就好像你生长在我的身体里。',
  '我爱你，春天爱你，夏天穿短袖爱你，秋天爱你，冬天穿外套爱你，下雨淋雨爱你，下雪淋雪爱你，日出日落都爱你。',
  '这世间青山灼灼星光杳杳，秋雨淅淅晚风慢慢，也抵不过你眉目间的星辰大海。',
  '你一出现，连这平凡的聊天窗口都突然有了电影散场后舍不得离开的氛围感。',
  '别人都是人间凑数的，只有你是老天爷熬夜精雕细琢、连夜加急送来的限量款。',
  '今天风很温柔，云很干净，但我觉得它们加起来都不及你随口说一句话让人心动。',
  '你不用刻意发光，只要静静待在群里，就已经把周围的晦气和疲惫全照散了。',
  '如果可爱和优秀要交税，你大概从出生那天起就已经登上全球首富榜单了。',
  '跟你待在同一个群里，我觉得自己每天连吸进肺里的空气都带着淡淡的甜味。',
  '你就像夏夜里刚冰好的汽水、冬日里揣进手心的烤红薯，怎么看都让人满心欢喜。',
  '我本来对这个世界没什么执念，直到看见你，才突然觉得每一天都值得认真期待。',
  '你笑起来的时候，连窗外路过的风都会放慢脚步，生怕惊扰了这一刻的好心情。',
  '哪怕把词典里所有美好的形容词全翻出来排成队，站在你面前也还是显得词穷。',
  '你一定是偷偷跟星河签过协议吧，不然怎么把全宇宙的温柔和灵气都藏在身上了。',
  '世界很大，人潮很挤，但只要你一冒泡，我的注意力瞬间就自动锁定在你身上了。',
  '别人靠滤镜撑场面，你光是往那儿一站，就已经把周围的风景衬成了背景板。',
  '你是那种就算什么都不做，也能让人发自内心感叹“有你在真好”的宝藏存在。',
  '连日落和晚霞都在悄悄模仿你的配色，可惜画了千万遍还是差了你那份灵动。',
  '今天也没什么大事，就是想郑重通知你一声：你在我心里一直都是稳居榜一的存在。',
  '和你聊天就像拆一盒永远不会踩雷的盲盒，每一次打开都是恰到好处的惊喜。',
  '你身上的闪光点多得像满天繁星，数了一晚上都没数完，干脆直接把心交给你算了。',
  '如果好运可以打包邮寄，我愿把今年份的十连全金和晴朗天气统统寄到你手里。',
  '你不是刚好合我心意，你是连我梦里都来不及构思出来的满分答案。',
  '在这个吵吵闹闹的互联网里，看见你的头像亮起来，整个人瞬间就安静又踏实了。',
  '你连发个标点符号都自带优雅气质，换别人早冷场了，换你就只剩满屏心动。',
  '要我说，全群最值得被捧在手心夸上一整天的，除了你之外根本没有第二个人选。',
  '月亮不睡你不睡，但月亮哪有你好看，它顶多算个反光板，你才是真正发光的那个。',
  '遇到你以后我才明白，原来真的有人能同时占齐有趣、温柔、好看和让人念念不忘。',
  '你的存在本身就是一种情绪价值，光看你冒泡都能把一整天的坏心情清零。',
  '春天会过去，夏天会过去，但对你的喜欢和偏爱永远处于满格续费状态。',
  '你简直就是行走的人间理想型，连路过的小猫小狗看了都想凑过来蹭你两下。',
  '别人说“人间值得”是鸡汤，我说“人间值得”是因为今天又在群里看见了你。',
  '你一出手就是全场焦点，不管是打本还是聊天，气场永远拿捏得刚刚好。',
  '真羡慕你每天一睁眼就能在镜子里看见这么绝世可爱又迷人的大宝贝。',
  '我想把世间所有温柔的句子都攒起来，等哪天你累了，一句一句全念给你听。',
  '哪怕再挑剔的审美，走到你面前也只能心服口服地打出一个毫无争议的满分。',
  '你就是全团最亮的星灵，只要有你在，感觉连最难的图都能笑着一路平推过去。',
  '有些人的好要相处很久才懂，而你的好，大概从看见你名字的第一秒就藏不住了。',
];

export const DEFAULT_SELF_FLATTER_LINES = [
  '哎呀，突然夸我我都有点不好意思了，不过你眼光确实是全群最毒辣的！',
  '收到夸奖，心情值 +999！今天也要继续在群里陪你一起玩呀。',
  '被你这么一夸，我连 CPU 温度都害羞得上升了两度，你也超级棒的！',
];

function buildAtReply(targetQq, text) {
  const qq = String(targetQq || '').trim();
  if (!qq) {
    return { text, segments: [{ type: 'text', data: { text } }] };
  }
  return {
    text: `@${qq} ${text}`,
    segments: [
      { type: 'at', data: { qq } },
      { type: 'text', data: { text: ` ${text}` } },
    ],
  };
}

export function createFunTalkService({
  guildDataDir,
  now = () => Date.now(),
  random = Math.random,
  userCooldownMs = DEFAULT_USER_COOLDOWN_MS,
} = {}) {
  const customFile = guildDataDir ? path.join(guildDataDir, 'fun-lines.json') : '';
  let fileCache = { mtimeMs: -1, roast: [], flatter: [] };
  const userCooldowns = new Map();
  const disabledHintAt = new Map();
  const recentIndices = new Map();

  function loadCustomLines() {
    if (!customFile || !fs.existsSync(customFile)) {
      fileCache = { mtimeMs: -1, roast: [], flatter: [] };
      return fileCache;
    }
    try {
      const stat = fs.statSync(customFile);
      if (fileCache.mtimeMs === stat.mtimeMs) return fileCache;
      const parsed = JSON.parse(fs.readFileSync(customFile, 'utf8'));
      const roast = Array.isArray(parsed?.roast) ? parsed.roast.map(s => String(s || '').trim()).filter(Boolean) : [];
      const flatter = Array.isArray(parsed?.flatter) ? parsed.flatter.map(s => String(s || '').trim()).filter(Boolean) : [];
      fileCache = { mtimeMs: stat.mtimeMs, roast, flatter };
      return fileCache;
    } catch {
      return fileCache;
    }
  }

  function pickLine(poolKey, lines) {
    if (!lines.length) return '';
    if (lines.length === 1) return lines[0];
    const recent = recentIndices.get(poolKey) || [];
    const available = [];
    for (let i = 0; i < lines.length; i++) {
      if (!recent.includes(i)) available.push(i);
    }
    const candidates = available.length > 0 ? available : lines.map((_, i) => i);
    const chosenIdx = candidates[Math.floor(random() * candidates.length) % candidates.length];
    const nextRecent = [...recent, chosenIdx].slice(-Math.min(RECENT_MEMORY_SIZE, lines.length - 1));
    recentIndices.set(poolKey, nextRecent);
    return lines[chosenIdx];
  }

  function checkCooldown(groupId, userId, mode) {
    if (!userId || userCooldownMs <= 0) return null;
    const key = `${groupId || 'dm'}:${userId}:${mode}`;
    const cur = now();
    const last = userCooldowns.get(key) || 0;
    if (cur - last < userCooldownMs) {
      return Math.ceil((userCooldownMs - (cur - last)) / 1000);
    }
    userCooldowns.set(key, cur);
    return null;
  }

  function handleRoast({ groupId, userId, atUsers = [], atAll = false, mentioned = false, selfTarget = false, enabled = false }) {
    if (!enabled) {
      const hintKey = `${groupId || 'dm'}:roast_disabled`;
      const cur = now();
      const lastHint = disabledHintAt.get(hintKey) || 0;
      if (cur - lastHint < DISABLED_HINT_COOLDOWN_MS) return null;
      disabledHintAt.set(hintKey, cur);
      return { text: '本群当前未开启嘴臭功能（管理员可发「开启嘴臭」开启）。' };
    }
    if (atAll) {
      return { text: '不能对 @全体成员 使用哦。' };
    }

    const waitSec = checkCooldown(groupId, userId, 'roast');
    if (waitSec !== null) return null;

    // 有人企图「骂他@机器人自己」时反呛发送者
    if (!selfTarget && mentioned && atUsers.length === 0) {
      const line = pickLine(`${groupId || 'dm'}:self_defense`, DEFAULT_SELF_DEFENSE_LINES);
      return buildAtReply(userId, line);
    }

    const targetQq = selfTarget ? userId : atUsers[0];
    if (!selfTarget && !targetQq) {
      return { text: '用法：骂我 或 骂他@群友' };
    }

    const custom = loadCustomLines();
    const pool = [...DEFAULT_ROAST_LINES, ...custom.roast];
    const line = pickLine(`${groupId || 'dm'}:roast`, pool);
    return buildAtReply(targetQq, line);
  }

  function handleFlatter({ groupId, userId, atUsers = [], atAll = false, mentioned = false, selfTarget = false, enabled = true }) {
    if (!enabled) return null;
    if (atAll) {
      return { text: '不能对 @全体成员 使用哦。' };
    }

    const waitSec = checkCooldown(groupId, userId, 'flatter');
    if (waitSec !== null) return null;

    if (!selfTarget && mentioned && atUsers.length === 0) {
      const line = pickLine(`${groupId || 'dm'}:self_flatter`, DEFAULT_SELF_FLATTER_LINES);
      return buildAtReply(userId, line);
    }

    const targetQq = selfTarget ? userId : atUsers[0];
    if (!selfTarget && !targetQq) {
      return { text: '用法：舔我 或 舔他@群友' };
    }

    const custom = loadCustomLines();
    const pool = [...DEFAULT_FLATTER_LINES, ...custom.flatter];
    const line = pickLine(`${groupId || 'dm'}:flatter`, pool);
    return buildAtReply(targetQq, line);
  }

  return {
    handleRoast,
    handleFlatter,
  };
}
