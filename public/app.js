import { drawEquipCard } from './card.js';
import { initImageSearch } from './image-search.js';

const TYPE_LABEL = { weapon: '武器', passiveSkill: '徽章', costume: '服装', pet: '使魔' };
// merged.json 与游戏底层 AttackType 一致：light = 雷电/电属性，power = 能量属性
const DAMAGE_LABEL = { physic: '物理', fire: '火焰', snow: '冰霜', light: '雷电', power: '能量', poison: '毒', none: '无' };
const TYPES = [['all', '全部'], ['weapon', '武器'], ['passiveSkill', '徽章'], ['costume', '服装'], ['pet', '使魔']];
const NUM_KEYS = [
  'uid', 'id', 'rarity', 'cost', 'maxlv', 'damageBase', 'damageAdd', 'damageMaxLv',
  'ammoBase', 'ammoAdd', 'ammoMaxLv', 'fireRateBase', 'fireRateAdd', 'fireRateMaxLv',
  'countDownTimeBase', 'countDownTimeAdd', 'countDownTimeMaxLv', 'hpBase', 'hpAdd', 'hpMaxLv',
  'criticalRate', 'multiShootLineNum', 'posterId', 'seriesId', 'limitedNumber',
];
const THEME_KEY = 'bh2-theme';

const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];

function n(value) {
  const x = Number(value);
  return Number.isFinite(x) ? x : 0;
}
function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function trimZeros(str) {
  return String(str).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}
function fmtInt(value) {
  return Math.round(n(value)).toLocaleString('zh-CN');
}
function fmtDec(value, digits = 2) {
  return trimZeros(n(value).toFixed(digits));
}
function fmtPct(value, digits = 1) {
  return `${trimZeros(n(value).toFixed(digits))}%`;
}
function iconSrc(img) {
  const raw = String(img ?? '');
  if (!raw || raw === '0') return null;
  const name = raw.length < 4 ? raw.padStart(3, '0') : raw;
  return {
    local: `/icons/equips/${name}.png`,
    remote: `https://static.image.mihoyo.com/hsod2_webview/images/broadcast_top/equip_icon/png/${name}.png`,
  };
}
function imgTag(item, cls = '') {
  const src = iconSrc(item && item.img);
  if (!src) return `<span class="${cls}" aria-hidden="true"></span>`;
  return `<img class="${cls}" src="${src.local}" data-remote="${src.remote}" alt="" loading="lazy" decoding="async">`;
}
function cleanText(value) {
  return esc(value).replace(/#n/g, '<br>').replace(/#!ALB\([^)]*\)/g, '');
}
// 装备在某等级的数值。游戏里攻击/生命是舍去小数（不是四舍五入）；
// 满级时直接用数据里存的满级值（如 damageMaxLv），这是游戏给的权威值。
const STAT_KEYS = {
  damage: ['damageBase', 'damageAdd', 'damageMaxLv', true],
  hp: ['hpBase', 'hpAdd', 'hpMaxLv', true],
  ammo: ['ammoBase', 'ammoAdd', 'ammoMaxLv', false],
  fireRate: ['fireRateBase', 'fireRateAdd', 'fireRateMaxLv', false],
};
function itemStat(item, kind, lv) {
  const [baseKey, addKey, maxKey, integer] = STAT_KEYS[kind];
  const cap = Math.max(1, Math.round(n(item.maxlv) || 1));
  const level = clamp(Math.round(n(lv) || cap), 1, cap);
  if (level === cap && n(item[maxKey]) > 0) return n(item[maxKey]);
  const value = statAt(item[baseKey], item[addKey], item.maxlv, level);
  return integer ? Math.floor(value + 1e-6) : value;
}
function statAt(base, add, maxlv, lv) {
  const cap = Math.max(1, Math.round(n(maxlv) || n(lv) || 1));
  const level = clamp(Math.round(n(lv) || cap), 1, cap);
  return n(base) + n(add) * (level - 1);
}

const state = {
  items: [],
  byUid: new Map(),
  byId: new Map(),
  version: '',
  tab: 'dex',
  dex: { q: '', type: 'all', rarity: 'all', baseType: 'all', series: 'all', sort: 'rarity', shown: 120 },
};

const detail = $('#detail-dialog');

/* theme */
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-btn').innerHTML = theme === 'dark'
    ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/></svg>';
  localStorage.setItem(THEME_KEY, theme);
}
applyTheme(localStorage.getItem(THEME_KEY) || 'light');
$('#theme-btn').addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

/* image fallback */
document.addEventListener('error', event => {
  const img = event.target;
  if (!(img instanceof HTMLImageElement)) return;
  if (img.dataset.remote) {
    const remote = img.dataset.remote;
    delete img.dataset.remote;
    img.src = remote;
  } else {
    img.classList.add('broken');
  }
}, true);

function normalize(raw) {
  const item = { ...raw };
  for (const key of NUM_KEYS) item[key] = n(raw[key]);
  item.type = raw.type || 'weapon';
  item.title = String(raw.title ?? '');
  item.skills = Array.isArray(raw.skills) ? raw.skills.filter(skill => skill && typeof skill === 'object') : [];
  item.skins = Array.isArray(raw.skins) ? raw.skins : [];
  item.searchText = `${item.title} ${item.id} ${item.baseType || ''} ${item.seriesText || ''} ${item.skills.map(skill => `${skill.title || ''} ${skill.desc || ''} ${skill.maxLvDesc || ''}`).join(' ')}`.toLowerCase();
  return item;
}

async function init() {
  try {
    const [dataRes, versionRes, aliasRes] = await Promise.all([
      fetch('/data/merged.json'),
      fetch('/data/versions.json').catch(() => null),
      fetch('/api/aliases').then(r => (r.ok ? r : fetch('/data/equip-aliases.json'))).catch(() => fetch('/data/equip-aliases.json').catch(() => null)),
    ]);
    if (!dataRes.ok) throw new Error('data request failed');
    const raw = await dataRes.json();
    let versions = {};
    if (versionRes && versionRes.ok) {
      try { versions = await versionRes.json(); } catch {}
    }
    state.items = raw.map(normalize);
    for (const item of state.items) {
      state.byUid.set(item.uid, item);
      if (item.id) state.byId.set(item.id, item);
    }
    state.version = versions.merged?.version || '';
    state.liveVersion = versions.original?.version || '';
    $('#version').textContent = state.version ? `v${state.version}` : '';
    if (aliasRes && aliasRes.ok) {
      try {
        const aliasDoc = await aliasRes.json();
        const byTitleAliases = new Map();
        for (const [alias, targets] of Object.entries(aliasDoc?.aliases || {})) {
          for (const t of (Array.isArray(targets) ? targets : [targets])) {
            if (!byTitleAliases.has(t)) byTitleAliases.set(t, []);
            byTitleAliases.get(t).push(String(alias).toLowerCase());
          }
        }
        for (const item of state.items) {
          const extra = byTitleAliases.get(item.title);
          if (extra && extra.length) item.searchText += ' ' + extra.join(' ');
        }
      } catch {}
    }
    buildTypeSeg();
    buildSelects();
    bindEvents();
    renderDex();
  } catch (err) {
    console.error(err);
    $('#dex-grid').innerHTML = '<div class="empty">数据加载失败：先在终端运行 npm run update</div>';
  }
}

function buildTypeSeg() {
  $('#type-seg').innerHTML = TYPES
    .map(([value, label]) => `<button type="button" data-type="${value}" class="${value === state.dex.type ? 'is-active' : ''}">${label}</button>`)
    .join('');
}

function buildSelects() {
  const rarities = [...new Set(state.items.map(it => it.rarity))].filter(Boolean).sort((a, b) => b - a);
  $('#rarity-select').innerHTML = '<option value="all">全部星级</option>' +
    rarities.map(r => `<option value="${r}">${r}★</option>`).join('');

  const baseTypes = [...new Set(state.items.filter(it => it.type === 'weapon' && it.baseType).map(it => it.baseType))]
    .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
  $('#base-select').innerHTML = '<option value="all">全部武器类型</option>' +
    baseTypes.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('');

  const series = new Map();
  for (const item of state.items) {
    if (item.seriesText && item.seriesText !== '无' && !series.has(item.seriesId)) series.set(item.seriesId, item.seriesText);
  }
  const sortedSeries = [...series.entries()].sort((a, b) => a[0] - b[0]);
  $('#series-select').innerHTML = '<option value="all">全部系别</option>' +
    sortedSeries.map(([id, text]) => `<option value="${id}">${esc(text)}</option>`).join('');
}

function dexList() {
  const { q, type, rarity, baseType, series, sort } = state.dex;
  const needle = q.trim().toLowerCase();
  const list = state.items.filter(item => {
    if (type !== 'all' && item.type !== type) return false;
    if (rarity !== 'all' && item.rarity !== Number(rarity)) return false;
    if (baseType !== 'all' && item.baseType !== baseType) return false;
    if (series !== 'all' && String(item.seriesId) !== series) return false;
    if (needle && !item.searchText.includes(needle)) return false;
    return true;
  });
  list.sort((a, b) => {
    if (sort === 'rarity') return b.rarity - a.rarity || b.id - a.id;
    if (sort === 'atk') return (b.damageMaxLv - a.damageMaxLv) || (b.rarity - a.rarity) || b.id - a.id;
    if (sort === 'name') return a.title.localeCompare(b.title, 'zh-Hans-CN');
    return a.id - b.id || a.uid - b.uid;
  });
  return list;
}

function renderDex() {
  const list = dexList();
  const shown = Math.min(state.dex.shown, list.length);
  $('#dex-count').textContent = `${list.length} 件`;
  $('#dex-grid').innerHTML = list.length
    ? list.slice(0, shown).map(item => `
        <button class="equip-card" type="button" data-uid="${item.uid}">
          <div class="equip-icon">${imgTag(item)}</div>
          <div class="equip-name" title="${esc(item.title)}">${esc(item.title)}</div>
          <div class="equip-meta"><span class="rarity">${item.rarity}★</span><span>No.${item.id}</span></div>
        </button>`).join('')
    : '<div class="empty">没有匹配的装备</div>';
}

function openDetail(uid) {
  const item = state.byUid.get(Number(uid));
  if (!item) return;
  detail.innerHTML = renderDetail(item);
  if (!detail.open) detail.showModal();
  requestAnimationFrame(() => {
    const scroll = $('.sheet-scroll', detail);
    if (scroll) scroll.scrollTop = 0;
  });
  showEquipCard(item);
}

function itemChip(entry) {
  if (!entry) return '';
  const target = entry.type === 'equipment' ? state.byId.get(n(entry.id)) : null;
  const content = `${entry.img ? imgTag(entry) : ''}<span>${esc(entry.name || entry.title || '')}</span>`;
  return target
    ? `<button type="button" class="item-chip" data-uid="${target.uid}">${content}</button>`
    : `<span class="item-chip">${content}</span>`;
}

function renderEvolution(item) {
  const formula = item.evolveFormula;
  if (!formula) return '';
  const inputs = Array.isArray(formula.input) ? formula.input : [];
  const outputs = Array.isArray(formula.output) ? formula.output : [];
  if (!inputs.length && !outputs.length) return '';
  const rows = [];
  for (const entry of inputs) {
    const mats = Array.isArray(entry.materials) && entry.materials.length
      ? `<div class="mats">${entry.materials.map(mat => `<span class="mat">${esc(mat.name)} ×${n(mat.num)}</span>`).join('')}</div>` : '';
    rows.push(`<div class="formula-row">${itemChip(entry.input)}<span class="arrow">→</span>${itemChip(entry.output)}${mats}</div>`);
  }
  for (const entry of outputs) {
    rows.push(`<div class="formula-row">${itemChip(entry.input)}<span class="arrow">→</span>${itemChip(entry.output)}</div>`);
  }
  return `<div class="section"><div class="section-title">进化</div><div class="formula-list">${rows.join('')}</div></div>`;
}

function renderAwaken(item) {
  const awaken = Array.isArray(item.awakenFormula) ? item.awakenFormula : [];
  if (!awaken.length) return '';
  const chips = awaken.map(entry => {
    let target = null;
    let name = '';
    if (entry && typeof entry === 'object') {
      target = entry.type === 'equipment' ? state.byId.get(n(entry.id)) : null;
      name = entry.name || entry.title || '';
    } else {
      target = state.byUid.get(n(entry)) || state.byId.get(n(entry));
      name = target ? target.title : `#${entry}`;
    }
    const content = target
      ? `${imgTag(target)}<span>${esc(target.title)}</span>`
      : `<span>${esc(name)}</span>`;
    return target
      ? `<button type="button" class="item-chip" data-uid="${target.uid}">${content}</button>`
      : `<span class="item-chip">${content}</span>`;
  });
  return `<div class="section"><div class="section-title">觉醒材料</div><div class="formula-list"><div class="formula-row">${chips.join('')}</div></div></div>`;
}

function renderSkins(item) {
  if (!item.skins.length) return '';
  return `<div class="section"><div class="section-title">皮肤</div><div class="formula-list">
    ${item.skins.map(skin => `<div class="formula-row"><span class="item-chip"><span>${esc(skin.name || '')}</span></span></div>`).join('')}
  </div></div>`;
}

function renderDetail(item) {
  const file = `${safeName(item.title)}-图鉴卡.png`;
  const more = [renderEvolution(item), renderAwaken(item), renderSkins(item)].join('').trim();
  return `
    <button class="icon-btn sheet-close" type="button" data-close aria-label="关闭">
      <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>
    </button>
    <div class="sheet-scroll card-sheet">
      <div class="card-sheet-head">
        <div class="card-sheet-title"><b>${esc(item.title)}</b></div>
        <div class="card-actions">
          <button type="button" class="ghost-btn" data-card-copy disabled><span>复制</span></button>
          <a class="ghost-btn primary" data-card-dl download="${esc(file)}" aria-disabled="true">下载 PNG</a>
        </div>
      </div>
      <div class="card-preview"><div class="empty">正在生成图鉴卡…</div></div>
      ${guideDetailSection(item)}
      ${more ? `<details class="more-info"><summary>更多资料（进化 / 觉醒 / 皮肤）</summary>${more}</details>` : ''}
    </div>`;
}

function bindEvents() {
  bindGuides();
  bindEquipCard();
  let searchTimer;
  $('#search-input').addEventListener('input', event => {
    const value = event.target.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.dex.q = value;
      state.dex.shown = 120;
      renderDex();
    }, 120);
  });

  $('#type-seg').addEventListener('click', event => {
    const button = event.target.closest('[data-type]');
    if (!button) return;
    state.dex.type = button.dataset.type;
    state.dex.baseType = 'all';
    state.dex.shown = 120;
    $$('#type-seg [data-type]').forEach(b => b.classList.toggle('is-active', b === button));
    const baseSelect = $('#base-select');
    baseSelect.value = 'all';
    baseSelect.hidden = !(state.dex.type === 'all' || state.dex.type === 'weapon');
    renderDex();
  });

  $('#rarity-select').addEventListener('change', event => {
    state.dex.rarity = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#base-select').addEventListener('change', event => {
    state.dex.baseType = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#series-select').addEventListener('change', event => {
    state.dex.series = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });
  $('#sort-select').addEventListener('change', event => {
    state.dex.sort = event.target.value;
    state.dex.shown = 120;
    renderDex();
  });

  $('#dex-grid').addEventListener('click', event => {
    const card = event.target.closest('[data-uid]');
    if (card) openDetail(card.dataset.uid);
  });

  const observer = new IntersectionObserver(entries => {
    if (!entries[0].isIntersecting || state.tab !== 'dex') return;
    const list = dexList();
    if (state.dex.shown < list.length) {
      state.dex.shown += 120;
      renderDex();
    }
  }, { rootMargin: '500px' });
  observer.observe($('#dex-sentinel'));

  $('#tabs').addEventListener('click', event => {
    const button = event.target.closest('[data-tab]');
    if (!button) return;
    state.tab = button.dataset.tab;
    $$('.tab').forEach(tab => tab.classList.toggle('is-active', tab === button));
    $('#dex-panel').hidden = state.tab !== 'dex';
    $('#guides-panel').hidden = state.tab !== 'guides';
    if (state.tab === 'guides') showGuides();
  });

  detail.addEventListener('click', event => {
    if (event.target.closest('[data-close]')) {
      detail.close();
      return;
    }
    const target = event.target.closest('[data-uid]');
    if (target) {
      openDetail(target.dataset.uid);
      return;
    }
    if (event.target === detail) detail.close();
  });
}

/* 装备图鉴卡：详情直接展示这张卡 */
const cardCache = new Map(); // uid -> { blob, url }
let cardToken = 0;

function cardStats(item) {
  const out = [];
  const maxLv = item.maxlv || 1;
  if (item.type === 'weapon') {
    out.push({ label: '满级攻击', value: fmtInt(itemStat(item, 'damage', maxLv)) });
    out.push({ label: '载弹', value: fmtDec(itemStat(item, 'ammo', maxLv), 1) });
    out.push({ label: '攻速', value: fmtDec(itemStat(item, 'fireRate', maxLv), 2) });
    out.push({ label: '暴击率', value: fmtPct(item.criticalRate * 100, 0) });
    if (item.multiShootLineNum > 1) out.push({ label: '弹片', value: fmtInt(item.multiShootLineNum) });
  } else if (item.type === 'costume') {
    out.push({ label: '满级生命', value: fmtInt(itemStat(item, 'hp', maxLv)) });
  } else if (item.type === 'pet' && item.criticalRate) {
    out.push({ label: '暴击率', value: fmtPct(item.criticalRate * 100, 1) });
  }
  if (item.cost) out.push({ label: '负重', value: fmtInt(item.cost) });
  return out;
}

async function buildEquipCard(item) {
  if (cardCache.has(item.uid)) return cardCache.get(item.uid);
  const poster = item.posterId > 0 ? (item.posters || []).find(p => p.id === item.posterId) || {} : null;
  const canvas = await drawEquipCard(item, {
    iconUrl: iconSrc(item.img)?.local,
    typeLabel: TYPE_LABEL[item.type] || '',
    damageLabel: item.damageType && item.damageType !== 'none' ? DAMAGE_LABEL[item.damageType] : '',
    damageLabelOf: t => (t && t !== 'none' ? DAMAGE_LABEL[t] || '' : ''),
    stats: cardStats(item),
    version: state.version,
    art: poster ? { url: `/proxy/awaken/${item.posterId}`, name: poster.name, desc: poster.desc } : null,
  });
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  const card = { blob, url: URL.createObjectURL(blob) };
  cardCache.set(item.uid, card);
  return card;
}

async function showEquipCard(item) {
  const token = ++cardToken;
  try {
    const card = await buildEquipCard(item);
    if (token !== cardToken || !detail.open) return;
    $('.card-preview', detail).innerHTML = `<img src="${card.url}" alt="${esc(item.title)} 图鉴卡">`;
    $('[data-card-copy]', detail).disabled = false;
    const dl = $('[data-card-dl]', detail);
    dl.href = card.url;
    dl.removeAttribute('aria-disabled');
  } catch (err) {
    console.error(err);
    if (token === cardToken) $('.card-preview', detail).innerHTML = '<div class="empty">图鉴卡生成失败</div>';
  }
}

function bindEquipCard() {
  detail.addEventListener('click', event => {
    const copy = event.target.closest('[data-card-copy]');
    if (!copy) return;
    const card = [...cardCache.values()].find(c => c.url === $('[data-card-dl]', detail)?.href);
    if (card) copyImage(copy, card.blob, card.url);
  });
}

/* guides：米游社「攻略组崩崩泥头车」最新一期，点选即看 */
const GUIDE_VIEWS = [
  { key: 'build', label: '星灵配装' },
  { key: 'tier', label: '节奏榜' },
  { key: 'link', label: '使魔 Link' },
  { key: 'review', label: '装备测评' },
  { key: 'wish', label: '祈愿解析' },
  { key: 'mow', label: '割草搭配' },
];
const GUIDE_PREF_KEY = 'bh2.guides.pref';
const guides = { list: null, local: [], loading: null, error: '', posts: new Map(), postLoading: new Map(), pref: { view: 'build', star: '', review: '' } };
try { Object.assign(guides.pref, JSON.parse(localStorage.getItem(GUIDE_PREF_KEY) || '{}')); } catch {}
function saveGuidePref() {
  try { localStorage.setItem(GUIDE_PREF_KEY, JSON.stringify(guides.pref)); } catch {}
}

function guideImg(src, size = 'full') {
  return `/proxy/guide-img?s=${size}&u=${encodeURIComponent(src)}`;
}
function fmtDate(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}
function guideReviewName(title) {
  const m = String(title).match(/【([^】]+?)·(?:测评|圣痕)】/);
  return m ? m[1].trim() : String(title);
}
function guideSection(key) {
  return guides.list?.sections.find(sec => sec.key === key);
}

function loadLocalGuides() {
  return fetch('/data/local-guides.json', { cache: 'no-cache' })
    .then(r => (r.ok ? r.json() : []))
    .then(list => { guides.local = Array.isArray(list) ? list.filter(g => g && g.key && g.file) : []; })
    .catch(() => { guides.local = []; });
}

function loadGuides(force = false) {
  if (guides.loading) return guides.loading;
  const local = loadLocalGuides();
  if (guides.list && !force) return Promise.resolve(guides.list);
  guides.error = '';
  guides.loading = fetch(`/api/guides${force ? '?refresh=1' : ''}`)
    .then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      guides.list = data;
      if (force) guides.posts.clear();
      return data;
    })
    .catch(err => {
      guides.error = err.message || '加载失败';
      return guides.list;
    })
    .then(async data => { await local; return data; })
    .finally(() => { guides.loading = null; });
  return guides.loading;
}

function loadGuidePost(id, force = false) {
  if (guides.posts.has(id)) return Promise.resolve(guides.posts.get(id));
  if (guides.postLoading.has(id)) return guides.postLoading.get(id);
  const job = fetch(`/api/guides/post/${id}${force ? '?refresh=1' : ''}`)
    .then(async res => {
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      guides.posts.set(id, data);
      return data;
    })
    .finally(() => guides.postLoading.delete(id));
  guides.postLoading.set(id, job);
  return job;
}

const DARK_INK = /^#(?:[0-3][0-9a-f]){3}$/i;
function guideInline(text, attrs = {}) {
  let html = esc(text);
  if (attrs.bold) html = `<b>${html}</b>`;
  if (attrs.color && !DARK_INK.test(attrs.color)) html = `<span class="hl">${html}</span>`;
  if (attrs.link && /^https?:\/\//.test(attrs.link)) html = `<a href="${esc(attrs.link)}" target="_blank" rel="noopener">${html}</a>`;
  return html;
}

// 米游社正文是 Quill delta：行属性挂在换行符上
function renderGuideOps(ops, title = '泥头车攻略') {
  const blocks = [];
  const total = ops.filter(op => op.insert?.image).length;
  let imgNo = 0;
  let line = [];
  const endLine = (attrs = {}) => {
    const html = line.join('');
    line = [];
    if (!html.replace(/<[^>]+>/g, '').trim()) return;
    if (attrs.header === 1) blocks.push(`<h3>${html}</h3>`);
    else if (attrs.header) blocks.push(`<h4>${html}</h4>`);
    else if (attrs.list) blocks.push(`<p class="li">${html}</p>`);
    else blocks.push(`<p>${html}</p>`);
  };
  for (const op of ops) {
    const ins = op.insert;
    if (typeof ins === 'string') {
      const parts = ins.split('\n');
      parts.forEach((part, i) => {
        if (part) line.push(guideInline(part, op.attributes));
        if (i < parts.length - 1) endLine(op.attributes);
      });
    } else if (ins?.image) {
      endLine();
      imgNo++;
      blocks.push(guideImage(ins.image, { name: total > 1 ? `${title}-${imgNo}` : title }));
    } else if (ins?.divider) {
      endLine();
      blocks.push('<hr>');
    }
  }
  endLine();
  return blocks.join('');
}

function safeName(text) {
  return String(text).replace(/[【】\[\]\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
}
function guideImage(src, { eager = false, name = '泥头车攻略' } = {}) {
  const ext = (src.match(/\.(png|jpe?g|gif|webp)(?:$|\?)/i)?.[1] || 'png').toLowerCase().replace('jpeg', 'jpg');
  const file = `${safeName(name)}.${ext}`;
  const local = src.startsWith('/');
  return `<figure class="guide-img">
    <a href="${esc(src)}" target="_blank" rel="noopener" title="打开原图"><img src="${local ? esc(src) : guideImg(src)}" alt=""${eager ? '' : ' loading="lazy"'}></a>
    <figcaption class="img-tools">
      <button type="button" data-img-copy="${esc(src)}" title="复制图片到剪贴板"><svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg><span>复制</span></button>
      <a href="${local ? esc(src) : guideImg(src, 'orig')}" download="${esc(file)}" title="下载原图"><svg viewBox="0 0 24 24"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg><span>下载</span></a>
    </figcaption>
  </figure>`;
}

async function copyGuideImage(btn) {
  // 剪贴板只稳定支持 png：先取原图，不是 png 就用 canvas 转一下
  const src = btn.dataset.imgCopy;
  const url = src.startsWith('/') ? src : guideImg(src, 'orig');
  const blob = fetch(url).then(r => r.blob()).then(async b => {
    if (b.type === 'image/png') return b;
    const bmp = await createImageBitmap(b);
    const canvas = Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
    canvas.getContext('2d').drawImage(bmp, 0, 0);
    return new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  });
  return copyImage(btn, blob, url);
}

async function copyImage(btn, pngBlob, fallbackSrc) {
  const label = $('span', btn);
  const done = text => {
    label.textContent = text;
    btn.classList.toggle('is-done', text === '已复制');
    setTimeout(() => { label.textContent = '复制'; btn.classList.remove('is-done'); }, 1600);
  };
  try {
    label.textContent = '复制中…';
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': pngBlob })]);
    done('已复制');
  } catch (err) {
    // 兜底：浏览器不给剪贴板图片权限时，选中一张 <img> 走老式复制
    console.warn('剪贴板接口不可用，改用选中复制', err);
    const holder = Object.assign(document.createElement('div'), { contentEditable: 'true' });
    holder.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    const img = new Image();
    img.src = new URL(fallbackSrc, location.href).href;
    holder.append(img);
    document.body.append(holder);
    try {
      await img.decode().catch(() => {});
      const range = document.createRange();
      range.selectNode(img);
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      done(document.execCommand('copy') ? '已复制' : '复制失败');
      sel.removeAllRanges();
    } catch {
      done('复制失败');
    } finally {
      holder.remove();
    }
  }
}

function guidePostMeta(post) {
  return `<div class="guide-meta">${esc(post.title)} · ${fmtDate(post.date)} · <a href="${esc(post.url)}" target="_blank" rel="noopener">米游社原帖</a></div>`;
}

function guideViews() {
  return [...GUIDE_VIEWS.filter(v => guideSection(v.key)), ...guides.local.map(g => ({ key: g.key, label: g.label || g.title }))];
}

function renderGuideSeg() {
  const views = guideViews();
  if (!views.some(v => v.key === guides.pref.view) && views.length) guides.pref.view = views[0].key;
  $('#guide-seg').innerHTML = views.map(v =>
    `<button type="button" role="tab" data-gview="${v.key}" class="${v.key === guides.pref.view ? 'is-active' : ''}" aria-selected="${v.key === guides.pref.view}">${v.label}</button>`).join('');
}

function renderBuildView(post) {
  const groups = post.builds || [];
  const all = groups.flatMap(g => g.stars.map((star, i) => ({ ...star, label: star.name || `${g.name || '图'} ${i + 1}`, group: g.name })));
  if (!all.length) return `${guidePostMeta(post)}<div class="guide-body">${renderGuideOps(post.ops, post.title)}</div>`;
  let current = all.find(s => s.label === guides.pref.star) || all[0];
  const idx = all.indexOf(current);
  const chips = groups.map(g => `<div class="star-group"><span class="star-group-name">${esc(g.name || '配装')}</span><div class="star-chips">${g.stars.map((star, i) => {
    const label = star.name || `${g.name || '图'} ${i + 1}`;
    return `<button type="button" class="star-chip${label === current.label ? ' is-active' : ''}" data-star="${esc(label)}">${esc(label)}</button>`;
  }).join('')}</div></div>`).join('');
  // 预载前后两张，切换时不用等
  [all[(idx + 1) % all.length], all[(idx - 1 + all.length) % all.length]].forEach(s => { new Image().src = guideImg(s.image); });
  return `${guidePostMeta(post)}
    <div class="star-layout">
    <div class="star-picker">${chips}</div>
    <div class="star-view">
      <div class="star-view-head">
        <button type="button" class="icon-btn" data-star-step="-1" aria-label="上一个"><svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg></button>
        <b>${esc(current.label)}${current.group ? `<span>${esc(current.group)}</span>` : ''}</b>
        <button type="button" class="icon-btn" data-star-step="1" aria-label="下一个"><svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"/></svg></button>
      </div>
      ${guideImage(current.image, { eager: true, name: `${post.title}-${current.label}` })}
      <div class="star-hint">${idx + 1} / ${all.length} · 点图看原图 · 键盘 ← → 切换</div>
    </div>
    </div>`;
}

function renderReviewView(section) {
  const posts = section.posts;
  const current = posts.find(p => p.id === guides.pref.review) || posts[0];
  const chips = posts.length > 1
    ? `<div class="star-chips review-chips">${posts.map(p => `<button type="button" class="star-chip${p.id === current.id ? ' is-active' : ''}" data-review="${esc(p.id)}">${esc(guideReviewName(p.title))}</button>`).join('')}</div>`
    : '';
  const post = guides.posts.get(current.id);
  return { chips, id: current.id, post };
}

function renderGuideHeader() {
  const list = guides.list;
  $('#guides-version').textContent = list?.version ? `${list.version} 版本` : '';
  $('#guides-source').innerHTML = list
    ? `来源：米游社 <a href="${esc(list.authorUrl)}" target="_blank" rel="noopener">${esc(list.author)}</a> · 每类只保留最新一期 · ${fmtDate(list.fetchedAt)} 更新${list.stale ? ' · <span class="warn">米游社连不上，显示的是缓存</span>' : ''}${guides.error ? ` · <span class="warn">${esc(guides.error)}</span>` : ''}`
    : guides.loading ? '来源：米游社 · 正在拉取…' : `<span class="warn">${esc(guides.error || '米游社暂时连不上')}</span>，只显示本地收藏`;
}

function renderLocalGuide(g) {
  return `<div class="guide-meta">${esc(g.title)}${g.source ? ` · ${esc(g.source)}` : ''}${g.date ? ` · ${esc(g.date)} 收录` : ''}</div>
    <div class="guide-body local-guide">${guideImage(g.file, { eager: true, name: g.title })}</div>`;
}

function renderGuides() {
  const body = $('#guides-body');
  const list = guides.list;
  $('#guides-refresh').disabled = Boolean(guides.loading);
  renderGuideHeader();
  const localView = guides.local.find(g => g.key === guides.pref.view);
  if (localView || (!list && !guides.loading && guides.local.length)) {
    if (!localView) guides.pref.view = guides.local[0].key;
    renderGuideSeg();
    body.innerHTML = renderLocalGuide(localView || guides.local[0]);
    return;
  }
  if (!list) {
    $('#guide-seg').innerHTML = '';
    body.innerHTML = guides.loading
      ? '<div class="empty">正在从米游社拉取最新攻略…</div>'
      : `<div class="empty">${esc(guides.error || '暂无数据')}</div>`;
    return;
  }
  renderGuideSeg();
  const view = guides.pref.view;
  const section = guideSection(view);
  if (!section) {
    body.innerHTML = '<div class="empty">暂无内容</div>';
    return;
  }
  let id = section.posts[0].id;
  let prefix = '';
  if (view === 'review') {
    const r = renderReviewView(section);
    id = r.id;
    prefix = r.chips;
  }
  const post = guides.posts.get(id);
  if (!post) {
    body.innerHTML = `${prefix}<div class="empty">${view === 'build' ? '正在加载配装表（首次会识别每张图对应的星灵，约 10 秒）…' : '正在加载…'}</div>`;
    loadGuidePost(id)
      .then(() => { if (state.tab === 'guides') renderGuides(); })
      .catch(err => { body.innerHTML = `${prefix}<div class="empty">${esc(err.message || '加载失败')}</div>`; });
    return;
  }
  body.innerHTML = view === 'build'
    ? renderBuildView(post)
    : `${prefix}${view === 'tier' ? tierLagNotice() : ''}${view === 'mow' ? oldPostNotice(post) : ''}${guidePostMeta(post)}<div class="guide-body">${renderGuideOps(post.ops, post.title)}</div>`;
}

function versionLess(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}
function tierLagNotice() {
  const v = guides.list?.version;
  if (!v || !state.liveVersion || !versionLess(v, state.liveVersion)) return '';
  return `<div class="guide-notice">游戏正式服已更新到 ${esc(state.liveVersion)}，泥头车的 ${esc(state.liveVersion)} 节奏榜还没发布，下面是目前最新的 ${esc(v)} 版。发布后点右上角「刷新」即可拉到。</div>`;
}

function oldPostNotice(post) {
  const months = Math.floor((Date.now() - post.date) / (30 * 86400e3));
  if (months < 6) return '';
  return `<div class="guide-notice">这篇是泥头车 ${months} 个月前写的（目前唯一一篇割草专题），核心思路仍可参考，之后出的新装备没收录。</div>`;
}

async function showGuides(force = false) {
  const pending = loadGuides(force);
  renderGuides();
  await pending;
  renderGuides();
}

function stepStar(delta) {
  const post = guides.posts.get(guideSection('build')?.posts[0].id);
  const labels = (post?.builds || []).flatMap(g => g.stars.map((s, i) => s.name || `${g.name || '图'} ${i + 1}`));
  if (!labels.length) return;
  const idx = Math.max(0, labels.indexOf(guides.pref.star));
  guides.pref.star = labels[(idx + delta + labels.length) % labels.length];
  saveGuidePref();
  renderGuides();
}

function findGuideReview(item) {
  return guideSection('review')?.posts.find(p => {
    const name = guideReviewName(p.title);
    return name && (name === item.title || item.title.includes(name));
  });
}

function guideDetailSection(item) {
  const post = findGuideReview(item);
  if (!post) return '';
  return `<div class="section guide-ref"><div class="section-title">泥头车测评</div>
    <button type="button" class="guide-link" data-guide-review="${esc(post.id)}">${esc(post.title)}<span>${fmtDate(post.date)} · 点击在攻略页阅读</span></button></div>`;
}

function switchTab(tab) {
  $(`#tabs [data-tab="${tab}"]`)?.click();
}

function bindGuides() {
  $('#guides-refresh').addEventListener('click', () => showGuides(true));
  $('#guide-seg').addEventListener('click', event => {
    const btn = event.target.closest('[data-gview]');
    if (!btn) return;
    guides.pref.view = btn.dataset.gview;
    saveGuidePref();
    renderGuides();
  });
  $('#guides-body').addEventListener('click', event => {
    const copy = event.target.closest('[data-img-copy]');
    if (copy) return copyGuideImage(copy);
    const star = event.target.closest('[data-star]');
    if (star) {
      guides.pref.star = star.dataset.star;
      saveGuidePref();
      renderGuides();
      return;
    }
    const step = event.target.closest('[data-star-step]');
    if (step) return stepStar(Number(step.dataset.starStep));
    const review = event.target.closest('[data-review]');
    if (review) {
      guides.pref.review = review.dataset.review;
      saveGuidePref();
      renderGuides();
    }
  });
  document.addEventListener('keydown', event => {
    if (state.tab !== 'guides' || guides.pref.view !== 'build' || document.querySelector('dialog[open]')) return;
    if (event.target.closest?.('input, textarea, select')) return;
    if (event.key === 'ArrowLeft') stepStar(-1);
    if (event.key === 'ArrowRight') stepStar(1);
  });
  detail.addEventListener('click', event => {
    const link = event.target.closest('[data-guide-review]');
    if (!link) return;
    guides.pref.view = 'review';
    guides.pref.review = link.dataset.guideReview;
    saveGuidePref();
    detail.close();
    switchTab('guides');
    window.scrollTo(0, 0);
  });
  // 后台预取列表，供装备详情匹配测评
  loadGuides();
}

init();
initImageSearch({ getItems: () => state.items, openDetail });
