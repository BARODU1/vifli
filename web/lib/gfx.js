// 3차 벡터 모션그래픽 [사용자 2026-11-03] — 외부 애니메이션 파일(Lottie 등) 없이 전부 그림판(Canvas) 코드로 직접 그림
//  강조 그래픽 5종: 밑줄 그어지기 / 동그라미 그려지기 / 화살표 / 형광펜 칠해지기 / 반짝 선   ([강조어]가 있는 자막에만)
//  정보 그래픽: 가격표(+숫자 올라가기) / 지도 핀 + 위치 한 줄 / 체크리스트(자막 더 넣기 줄을 하나씩 체크) — 입력한 정보가 있을 때만
//  끝카드 3종 그림: 저장 유도(책갈피) / 위치 안내(핀) / 문의 안내(말풍선) — 끝 문구를 적었을 때만
//  색: [강조] 색(노랑·빨강·흰색)을 그대로 씀. 글꼴: 그래픽 속 글자는 Pretendard(OFL). 모두 한 번만 나타남(0.2~0.4초), 흔들기·반복 없음.
//  자리: 위 15%(y<290)·아래 20%(y>1540)를 피하고, 4:5로 잘린 화면(y 285~1635) 안.
import { CANVAS, SAFE, TEXT } from "../../config/standards.mjs";
import { textWidth } from "../../engine/ass.mjs";
import { FONTS } from "../../engine/fonts.mjs";

const W = CANVAS.width, H = CANVAS.height;
const ease = p => p <= 0 ? 0 : p >= 1 ? 1 : 1 - Math.pow(1 - p, 3);
const clamp01 = p => Math.max(0, Math.min(1, p));

export const EMPHASIS = { none: "없음", underline: "밑줄 그어지기", circle: "동그라미 그려지기", arrow: "화살표", marker: "형광펜 칠해지기", sparkle: "반짝 선" };
export const INFO_GFX = { price: "가격표", count: "숫자 올라가기", pin: "지도 핀 + 위치", checklist: "체크리스트" };
export const END_CARDS = { save: "저장 유도", location: "위치 안내", contact: "문의 안내" };
export const SAFE_GFX = { top: SAFE.topForbiddenTo, bottom: 1540 };

// ---- 그래픽 속 글자 글꼴 (OFL Pretendard 를 브라우저에 등록) ----
let fontsReady = null;
export function registerFonts(fontBytes) {
  fontsReady ??= (async () => {
    // 그래픽 속 글자용 2개 + 자막 글꼴 전부(강조어 자리를 실제 글꼴로 재려고)
    for (const [fam, file] of [["VifliBlack", "Pretendard-Black.otf"], ["VifliBold", "Pretendard-ExtraBold.otf"], ...Object.entries(FONTS).map(([k, v]) => ["Vifli-" + k, v.file])]) {
      if (!fontBytes[file]) continue;
      const ff = new FontFace(fam, fontBytes[file].slice().buffer); await ff.load(); (self.fonts || document.fonts).add(ff);
    }
  })().catch(() => {});
  return fontsReady;
}

// ---- 자막 줄에서 [강조어] 자리 (자막 줄 가운데 정렬 기준) — 실제 글꼴로 잼 (글꼴이 없으면 어림셈) ----
let mctx = null;
export function emphasisSpan(box) {
  const m = /\[([^\]]+)\]/.exec(box.text); if (!m) return null;
  const before = box.text.slice(0, m.index).replace(/[\[\]]/g, ""), word = m[1], after = box.text.slice(m.index + m[0].length).replace(/[\[\]]/g, "");
  const big = box.emph ? TEXT.emphasisScale : 1;
  mctx ??= new OffscreenCanvas(8, 8).getContext("2d");
  const fam = "Vifli-" + (box.font || "gothic"), avail = (self.fonts || document.fonts).check(`10px "${fam}"`);
  const wOf = (s, size) => { if (!avail) return textWidth(s, size); mctx.font = `${size}px "${fam}"`; return mctx.measureText(s).width; };
  const wb = wOf(before, box.size), ww = wOf(word, box.size * big), wa = wOf(after, box.size), left = W / 2 - (wb + ww + wa) / 2;
  return { x0: left + wb, x1: left + wb + ww, y: box.y, h: box.size * big };
}

/**
 * 영상에 넣을 그래픽 계획: 강조(자막 줄마다), 정보(가격·위치·체크리스트), 끝카드 그림
 * 같은 강조 그래픽이 3번 넘게 연속으로 나오지 않게 4번째마다 다른 것으로 바꿈
 * @returns { items:[{type, start, end, ...}], hideFields:Set(가격·위치·extra 자막 대신 그래픽) }
 */
export function planGfx(plan, info, o = {}) {
  const items = [], hide = new Set(), texts = plan.texts;
  const capOf = f => texts.filter(t => t.kind === "caption" && t.field === f);
  // 정보 그래픽 (입력한 정보가 있을 때만)
  if (o.info?.price && info.price) { const t = capOf("price")[0]; if (t) { items.push({ type: "price", start: t.start, end: t.end, text: info.price, count: !!o.info.count }); hide.add(t); } }
  if (o.info?.pin && info.loc) { const t = capOf("loc")[0]; if (t) { items.push({ type: "pin", start: t.start, end: t.end, text: info.loc }); hide.add(t); } }
  if (o.info?.checklist && (info.lines || []).length) {
    const ex = capOf("extra");
    if (ex.length) { items.push({ type: "checklist", start: ex[0].start, end: ex[ex.length - 1].end, lines: info.lines.slice(0, 6), each: ex.map(t => t.start) }); ex.forEach(t => hide.add(t)); }
  }
  return { items, hide };
}
/** 자막 상자(ass.boxes) → 강조 그래픽 (연속 3번 넘게 같은 것 안 씀) */
export function planEmphasis(boxes, kind) {
  if (!EMPHASIS[kind] || kind === "none") return [];
  const ALT = { underline: "marker", circle: "underline", arrow: "circle", marker: "underline", sparkle: "underline" };
  const out = []; let n = 0;
  // 한 강조어가 두 줄로 나뉘면(윗줄이 '…[첫]'으로 끝나고 아랫줄이 '[가족사진]…'으로 시작) 마지막 줄에만 그림 [사용자 2026-11-12 마지막 줄만 밑줄]
  // 윗줄 밑줄은 줄 사이가 좁아 아랫줄 글자에 가려짐 → 윗줄은 강조색 글자만으로 강조
  const splitTop = b => /\]\s*$/.test(b.text) && boxes.some(o => o !== b && o.kind === b.kind && o.start === b.start && o.y > b.y && o.y - b.y < b.size * 2.2 && /^\s*\[/.test(o.text));
  for (const b of boxes) {
    if (!["hook", "caption"].includes(b.kind)) continue;
    if (splitTop(b)) continue;
    const sp = emphasisSpan(b); if (!sp) continue;
    n++; const type = n % 4 === 0 ? ALT[kind] : kind;
    // 잴 줄 범위: 같은 자막의 바로 위·아래 줄과의 가운데까지만 (이웃 줄의 강조색 글자가 섞이지 않게) [2026-11-13]
    const sib = boxes.filter(o => o !== b && o.kind === b.kind && o.start === b.start);
    const up = Math.max(-Infinity, ...sib.filter(o => o.y < b.y).map(o => o.y)), dn = Math.min(Infinity, ...sib.filter(o => o.y > b.y).map(o => o.y));
    out.push({ type, start: b.start + 0.25, end: b.end, ...sp, boxStart: b.start, accent: b.accent, fill: b.fill, bandTop: isFinite(up) ? (up + b.y) / 2 : null, bandBottom: isFinite(dn) ? (dn + b.y) / 2 : null }); // 글자가 나온 뒤 0.25초에 그려지기 시작
  }
  return out;
}

/**
 * 강조 그래픽 자리를 실제로 그린 자막(libass)에서 다시 잼 [사용자 2026-11-12 두 줄 밑줄]
 * 글꼴 폭 어림(emphasisSpan)은 libass 와 글자 크기 기준이 달라 손글씨 등에서 어긋남 → 등장이 끝난 장면에서
 * 그 줄 높이 안의 강조색 글자 픽셀 왼쪽·오른쪽 끝으로 x0·x1 을 바꿈. 강조색이 기본색과 같으면(흰 강조) 어림값 그대로.
 * @returns 다시 잰 그래픽 수
 */
export function refineEmphasis(items, subs, fps) {
  const hex = c => [1, 3, 5].map(i => parseInt(String(c).slice(i, i + 2), 16));
  let n = 0, cv = null, g = null;
  for (const it of items) {
    if (!EMPHASIS[it.type] || !it.accent || String(it.accent).toLowerCase() === String(it.fill).toLowerCase()) continue;
    const f = Math.min(Math.round(Math.min(it.end - 0.1, it.boxStart + 0.8) * fps), subs.keyOf.length - 1);
    const bmp = subs.bitmaps.get(subs.keyOf[f]); if (!bmp) continue;
    const top = Math.max(it.y - it.h * 0.6, it.bandTop ?? -Infinity), bot = Math.min(it.y + it.h * 0.6, it.bandBottom ?? Infinity);
    const y0 = Math.max(0, Math.round(top)), hh = Math.min(H - y0, Math.round(bot - top));
    if (hh < 8) continue;
    cv ??= new OffscreenCanvas(W, 400); g ??= cv.getContext("2d", { willReadFrequently: true });
    if (cv.height < hh) { cv.height = hh; g = cv.getContext("2d", { willReadFrequently: true }); }
    g.clearRect(0, 0, W, cv.height); g.drawImage(bmp, 0, y0, W, hh, 0, 0, W, hh);
    const d = g.getImageData(0, 0, W, hh).data, [ar, ag, ab] = hex(it.accent);
    let x0 = W, x1 = -1;
    for (let y = 0; y < hh; y += 2) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (d[i + 3] > 180 && Math.abs(d[i] - ar) + Math.abs(d[i + 1] - ag) + Math.abs(d[i + 2] - ab) < 90) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
    }
    if (x1 - x0 > 8) { it.x0 = x0; it.x1 = x1; it.measured = true; n++; }
  }
  return n;
}
/** 끝카드 그림 자리 (끝 문구가 있을 때만) */
export function planEndIcon(plan, boxes, kind) {
  const end = plan.texts.find(t => t.kind === "end"); if (!end?.card?.length || !END_CARDS[kind]) return [];
  const first = boxes.filter(b => b.kind === "end").sort((a, b) => a.top - b.top)[0]; if (!first) return [];
  const y = Math.max(SAFE_GFX.top + 70, first.top - 90);
  return [{ type: "end-" + kind, start: end.start + 0.1, end: end.end, x: W / 2, y }];
}
// 밑줄 높이: 글자 아래(줄 높이의 0.62)지만 아래 금지선(SAFE_GFX.bottom)은 넘지 않게 — 테두리 두께(9)와 기울기(2)만큼 띄움 [사용자 2026-11-13 감성 밑줄 1547]
const underY = it => Math.min(it.y + (it.h || 70) * 0.62, SAFE_GFX.bottom - 13);
/** 그래픽이 차지하는 위·아래 (검사용) */
export function gfxBounds(items) {
  // 강조 그래픽은 drawGfx 가 실제로 그리는 자리(+ 검정 테두리 두께 반)로 셈
  const span = g => { const h = g.h || 70, o = 9;
    switch (g.type) {
      case "underline": { const y = underY(g); return [y - o, y + 2 + o]; }
      case "marker": return [g.y - h * 0.02, g.y + h * 0.48];
      case "circle": return [g.y - h * 0.75 - o, g.y + h * 0.75 + o];
      case "arrow": return [g.y + h * 0.62 - o - 40, g.y + h * 0.62 + 170 + o];
      case "sparkle": return [g.y - h * 0.55 - 60 - o, g.y - h * 0.55 + 40 + o];
      default: return [g.y - h, g.y + h]; } };
  const ys = items.map(g => ["price", "pin", "checklist"].includes(g.type) ? [g.y0 ?? 0, g.y1 ?? 0] : g.y != null ? span(g) : null).filter(Boolean);
  return ys.length ? { top: Math.round(Math.min(...ys.map(a => a[0]))), bottom: Math.round(Math.max(...ys.map(a => a[1]))) } : null;
}

// ---- 그리기 (t = 영상 시각, 초) ----
const strokeOut = (g, path, color, w) => { g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "rgba(0,0,0,.75)"; g.lineWidth = w + 8; g.stroke(path); g.strokeStyle = color; g.lineWidth = w; g.stroke(path); };
function partialPath(pts) { const p = new Path2D(); pts.forEach(([x, y], i) => i ? p.lineTo(x, y) : p.moveTo(x, y)); return p; }

export function drawGfx(g, it, t, color = TEXT.color.accent) {
  if (t < it.start || t >= it.end) return;
  const k = t - it.start, a = clamp01(k / 0.3), e = ease(a);
  g.save();
  switch (it.type) {
    case "underline": { // 왼쪽에서 오른쪽으로 0.3초에 그어짐
      const y = underY(it), x1 = it.x0 + (it.x1 - it.x0) * e;
      strokeOut(g, partialPath([[it.x0, y], [x1, y + 2]]), color, 9); break; }
    case "marker": { // 형광펜: 글자 뒤로 반투명 띠가 칠해짐 (자막보다 먼저 그려서 글자 아래로)
      g.globalAlpha = 0.6; g.fillStyle = /^#FFE34D$/i.test(color) ? "#FF4F9A" : "#FFE34D"; g.fillRect(it.x0 - 12, it.y - it.h * 0.02, (it.x1 - it.x0 + 24) * e, it.h * 0.5); break; }
    case "circle": { // 손그림 동그라미가 0.4초에 그려짐
      const cx = (it.x0 + it.x1) / 2, cy = it.y, rx = (it.x1 - it.x0) / 2 + 28, ry = it.h * 0.75, end = Math.PI * 2.1 * ease(clamp01(k / 0.4));
      const pts = []; for (let s = -0.3; s <= end - 0.3; s += 0.05) pts.push([cx + Math.cos(s) * rx * (1 + 0.04 * Math.sin(s * 3)), cy + Math.sin(s) * ry]);
      if (pts.length > 1) strokeOut(g, partialPath(pts), color, 9); break; }
    case "arrow": { // 왼쪽 아래에서 강조어를 가리키는 화살표가 그려짐
      const tx = it.x0 + (it.x1 - it.x0) * 0.2, ty = it.y + it.h * 0.62, sx = tx - 150, sy = ty + 170, m = e;
      const ex = sx + (tx - sx) * m, ey = sy + (ty - sy) * m;
      strokeOut(g, partialPath([[sx, sy], [ex, ey]]), color, 10);
      if (m > 0.6) { const ang = Math.atan2(ty - sy, tx - sx), L = 50; strokeOut(g, partialPath([[ex - L * Math.cos(ang - 0.5), ey - L * Math.sin(ang - 0.5)], [ex, ey], [ex - L * Math.cos(ang + 0.5), ey - L * Math.sin(ang + 0.5)]]), color, 10); }
      break; }
    case "sparkle": { // 강조어 오른쪽 위로 짧은 선 3개가 뻗었다가 0.6초 뒤 사라짐 (한 번만)
      const fade = k > 0.6 ? clamp01(1 - (k - 0.6) / 0.3) : 1; if (fade <= 0) break; g.globalAlpha = fade;
      const cx = it.x1 + 6, cy = it.y - it.h * 0.55;
      for (const [ang, len] of [[-0.9, 46], [-0.2, 40], [0.5, 34]]) { const r0 = 14, r1 = r0 + len * e; strokeOut(g, partialPath([[cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0], [cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1]]), color, 7); }
      break; }
    case "price": drawPrice(g, it, k, color); break;
    case "pin": drawPin(g, it, k, color); break;
    case "checklist": drawChecklist(g, it, t, color); break;
    case "end-save": case "end-location": case "end-contact": drawEndIcon(g, it, k, color); break;
  }
  g.restore();
}

// 가격표: 꼬리표 모양(구멍 있음) + 가격. 숫자 올라가기면 0 → 가격까지 0.5초
function drawPrice(g, it, k, color) {
  const show = ease(clamp01(k / 0.25)), cy = it.cy ?? Math.round(H * 0.58);
  let text = it.text;
  if (it.count) { const p = ease(clamp01(k / 0.5)); text = it.text.replace(/\d[\d,]*/g, s => { const n = +s.replace(/,/g, ""); return Math.round(n * p).toLocaleString("ko-KR"); }); }
  g.font = `110px VifliBlack, sans-serif`;
  const tw = Math.max(g.measureText(it.text).width, g.measureText(text).width), w = tw + 170, h = 170, x = W / 2 - w / 2, y = cy - h / 2;
  it.y0 = y; it.y1 = y + h;
  g.translate(W / 2, cy); g.scale(0.9 + 0.1 * show, 0.9 + 0.1 * show); g.translate(-W / 2, -cy); g.globalAlpha = show;
  const p = new Path2D(); p.moveTo(x + 70, y); p.lineTo(x + w - 18, y); p.quadraticCurveTo(x + w, y, x + w, y + 18); p.lineTo(x + w, y + h - 18); p.quadraticCurveTo(x + w, y + h, x + w - 18, y + h); p.lineTo(x + 70, y + h); p.lineTo(x, y + h / 2); p.closePath();
  g.fillStyle = "rgba(0,0,0,.35)"; g.translate(6, 8); g.fill(p); g.translate(-6, -8);
  g.fillStyle = color; g.fill(p); g.lineWidth = 6; g.strokeStyle = "#1d1d22"; g.stroke(p);
  g.beginPath(); g.arc(x + 52, y + h / 2, 13, 0, Math.PI * 2); g.fillStyle = "#1d1d22"; g.fill();
  g.fillStyle = "#1d1d22"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, x + 70 + (w - 70) / 2 - 10, y + h / 2 + 6);
}
// 지도 핀 + 위치 한 줄: 흰 둥근 카드 왼쪽에 핀 (핀이 위에서 톡 떨어짐)
function drawPin(g, it, k, color) {
  const show = ease(clamp01(k / 0.3)), cy = it.cy ?? Math.round(H * 0.62);
  g.font = `68px VifliBold, sans-serif`;
  let size = 68, tw = g.measureText(it.text).width;
  while (tw > W - 300 && size > 46) { size -= 2; g.font = `${size}px VifliBold, sans-serif`; tw = g.measureText(it.text).width; }
  const w = tw + 160, h = 130, x = W / 2 - w / 2, y = cy - h / 2;
  it.y0 = y - 60; it.y1 = y + h;
  g.globalAlpha = Math.min(1, show * 1.4);
  g.fillStyle = "rgba(255,255,255,.95)"; g.beginPath(); g.roundRect(x, y, w, h, 65); g.fill();
  const px = x + 70, py = y + h / 2 - 8 - 50 * (1 - show);
  const pin = new Path2D(); pin.moveTo(px, py + 42); pin.bezierCurveTo(px - 40, py, px - 34, py - 38, px, py - 40); pin.bezierCurveTo(px + 34, py - 38, px + 40, py, px, py + 42); pin.closePath();
  g.fillStyle = "#e0301e"; g.fill(pin); g.beginPath(); g.arc(px, py - 8, 13, 0, Math.PI * 2); g.fillStyle = "#fff"; g.fill();
  g.fillStyle = "#1d1d22"; g.textAlign = "left"; g.textBaseline = "middle"; g.fillText(it.text, x + 125, y + h / 2 + 4);
}
// 체크리스트: 자막 더 넣기 줄을 카드에 늘어놓고, 그 줄이 나올 때마다 하나씩 ✓ (체크 표시가 0.25초에 그어짐)
function drawChecklist(g, it, t, color) {
  const n = it.lines.length, lh = 92, h = n * lh + 60, cy = it.cy ?? Math.round(H * 0.52), y = cy - h / 2, x = 110, w = W - 220;
  it.y0 = y; it.y1 = y + h;
  const show = ease(clamp01((t - it.start) / 0.25));
  g.globalAlpha = show; g.fillStyle = "rgba(20,20,24,.72)"; g.beginPath(); g.roundRect(x, y, w, h, 28); g.fill();
  g.font = `60px VifliBold, sans-serif`; g.textBaseline = "middle"; g.textAlign = "left";
  it.lines.forEach((line, i) => {
    const ly = y + 30 + i * lh + lh / 2, on = t >= (it.each[i] ?? it.start), p = ease(clamp01((t - (it.each[i] ?? it.start)) / 0.25));
    g.lineWidth = 5; g.strokeStyle = "#fff"; g.strokeRect(x + 36, ly - 26, 52, 52);
    if (on) strokeOut(g, partialPath([[x + 44, ly], [x + 44 + 12 * Math.min(1, p * 2), ly + 12 * Math.min(1, p * 2)], ...(p > 0.5 ? [[x + 56 + 26 * (p - 0.5) * 2, ly + 12 - 32 * (p - 0.5) * 2]] : [])]), color, 8);
    let s = 60, txt = line.replace(/[\[\]]/g, ""); g.font = `${s}px VifliBold, sans-serif`;
    while (g.measureText(txt).width > w - 150 && s > 40) { s -= 2; g.font = `${s}px VifliBold, sans-serif`; }
    g.fillStyle = on ? "#fff" : "rgba(255,255,255,.55)"; g.fillText(txt, x + 116, ly + 3);
  });
}
// 끝카드 그림: 책갈피(저장) / 핀(위치) / 말풍선(문의) — 0.3초에 커지며 나타남
function drawEndIcon(g, it, k, color) {
  const s = ease(clamp01(k / 0.3)), x = it.x, y = it.y; it.h = 70;
  g.translate(x, y); g.scale(0.7 + 0.3 * s, 0.7 + 0.3 * s); g.globalAlpha = s;
  const p = new Path2D();
  if (it.type === "end-save") { p.moveTo(-36, -50); p.lineTo(36, -50); p.lineTo(36, 50); p.lineTo(0, 22); p.lineTo(-36, 50); p.closePath(); }
  else if (it.type === "end-location") { p.moveTo(0, 54); p.bezierCurveTo(-50, 4, -44, -50, 0, -52); p.bezierCurveTo(44, -50, 50, 4, 0, 54); p.closePath(); }
  else { p.moveTo(-58, -40); p.quadraticCurveTo(-58, -54, -44, -54); p.lineTo(44, -54); p.quadraticCurveTo(58, -54, 58, -40); p.lineTo(58, 18); p.quadraticCurveTo(58, 32, 44, 32); p.lineTo(-6, 32); p.lineTo(-30, 54); p.lineTo(-26, 32); p.lineTo(-44, 32); p.quadraticCurveTo(-58, 32, -58, 18); p.closePath(); }
  g.lineJoin = "round"; g.lineWidth = 10; g.strokeStyle = "rgba(0,0,0,.75)"; g.stroke(p); g.fillStyle = color; g.fill(p);
  if (it.type === "end-location") { g.beginPath(); g.arc(0, -10, 16, 0, Math.PI * 2); g.fillStyle = "#1d1d22"; g.fill(); }
  if (it.type === "end-contact") { g.fillStyle = "#1d1d22"; for (const dx of [-24, 0, 24]) { g.beginPath(); g.arc(dx, -11, 7, 0, Math.PI * 2); g.fill(); } }
}
