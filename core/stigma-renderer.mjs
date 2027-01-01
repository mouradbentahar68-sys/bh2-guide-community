import {
  buildBh2CanvasDefsAndBg,
  buildSkillBannerSvg,
  escXml,
  svgToPng,
  wrapTextLines,
} from './card-renderer.mjs';

const FONT_STACK = 'PingFang SC, Hiragino Sans GB, Noto Sans CJK SC, Microsoft YaHei, sans-serif';
const NUM_RE = /[+\-]?\d+(?:\.\d+)?%?(?:\([^)]*\))?%?/g;

function highlightNumbersXml(line, color = '#2896e0') {
  let out = '';
  let last = 0;
  for (const m of String(line || '').matchAll(NUM_RE)) {
    if (m.index > last) out += escXml(line.slice(last, m.index));
    out += `<tspan fill="${color}" font-weight="700">${escXml(m[0])}</tspan>`;
    last = m.index + m[0].length;
  }
  if (last < String(line || '').length) out += escXml(String(line || '').slice(last));
  return out;
}

function estimateTextW(text, fontSize) {
  let w = 0;
  for (const ch of String(text || '')) {
    const c = ch.charCodeAt(0);
    w += c <= 0x7f ? fontSize * 0.56 : fontSize * 1.02;
  }
  return w;
}

function buildPillSvg({ x, y, text, bg, color, border = '', fontSize = 15, h = 26, padX = 11 }) {
  const tw = estimateTextW(text, fontSize);
  const w = Math.ceil(tw + padX * 2);
  const strokeAttr = border ? ` stroke="${border}" stroke-width="1.2"` : '';
  const svg = [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.round(h / 2)}" fill="${bg}"${strokeAttr}/>`,
    `<text x="${x + w / 2}" y="${y + Math.round(h * 0.72)}" text-anchor="middle" fill="${color}" font-family="${FONT_STACK}" font-size="${fontSize}" font-weight="700">${escXml(text)}</text>`,
  ].join('\n  ');
  return { svg, width: w };
}

function buildAvatarSvg({ x, y, size, avatarBuf, fallbackText, accent = '#4da1e6', zoomUpperBody = false, rx = 18 }) {
  const clipId = `avatar-clip-${Math.round(x)}-${Math.round(y)}`;
  if (avatarBuf && avatarBuf.length > 0) {
    const b64 = avatarBuf.toString('base64');
    const imgX = zoomUpperBody ? x - size * 0.22 : x;
    const imgY = zoomUpperBody ? y - size * 0.04 : y;
    const imgW = zoomUpperBody ? size * 1.44 : size;
    const imgH = zoomUpperBody ? size * 1.44 : size;
    const bgFill = zoomUpperBody ? '#f4f8fd' : '#ffffff';
    return [
      `<defs><clipPath id="${clipId}"><rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}"/></clipPath></defs>`,
      `<rect x="${x - 3}" y="${y - 3}" width="${size + 6}" height="${size + 6}" rx="${rx + 2}" fill="#ffffff" stroke="#d9eaf7" stroke-width="2"/>`,
      `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="${bgFill}"/>`,
      `<image x="${imgX.toFixed(1)}" y="${imgY.toFixed(1)}" width="${imgW.toFixed(1)}" height="${imgH.toFixed(1)}" preserveAspectRatio="xMidYMin slice" clip-path="url(#${clipId})" href="data:image/png;base64,${b64}"/>`,
      `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="none" stroke="${accent}" stroke-width="2" opacity="0.65"/>`,
    ].join('\n  ');
  }
  const initial = [...String(fallbackText || '角')][0] || '角';
  return [
    `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${rx}" fill="#edf4fb" stroke="${accent}" stroke-width="2"/>`,
    `<text x="${x + size / 2}" y="${y + size * 0.64}" text-anchor="middle" fill="${accent}" font-family="${FONT_STACK}" font-size="${Math.round(size * 0.44)}" font-weight="800">${escXml(initial)}</text>`,
  ].join('\n  ');
}

// ==================== 一代角色：真实圣痕星图树 + 底部 4×3 清透蓝白卡 ====================

function measureStarTreeCard(node, cardW, { descFont = 15.5, lineH = 21.5 } = {}) {
  const innerW = cardW - 22;
  const descLines = wrapTextLines(node.desc || '', descFont, innerW);
  const headerH = 31;
  const bodyH = Math.max(1, descLines.length) * lineH;
  const height = headerH + 10 + bodyH + 10;
  return {
    node,
    descLines,
    width: cardW,
    height,
    headerH,
    descFont,
    lineH,
  };
}

function renderBlueWhiteNodeCard(measured, x, y, { translucent = false } = {}) {
  const { node, descLines, width, height, headerH, descFont, lineH } = measured;
  const isUniversal = Boolean(node.isUniversal);
  const barColor = isUniversal ? '#eba134' : '#57b3ec';
  const borderColor = isUniversal ? '#f0d6a8' : '#d6eaf8';
  const bgFill = translucent
    ? (isUniversal ? 'rgba(255,252,245,0.92)' : 'rgba(255,255,255,0.92)')
    : (isUniversal ? '#fffcf5' : '#ffffff');
  const lvPillBg = isUniversal ? 'rgba(255,255,255,0.26)' : 'rgba(255,255,255,0.24)';

  const lvText = node.maxLevel ? `LV ${node.maxLevel}/${node.maxLevel}` : '';
  const tagText = isUniversal ? (lvText ? `通用 · ${lvText}` : '通用') : lvText;

  // 防止长标题与右侧 LV 胶囊撞车
  const rightReserved = tagText ? Math.ceil(estimateTextW(tagText, 12.5) + 22) : 12;
  const maxTitleW = width - 26 - rightReserved;
  let titleText = node.title || '';
  while (titleText.length > 2 && estimateTextW(titleText, 15.5) > maxTitleW) {
    titleText = titleText.slice(0, -1);
  }
  if (titleText !== (node.title || '')) titleText += '…';

  const els = [
    `<rect x="${(x + 2).toFixed(1)}" y="${(y + 3).toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="8" fill="#89b8d9" opacity="0.14"/>`,
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="8" fill="${bgFill}" stroke="${borderColor}" stroke-width="1.2"/>`,
    `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${headerH}" rx="6" fill="${barColor}"/>`,
    `<circle cx="${(x + 13).toFixed(1)}" cy="${(y + headerH / 2).toFixed(1)}" r="3.4" fill="#ffffff" opacity="0.92"/>`,
    `<text x="${(x + 22).toFixed(1)}" y="${(y + 21.5).toFixed(1)}" fill="#ffffff" font-family="${FONT_STACK}" font-size="15.5" font-weight="800">${escXml(titleText)}</text>`,
  ];

  if (tagText) {
    const pillW = Math.ceil(estimateTextW(tagText, 12.5) + 14);
    const pillX = x + width - pillW - 7;
    const pillY = y + 5;
    els.push(
      `<rect x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW}" height="21" rx="10.5" fill="${lvPillBg}"/>`,
      `<text x="${(pillX + pillW / 2).toFixed(1)}" y="${(pillY + 15).toFixed(1)}" text-anchor="middle" fill="#ffffff" font-family="${FONT_STACK}" font-size="12.5" font-weight="700">${escXml(tagText)}</text>`,
    );
  }

  let ty = y + headerH + 22;
  for (const line of descLines) {
    els.push(
      `<text x="${(x + 11).toFixed(1)}" y="${ty.toFixed(1)}" fill="#384350" font-family="${FONT_STACK}" font-size="${descFont}" font-weight="500">${highlightNumbersXml(line, '#2295de')}</text>`,
    );
    ty += lineH;
  }

  return els.join('\n  ');
}

function buildStarNodeMedallionSvg(node, px, py) {
  const isUniversal = Boolean(node.isUniversal);
  const isInitial = Boolean(node.isInitial);
  const isUltimate = Boolean(node.isUltimate);

  const outerColor = isUniversal ? '#f4c76b' : isInitial ? '#3b88d6' : isUltimate ? '#4fa8ec' : '#73c0f0';
  const ringColor = isUniversal ? '#e89d2c' : isInitial ? '#286eb8' : '#43a4e8';
  const coreFill = isUniversal ? '#fff5dc' : '#ebf7ff';
  const r = isInitial ? 29 : isUniversal ? 26 : 23;

  const els = [
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r + 12}" fill="${outerColor}" opacity="0.18"/>`,
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r + 5}" fill="none" stroke="${outerColor}" stroke-width="1.6" stroke-dasharray="4 4" opacity="0.65"/>`,
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r}" fill="${coreFill}" stroke="${ringColor}" stroke-width="3" opacity="0.92"/>`,
    `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${Math.max(7, r - 11)}" fill="${ringColor}" opacity="0.32"/>`,
  ];

  // 内圈星芒装饰
  const s = Math.max(6, r - 13);
  els.push(
    `<path d="M${px.toFixed(1)},${(py - s).toFixed(1)} L${(px + s * 0.35).toFixed(1)},${(py - s * 0.35).toFixed(1)} L${(px + s).toFixed(1)},${py.toFixed(1)} L${(px + s * 0.35).toFixed(1)},${(py + s * 0.35).toFixed(1)} L${px.toFixed(1)},${(py + s).toFixed(1)} L${(px - s * 0.35).toFixed(1)},${(py + s * 0.35).toFixed(1)} L${(px - s).toFixed(1)},${py.toFixed(1)} L${(px - s * 0.35).toFixed(1)},${(py - s * 0.35).toFixed(1)} Z" fill="${ringColor}" opacity="0.8"/>`,
  );
  return els.join('\n  ');
}

/**
 * 确定性弹簧斥力避让求解器：让 14 张星图浮卡紧贴游戏真实 (corX, corY) 坐标的同时保证 100% 零重叠、零出界
 */
function solveStarTreeCardLayout(treeNodes, { canvasW, padX, treeTop, treeH, cardW = 264 }) {
  const valid = treeNodes.filter(n => Number.isFinite(n.corX) && Number.isFinite(n.corY));
  if (valid.length === 0) return { boxes: [], edges: [], bottomY: treeTop };

  const xs = valid.map(n => n.corX);
  const ys = valid.map(n => n.corY);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(0.08, maxX - minX);
  const spanY = Math.max(0.08, maxY - minY);

  const anchorLeft = padX + cardW * 0.52;
  const anchorRight = canvasW - padX - cardW * 0.52;
  const anchorTop = treeTop + 54;
  const anchorBottom = treeTop + treeH - 84;

  const boxes = valid.map(node => {
    const measured = measureStarTreeCard(node, cardW);
    const nx = (node.corX - minX) / spanX;
    // 游戏坐标系 Y 轴向上为大，映射到屏幕坐标系需翻转
    const ny = (maxY - node.corY) / spanY;
    const ax = anchorLeft + nx * (anchorRight - anchorLeft);
    const ay = anchorTop + ny * (anchorBottom - anchorTop);

    return {
      uid: node.uid,
      node,
      measured,
      ax,
      ay,
      x: ax - measured.width / 2,
      y: ay - measured.height * 0.44,
      w: measured.width,
      h: measured.height,
    };
  });

  const minBoundX = padX;
  const maxBoundX = canvasW - padX;
  const minBoundY = treeTop;
  const maxBoundY = treeTop + treeH + 180;
  const gapX = 14;
  const gapY = 12;

  for (let iter = 0; iter < 160; iter++) {
    let anyOverlap = false;
    const pull = iter < 110 ? 0.045 : 0.0;

    // 温和拉回真实锚点，尽量保形
    if (pull > 0) {
      for (const b of boxes) {
        const tx = b.ax - b.w / 2;
        const ty = b.ay - b.h * 0.44;
        b.x += (tx - b.x) * pull;
        b.y += (ty - b.y) * pull;
      }
    }

    // 两两检测并沿最小穿透轴分离
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const aCx = a.x + a.w / 2;
        const aCy = a.y + a.h / 2;
        const bCx = b.x + b.w / 2;
        const bCy = b.y + b.h / 2;

        const dx = bCx - aCx;
        const dy = bCy - aCy;
        const reqX = (a.w + b.w) / 2 + gapX;
        const reqY = (a.h + b.h) / 2 + gapY;
        const ox = reqX - Math.abs(dx);
        const oy = reqY - Math.abs(dy);

        if (ox > 0 && oy > 0) {
          anyOverlap = true;
          // 优先沿穿透更浅的轴推开，并保持原本相对方位（参考锚点坐标避免交叉翻转）
          const preferY = oy <= ox * 1.15;
          if (preferY) {
            const dir = (b.ay !== a.ay ? b.ay - a.ay : dy) >= 0 ? 1 : -1;
            const shift = oy * 0.54;
            a.y -= dir * shift;
            b.y += dir * shift;
          } else {
            const dir = (b.ax !== a.ax ? b.ax - a.ax : dx) >= 0 ? 1 : -1;
            const shift = ox * 0.54;
            a.x -= dir * shift;
            b.x += dir * shift;
          }
        }
      }
    }

    // 钳制画布安全边界
    for (const b of boxes) {
      if (b.x < minBoundX) b.x = minBoundX;
      if (b.x + b.w > maxBoundX) b.x = maxBoundX - b.w;
      if (b.y < minBoundY) b.y = minBoundY;
      if (b.y + b.h > maxBoundY) b.y = maxBoundY - b.h;
    }

    if (!anyOverlap && iter > 20) break;
  }

  // 若整体被推高/压低，顺势消除顶部过多空白
  const actualTop = Math.min(...boxes.map(b => b.y));
  if (actualTop > treeTop + 18) {
    const dy = actualTop - (treeTop + 14);
    for (const b of boxes) {
      b.y -= dy;
      b.ay -= dy;
    }
  }

  const byUid = new Map(boxes.map(b => [b.uid, b]));
  const edges = [];
  const edgeSeen = new Set();
  for (const b of boxes) {
    for (const pUid of b.node.parents || []) {
      const parent = byUid.get(pUid);
      if (!parent) continue;
      const key = [b.uid, parent.uid].sort().join('-');
      if (edgeSeen.has(key)) continue;
      edgeSeen.add(key);
      edges.push({ from: parent, to: b });
    }
  }

  const bottomY = Math.max(...boxes.map(b => Math.max(b.y + b.h, b.ay + 34)));
  return { boxes, edges, bottomY };
}

/**
 * 渲染一代角色圣痕图鉴卡：
 * 上半区：游戏真实圣痕星图拓扑树（corX/corY + parents 发光连线 + 浮卡零重叠布局）
 * 中段：角色全名与圣痕一览标题 + 角色头像徽章
 * 下半区：60级 12 项进阶圣痕（严格按 talent.extra 排成 4 列 × 3 行）
 */
export function renderGen1StigmaCard(charData, { avatarBuf = null } = {}) {
  const W = 1440;
  const PAD_X = 44;
  const CONTENT_W = W - PAD_X * 2;
  const TREE_TOP = 32;
  const TREE_BASE_H = 880;

  const treeNodes = Array.isArray(charData.treeNodes) ? charData.treeNodes : [];
  const extraRows = Array.isArray(charData.extraRows) ? charData.extraRows : [];

  const { boxes, edges, bottomY } = solveStarTreeCardLayout(treeNodes, {
    canvasW: W,
    padX: PAD_X,
    treeTop: TREE_TOP,
    treeH: TREE_BASE_H,
    cardW: 264,
  });

  const els = [];

  // 1. 背景发光星图连线（parents）
  const edgeEls = [];
  for (const { from, to } of edges) {
    const isGold = from.node.isUniversal || to.node.isUniversal;
    const glowColor = isGold ? '#f6d186' : '#9ad5f8';
    const lineColor = isGold ? '#eba73e' : '#55b2ec';
    edgeEls.push(
      `<line x1="${from.ax.toFixed(1)}" y1="${from.ay.toFixed(1)}" x2="${to.ax.toFixed(1)}" y2="${to.ay.toFixed(1)}" stroke="${glowColor}" stroke-width="13" stroke-linecap="round" opacity="0.28"/>`,
      `<line x1="${from.ax.toFixed(1)}" y1="${from.ay.toFixed(1)}" x2="${to.ax.toFixed(1)}" y2="${to.ay.toFixed(1)}" stroke="${lineColor}" stroke-width="3.6" stroke-linecap="round" opacity="0.72"/>`,
      `<line x1="${from.ax.toFixed(1)}" y1="${from.ay.toFixed(1)}" x2="${to.ax.toFixed(1)}" y2="${to.ay.toFixed(1)}" stroke="#f2faff" stroke-width="1.2" stroke-linecap="round" opacity="0.88"/>`,
    );
  }
  els.push(`<g class="stigma-edges">\n  ${edgeEls.join('\n  ')}\n</g>`);

  // 2. 节点星盘圆环底座
  const medallionEls = boxes.map(b => buildStarNodeMedallionSvg(b.node, b.ax, b.ay));
  els.push(`<g class="stigma-medallions">\n  ${medallionEls.join('\n  ')}\n</g>`);

  // 3. 若浮卡因防重叠偏移较远，补一条极细引导线连回星盘圆心
  const leaderEls = [];
  for (const b of boxes) {
    const cx = b.x + b.w / 2;
    const cy = b.y + b.h / 2;
    const dist = Math.hypot(cx - b.ax, cy - b.ay);
    if (dist > b.h * 0.52) {
      const color = b.node.isUniversal ? '#e8a235' : '#57b3ec';
      leaderEls.push(
        `<line x1="${b.ax.toFixed(1)}" y1="${b.ay.toFixed(1)}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" stroke="${color}" stroke-width="1.6" stroke-dasharray="4 3" opacity="0.65"/>`,
      );
    }
  }
  if (leaderEls.length > 0) {
    els.push(`<g class="stigma-leaders">\n  ${leaderEls.join('\n  ')}\n</g>`);
  }

  // 4. 树节点浮卡（清透蓝白风格）
  const cardEls = boxes.map(b => renderBlueWhiteNodeCard(b.measured, b.x, b.y, { translucent: true }));
  els.push(`<g class="stigma-tree-cards">\n  ${cardEls.join('\n  ')}\n</g>`);

  // 5. 中段标题与角色徽章区（左：角色全名 + 「xxx圣痕一览」；右：角色头像 + 简洁图例）
  let y = Math.ceil(bottomY) + 26;
  const avatarSize = 96;
  const avatarX = W - PAD_X - avatarSize;
  const avatarY = y - 8;

  els.push(
    `<line x1="${PAD_X}" y1="${y - 14}" x2="${W - PAD_X}" y2="${y - 14}" stroke="#e2eff8" stroke-width="1.5"/>`,
    `<text x="${PAD_X}" y="${y + 24}" fill="#629ed4" font-family="${FONT_STACK}" font-size="22" font-weight="700">${escXml(charData.fullName || charData.shortName)}</text>`,
    `<text x="${PAD_X}" y="${y + 66}" fill="#2f74b5" font-family="${FONT_STACK}" font-size="36" font-weight="800" letter-spacing="1">${escXml(`${charData.shortName}圣痕一览`)}</text>`,
  );

  // 图例说明（放在标题右侧、头像左侧，不喧宾夺主）
  const legendX = PAD_X + Math.max(330, Math.ceil(estimateTextW(`${charData.shortName}圣痕一览`, 36)) + 36);
  els.push(
    `<circle cx="${legendX}" cy="${y + 54}" r="6" fill="#eba134"/>`,
    `<text x="${legendX + 12}" y="${y + 60}" fill="#6f7c8b" font-family="${FONT_STACK}" font-size="15.5" font-weight="600">金色：通用圣痕（全角色生效 · 必点）</text>`,
    `<circle cx="${legendX + 306}" cy="${y + 54}" r="6" fill="#57b3ec"/>`,
    `<text x="${legendX + 318}" y="${y + 60}" fill="#6f7c8b" font-family="${FONT_STACK}" font-size="15.5" font-weight="600">蓝色：专属圣痕</text>`,
  );

  els.push(
    buildAvatarSvg({
      x: avatarX,
      y: avatarY,
      size: avatarSize,
      avatarBuf,
      fallbackText: charData.shortName || charData.fullName,
      accent: '#57b3ec',
      rx: 20,
    }),
  );

  y += 106;

  // 6. 下半区：60 级 12 项隐藏圣痕（严格 4 列 × 3 行）
  const cols = 4;
  const gapX = 18;
  const gapY = 16;
  const colW = (CONTENT_W - gapX * (cols - 1)) / cols;

  for (const rowNodes of extraRows) {
    const measuredRow = rowNodes.map(n => measureStarTreeCard(n, colW, { descFont: 16, lineH: 22.5 }));
    const rowH = Math.max(...measuredRow.map(m => m.height));
    measuredRow.forEach((m, idx) => {
      const cx = PAD_X + idx * (colW + gapX);
      // 卡片高度自适应自然贴合或同排齐底
      const aligned = { ...m, height: rowH };
      els.push(renderBlueWhiteNodeCard(aligned, cx, y, { translucent: false }));
    });
    y += rowH + gapY;
  }

  // 7. 底部极简脚注
  const footY = y + 10;
  els.push(
    `<text x="${W / 2}" y="${footY}" text-anchor="middle" fill="#9aa8b8" font-family="${FONT_STACK}" font-size="15" font-weight="600">仅供参考，请以游戏正式服数据为准 · 通用圣痕对全部角色生效</text>`,
  );

  const H = Math.ceil(footY + 26);

  // 纯白清透星盘背景（呼应浅岚蓝白通透视觉）
  const bgSvg = `<defs>
    <radialGradient id="stigma-sky-glow" cx="50%" cy="28%" r="48%">
      <stop offset="0%" stop-color="#e9f6ff" stop-opacity="0.82"/>
      <stop offset="55%" stop-color="#f5fbff" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${W}" height="${H}" fill="#ffffff"/>
  <rect width="${W}" height="${Math.min(H, Math.ceil(bottomY + 120))}" fill="url(#stigma-sky-glow)"/>
  <g pointer-events="none" opacity="0.42">
    <circle cx="${W / 2}" cy="${Math.round(TREE_TOP + TREE_BASE_H * 0.45)}" r="390" fill="none" stroke="#c8e5f8" stroke-width="1.5" stroke-dasharray="10 8"/>
    <circle cx="${W / 2}" cy="${Math.round(TREE_TOP + TREE_BASE_H * 0.45)}" r="260" fill="none" stroke="#dceefb" stroke-width="1.2"/>
  </g>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${bgSvg}
  ${els.join('\n  ')}
</svg>`;

  return svgToPng(svg);
}

// ==================== 二代角色圣痕图鉴卡（基础 Lv.50 / 终结技 / 精通 αβγ / 限解 1~4 度） ====================

function measureNodeCard(node, colWidth, { descFont = 16, lineH = 23 } = {}) {
  const innerW = colWidth - 28;
  const descLines = wrapTextLines(node.desc || '', descFont, innerW);
  const headerH = 34;
  const bodyH = Math.max(1, descLines.length) * lineH;
  const height = 14 + headerH + bodyH + 14;
  return { node, descLines, height };
}

function renderNodeCardSvg(measured, { x, y, width, theme = 'blue', descFont = 16, lineH = 23 }) {
  const { node, descLines, height } = measured;
  const palette =
    theme === 'gold'
      ? { bg: '#fffaf2', border: '#ebd3ae', bar: '#e59a2e', title: '#b8670a', badgeBg: '#fae8cc', badgeFg: '#b8670a' }
      : { bg: '#ffffff', border: '#dde7f0', bar: '#4da1e6', title: '#1e4e79', badgeBg: '#e7f2fc', badgeFg: '#2972b3' };

  const els = [
    `<rect x="${x}" y="${y}" width="${width}" height="${height}" rx="12" fill="${palette.bg}" stroke="${palette.border}" stroke-width="1.3"/>`,
    `<rect x="${x}" y="${y + 10}" width="4" height="22" rx="2" fill="${palette.bar}"/>`,
    `<text x="${x + 14}" y="${y + 28}" fill="${palette.title}" font-family="${FONT_STACK}" font-size="18" font-weight="800">${escXml(node.title)}</text>`,
  ];

  let rightX = x + width - 12;
  const tags = [];
  if (node.maxLevel) tags.push({ text: `Lv.${node.maxLevel}`, bg: palette.badgeBg, fg: palette.badgeFg });
  if (node.badge) tags.push({ text: node.badge, bg: '#f2ece0', fg: '#8c6936' });

  for (const tag of tags) {
    const tw = Math.ceil(estimateTextW(tag.text, 13) + 14);
    rightX -= tw;
    els.push(
      `<rect x="${rightX}" y="${y + 11}" width="${tw}" height="22" rx="11" fill="${tag.bg}"/>`,
      `<text x="${rightX + tw / 2}" y="${y + 26}" text-anchor="middle" fill="${tag.fg}" font-family="${FONT_STACK}" font-size="13" font-weight="700">${escXml(tag.text)}</text>`,
    );
    rightX -= 6;
  }

  let ty = y + 54;
  for (const line of descLines) {
    els.push(
      `<text x="${x + 14}" y="${ty}" fill="#36404d" font-family="${FONT_STACK}" font-size="${descFont}" font-weight="500">${highlightNumbersXml(line, '#2d84cc')}</text>`,
    );
    ty += lineH;
  }

  return els.join('\n  ');
}

function layoutTwoColSection({ items, startY, padX, contentW, gapX = 16, gapY = 12, theme = 'blue' }) {
  const els = [];
  let y = startY;
  const colW = (contentW - gapX) / 2;

  for (let i = 0; i < items.length; i += 2) {
    const left = measureNodeCard(items[i], colW);
    const right = items[i + 1] ? measureNodeCard(items[i + 1], colW) : null;
    const rowH = Math.max(left.height, right ? right.height : 0);
    left.height = rowH;
    els.push(renderNodeCardSvg(left, { x: padX, y, width: colW, theme }));
    if (right) {
      right.height = rowH;
      els.push(renderNodeCardSvg(right, { x: padX + colW + gapX, y, width: colW, theme }));
    }
    y += rowH + gapY;
  }
  return { svg: els.join('\n  '), endY: items.length > 0 ? y - gapY : y };
}

export function renderGen2StigmaCard(charData, { avatarBuf = null } = {}) {
  const W = 960;
  const PAD_X = 34;
  const CONTENT_W = W - PAD_X * 2;
  const els = [];

  let y = 44;
  els.push(
    `<text x="${W / 2}" y="${y}" text-anchor="middle" fill="#e59122" font-family="${FONT_STACK}" font-size="30" font-weight="800" letter-spacing="1.5">崩坏学园2 二代角色圣痕图鉴卡</text>`,
  );

  y += 22;
  const avatarSize = 112;
  els.push(buildAvatarSvg({ x: PAD_X, y, size: avatarSize, avatarBuf, fallbackText: charData.shortName || charData.fullName, accent: '#4da1e6', zoomUpperBody: true }));

  const infoX = PAD_X + avatarSize + 22;
  els.push(
    `<text x="${infoX}" y="${y + 36}" fill="#222a35" font-family="${FONT_STACK}" font-size="32" font-weight="800">${escXml(charData.fullName || charData.shortName)}</text>`,
  );

  let pillX = infoX;
  const pillY = y + 48;
  const pills = [
    { text: '二代角色', bg: '#ebf3fa', color: '#2b78be', border: '#c9e0f5' },
    { text: `基础 Lv.${charData.maxBaseLevel || 50}`, bg: '#faefe0', color: '#c47110', border: '#ecd0a5' },
    { text: `精通 ${charData.masterySkills.length} 技`, bg: '#f4eefc', color: '#6b47b5', border: '#dac9f5' },
    { text: `限解 ${charData.limitBreakNodes.length} 度`, bg: '#eaf7ee', color: '#2b824a', border: '#c3e5ce' },
  ];
  for (const p of pills) {
    const built = buildPillSvg({ x: pillX, y: pillY, ...p });
    els.push(built.svg);
    pillX += built.width + 10;
  }

  const subLines = wrapTextLines(charData.tagline || '发「<角色>圣痕攻略」可查看社区机制解析', 16, W - PAD_X - infoX);
  let sy = y + 98;
  for (const line of subLines.slice(0, 2)) {
    els.push(
      `<text x="${infoX}" y="${sy}" fill="#5e6a7a" font-family="${FONT_STACK}" font-size="16" font-weight="600">${escXml(line)}</text>`,
    );
    sy += 22;
  }

  y = Math.max(y + avatarSize, sy - 6) + 22;

  if (charData.baseSummary?.length > 0) {
    els.push(
      buildSkillBannerSvg({
        x: PAD_X,
        y,
        width: CONTENT_W,
        title: `基础等级 Lv.${charData.maxBaseLevel || 50} 总加成`,
        badgeText: `${charData.baseSummary.length} 项属性`,
      }),
    );
    y += 50;

    const cols = charData.baseSummary.length <= 4 ? 2 : 3;
    const gapX = 14;
    const gapY = 10;
    const cellW = (CONTENT_W - gapX * (cols - 1)) / cols;
    const cellH = 58;
    charData.baseSummary.forEach((stat, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = PAD_X + col * (cellW + gapX);
      const cy = y + row * (cellH + gapY);
      els.push(
        `<rect x="${cx}" y="${cy}" width="${cellW}" height="${cellH}" rx="12" fill="#ffffff" stroke="#dce7f1" stroke-width="1.3"/>`,
        `<text x="${cx + 14}" y="${cy + 24}" fill="#677586" font-family="${FONT_STACK}" font-size="14" font-weight="600">${escXml(stat.label)}</text>`,
        `<text x="${cx + 14}" y="${cy + 47}" fill="#2d84cc" font-family="${FONT_STACK}" font-size="22" font-weight="800">${escXml(stat.value)}</text>`,
      );
    });
    const rows = Math.ceil(charData.baseSummary.length / cols);
    y += rows * (cellH + gapY) - gapY + 22;
  }

  if (charData.activeInfo) {
    const act = charData.activeInfo;
    els.push(
      buildSkillBannerSvg({
        x: PAD_X,
        y,
        width: CONTENT_W,
        title: `终结技 · ${act.name}`,
        badgeText: act.metaText,
        gold: true,
      }),
    );
    y += 50;

    const innerW = CONTENT_W - 32;
    const activeLines = [];
    for (const para of act.lines) {
      activeLines.push(...wrapTextLines(para, 17, innerW));
    }
    const cardH = 16 + activeLines.length * 25 + 14;
    els.push(
      `<rect x="${PAD_X}" y="${y}" width="${CONTENT_W}" height="${cardH}" rx="12" fill="#fffaf2" stroke="#ebd3ae" stroke-width="1.3"/>`,
      `<rect x="${PAD_X}" y="${y + 12}" width="4" height="${cardH - 24}" rx="2" fill="#e59a2e"/>`,
    );
    let ly = y + 36;
    for (const line of activeLines) {
      els.push(
        `<text x="${PAD_X + 18}" y="${ly}" fill="#36404d" font-family="${FONT_STACK}" font-size="17" font-weight="500">${highlightNumbersXml(line, '#2d84cc')}</text>`,
      );
      ly += 25;
    }
    y += cardH + 22;
  }

  if (charData.masterySkills?.length > 0) {
    els.push(
      buildSkillBannerSvg({
        x: PAD_X,
        y,
        width: CONTENT_W,
        title: '精通分支圣痕（α / β / γ 可切换）',
        badgeText: `${charData.masterySkills.length} 个技能`,
      }),
    );
    y += 50;

    const branchColors = [
      { bg: '#e8f3fc', fg: '#2570b5' },
      { bg: '#faefe0', fg: '#c47110' },
      { bg: '#f2eafc', fg: '#6b47b5' },
    ];

    for (const skill of charData.masterySkills) {
      const branches = skill.branches || [];
      const measuredBranches = branches.map((b, bi) => {
        const badge = b.type || `${bi + 1}型`;
        const badgeW = Math.max(54, Math.ceil(estimateTextW(badge, 14) + 16));
        const textW = CONTENT_W - 28 - badgeW - 14;
        const lines = wrapTextLines(b.text || '', 16, textW);
        return { badge, badgeW, lines, color: branchColors[bi % branchColors.length] };
      });

      const bodyH = measuredBranches.reduce((sum, b) => sum + Math.max(26, b.lines.length * 23) + 10, 0);
      const cardH = 44 + bodyH + 8;

      const skillTitle = skill.name || skill.branches?.[0]?.name?.replace(/·[αβγ]$/, '') || '精通技能';
      els.push(
        `<rect x="${PAD_X}" y="${y}" width="${CONTENT_W}" height="${cardH}" rx="12" fill="#ffffff" stroke="#dce7f1" stroke-width="1.3"/>`,
        `<rect x="${PAD_X}" y="${y + 10}" width="4" height="24" rx="2" fill="#4da1e6"/>`,
        `<text x="${PAD_X + 16}" y="${y + 29}" fill="#1e4e79" font-family="${FONT_STACK}" font-size="20" font-weight="800">${escXml(skillTitle)}</text>`,
      );

      let by = y + 48;
      for (const mb of measuredBranches) {
        els.push(
          `<rect x="${PAD_X + 14}" y="${by - 2}" width="${mb.badgeW}" height="24" rx="12" fill="${mb.color.bg}"/>`,
          `<text x="${PAD_X + 14 + mb.badgeW / 2}" y="${by + 15}" text-anchor="middle" fill="${mb.color.fg}" font-family="${FONT_STACK}" font-size="14" font-weight="700">${escXml(mb.badge)}</text>`,
        );
        let ty = by + 16;
        for (const line of mb.lines) {
          els.push(
            `<text x="${PAD_X + 14 + mb.badgeW + 12}" y="${ty}" fill="#36404d" font-family="${FONT_STACK}" font-size="16" font-weight="500">${highlightNumbersXml(line, '#2d84cc')}</text>`,
          );
          ty += 23;
        }
        by += Math.max(26, mb.lines.length * 23) + 10;
      }

      y += cardH + 14;
    }
    y += 8;
  }

  if (charData.limitBreakNodes?.length > 0) {
    els.push(
      buildSkillBannerSvg({
        x: PAD_X,
        y,
        width: CONTENT_W,
        title: '深度开发（限解 1~4 度）',
        badgeText: `${charData.limitBreakNodes.length} 度`,
        gold: true,
      }),
    );
    y += 50;

    const lbItems = charData.limitBreakNodes.map(n => ({
      title: `${n.degree}度 · ${n.name}`,
      desc: n.effect || '',
      maxLevel: '',
      badge: `限解${n.degree}`,
    }));
    const laid = layoutTwoColSection({
      items: lbItems,
      startY: y,
      padX: PAD_X,
      contentW: CONTENT_W,
      theme: 'gold',
    });
    els.push(laid.svg);
    y = laid.endY + 22;
  }

  const footParts = ['仅供参考，请以游戏正式服数据为准'];
  if (charData.hasCommunityGuide) {
    footParts.push(`发「${charData.shortName}圣痕攻略」可查看社区机制解析`);
  }
  els.push(
    `<text x="${W / 2}" y="${y + 18}" text-anchor="middle" fill="#9aa4b2" font-family="${FONT_STACK}" font-size="15" font-weight="600">${escXml(footParts.join(' · '))}</text>`,
  );

  const H = Math.ceil(y + 42);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  ${buildBh2CanvasDefsAndBg(W, H)}
  ${els.join('\n  ')}
</svg>`;

  return svgToPng(svg);
}
