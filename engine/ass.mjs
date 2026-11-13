// 글자 장면 → ASS 자막 파일. 위치는 화면 픽셀(1080x1920)로 직접 정하고,
// 아래 1/5 금지선(SAFE.textBottomMax)을 넘으면 위로 올린다. 넓으면 글자를 줄인다.
// 템플릿 look 이 글꼴·색·테두리·상자·크기·위치를 정함. 글꼴에 없는 글자만 기본 글꼴로 바꿔 그림.
import { CANVAS, SAFE, TEXT } from "../config/standards.mjs";
import { FONTS, FALLBACK, fontName, missingChars } from "./fonts.mjs";

const W = CANVAS.width, H = CANVAS.height;
const LINE = 1.22;           // 줄 간격 = 글자 크기 × 1.22
// 글꼴마다 같은 크기라도 실제 글자가 작게 보이는 정도 보정 (손글씨는 작게 나옴)
// [사용자 2026-11-13] 손글씨가 작고 가늘어 안 읽힘 → 1.3 에서 1.5 (손글씨 글자 높이가 같은 크기 고딕의 약 2/3, 폭은 약 절반)
// 이 배율은 크기 범위(첫 화면 120~160·자막 70~90) 를 맞춘 '뒤'에 곱하고, 넓이 한도도 같은 배율로 늘림 (폭 어림은 고딕 기준이라)
const SCALE = { hand: 1.5, kitsch: 0.95, title: 1.0, retro: 1.05, round: 1.0, serif: 1.0, gothic: 1, heavy: 1 };

/** RGB "#RRGGBB" → ASS "&HBBGGRR&" (alpha 0~255 주면 &HAABBGGRR) */
export const ass = (hex, a) => { const h = hex.replace("#", ""); const bgr = `${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase(); return a == null ? `&H${bgr}&` : `&H${a.toString(16).padStart(2, "0").toUpperCase()}${bgr}&`; };
export const ts = s => { const cs = Math.max(0, Math.round(s * 100)); const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, sec = Math.floor(cs / 100) % 60; return `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`; };

/** 글자 폭 어림 (크기 1일 때) — 한글 0.98, 영문 대문자·숫자 0.66, 소문자 0.56, 띄어쓰기 0.28, 기호 0.38. [강조] 글자는 TEXT.emphasisScale 배 */
export function textWidth(s, size) {
  let w = 0, k = 1;
  for (const ch of s) {
    if (ch === "[") { k = TEXT.emphasisScale; continue; }
    if (ch === "]") { k = 1; continue; }
    if (/[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(ch)) w += 0.98 * k;
    else if (/[A-Z0-9]/.test(ch)) w += 0.66 * k;
    else if (/[a-z]/.test(ch)) w += 0.56 * k;
    else if (ch === " ") w += 0.28 * k;
    else w += 0.38 * k;
  }
  return w * size;
}

const clamp = (v, r) => Math.max(r.min, Math.min(r.max, v));
const MAXW = W - SAFE.sideMargin * 2;

/**
 * 첫 화면 제목('한마디'): 한 줄 10자 넘거나 120px로도 안 들어가면 띄어쓰기에서 두 줄로 나누고(최대 2줄),
 * 크기는 140px에서 시작해 120~160 안, 넓으면 들어갈 만큼 줄임 (TEXT.firstTitle)
 */
export function firstTitleLines(text) {
  const F = TEXT.firstTitle, plain = text.replace(/[\[\]]/g, "");
  let lines = [text];
  if ([...plain].length > F.wrapChars || textWidth(text, F.min) > MAXW) {
    const sp = [...text.matchAll(/ /g)].map(m => m.index);
    const mid = text.length / 2;
    if (sp.length) {
      const at = sp.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
      lines = [text.slice(0, at), text.slice(at + 1)];
      // [강조]가 두 줄에 걸치면 줄마다 닫고 다시 열어 둘 다 강조되게
      const open = (lines[0].match(/\[/g) || []).length > (lines[0].match(/\]/g) || []).length;
      if (open) lines = [lines[0] + "]", "[" + lines[1]];
    }
    else if (!/[\[\]]/.test(text)) { const h = Math.ceil(text.length / 2); lines = [text.slice(0, h), text.slice(h)]; }
  }
  const size = Math.min(clamp(F.size, F), ...lines.map(l => Math.floor(F.size * MAXW / Math.max(1, textWidth(l, F.size)))));
  return lines.map(l => ({ text: l, size }));
}

function fitSize(text, size, maxW) {
  const max = maxW ?? W - SAFE.sideMargin * 2;
  const w = textWidth(text, size);
  return w > max ? Math.floor(size * max / w) : size;
}

/**
 * 여러 줄을 가운데 y 기준으로 배치. 아랫변이 금지선을 넘으면 통째로 위로 올림.
 * @returns [{text,size,y,top,bottom}]
 */
export function layoutLines(lines, centerY, pad = 0.6, topMin = SAFE.topUiTo) {
  const items = lines.map(l => typeof l === "string" ? { text: l, size: 60 } : { ...l });
  for (const it of items) it.size = fitSize(it.text, it.size, it.maxW);
  let y = centerY - items.reduce((a, it, i) => a + it.size * LINE + (it.gapBefore && i ? it.gapBefore : 0), 0) / 2;
  const out = items.map((it, i) => {
    if (it.gapBefore && i) y += it.gapBefore;
    const c = y + it.size * LINE / 2; y += it.size * LINE;
    const half = it.size * pad; // 글자 상자 반높이 + 테두리·상자 여유
    return { ...it, y: Math.round(c), top: Math.round(c - half), bottom: Math.round(c + half) };
  });
  const over = Math.max(...out.map(o => o.bottom)) - SAFE.textBottomMax;
  if (over > 0) for (const o of out) { o.y -= over; o.top -= over; o.bottom -= over; }
  const under = topMin - Math.min(...out.map(o => o.top));
  if (under > 0) for (const o of out) { o.y += under; o.top += under; o.bottom += under; }
  return out;
}

/** 글꼴에 없는 글자는 그 글자만 기본 글꼴로 */
function withFallback(text, key, base) {
  const miss = new Set(missingChars(key, text));
  if (!miss.size) return text;
  const main = fontName(key), fb = fontName(FALLBACK);
  let out = "", inFb = false;
  for (const ch of text) {
    const m = miss.has(ch);
    if (m && !inFb) { out += `{\\fn${fb}}`; inFb = true; }
    if (!m && inFb) { out += `{\\fn${main}}`; inFb = false; }
    out += ch;
  }
  return out;
}

/** [강조] → 강조색 (size 를 주면 강조 글자를 TEXT.emphasisScale 배 크게). late: 강조어만 처음엔 기본색 → late 초 뒤 강조색으로 바뀜 */
function colorize(s, base, accent, size, late = 0, mark = "", markOff = "") {
  const big = size ? `\\fs${Math.round(size * TEXT.emphasisScale)}` : "", back = size ? `\\fs${size}` : "";
  const on = (late ? `\\c${ass(base)}${big}\\t(${Math.round(late * 1000)},${Math.round(late * 1000) + 200},\\c${ass(accent)})` : `\\c${ass(accent)}${big}`) + mark;
  return s.replace(/\[([^\]]+)\]/g, `{${on}}$1{\\c${ass(base)}${back}${markOff}}`);
}

/** 글씨 스타일(사용자 고름)을 look 위에 덮음: box 상자 / outline 흰 글씨+검정 테두리 8px / shadow 흰 글씨+진한 그림자 */
function withTextStyle(st, style, accent) {
  if (!style) return st;
  const o = { ...st, textStyle: style, color: TEXT.color.fill, strokeColor: TEXT.color.stroke };
  if (accent) o.accent = accent;
  if (style === "box") { o.box = st.box || "#000000"; o.boxAlpha = st.boxAlpha ?? 0x50; o.shadow = 0; }
  else { o.box = null; o.shadow = style === "shadow" ? 6 : 0; }
  return o;
}

/**
 * 한 줄 대사
 * st: { font, color, accent, stroke(비율), box(배경 상자 색|null), boxAlpha, shadow, pop }
 */
export function dialogue(start, end, o, st, layer = 1) {
  const key = FONTS[st.font] ? st.font : FALLBACK;
  const color = st.color || TEXT.color.fill, accent = st.accent || TEXT.color.accent;
  const box = !!st.box;
  const bord = box ? Math.round(o.size * 0.28) : st.textStyle === "outline" ? TEXT.outlinePx : st.textStyle === "shadow" ? 0
    : Math.max(st.stroke === 0 ? 0 : 2, Math.round(o.size * (st.stroke ?? 0.1)));
  const shad = st.shadow ?? 0;
  const shadA = st.textStyle === "shadow" ? "\\4a&H20&" : "";
  // 글자 등장 8종 (모두 한 번만, 0.2~0.4초) [사용자 2026-11-03]. 말하는 영상(st.enter 없음)은 예전 그대로
  //  pop 튀어나오기 1.1→1 0.2초 / type 한 글자씩 0.4초 / slide 아래에서 밀려 올라오기 0.25초 / wave 글자별 물결 0.35초 / bang 크게 쾅 1.3→1 0.25초
  //  wipe 지우며 바뀌기(왼쪽부터 드러남) 0.3초 / accent [강조어]만 0.15초 뒤 색 바뀜 / cross 2줄 교차(윗줄 왼쪽·아랫줄 오른쪽에서) 0.3초
  const enter = st.pop === false ? "none" : st.enter || "legacy";
  const half = Math.round(textWidth(o.text, o.size) / 2) + 30;
  const anim = enter === "pop" ? `\\fscx110\\fscy110\\t(0,200,\\fscx100\\fscy100)\\fad(60,0)`
    : enter === "bang" ? `\\fscx130\\fscy130\\t(0,250,0.6,\\fscx100\\fscy100)\\fad(40,0)`
    : enter === "slide" || enter === "cross" ? `\\fad(100,0)` : enter === "accent" ? `\\fad(120,0)`
    : enter === "wipe" ? `\\clip(${W / 2 - half},${o.y - o.size},${W / 2 - half},${o.y + o.size})\\t(0,300,\\clip(${W / 2 - half},${o.y - o.size},${W / 2 + half},${o.y + o.size}))`
    : enter === "legacy" ? `\\fscx82\\fscy82\\t(0,130,\\fscx100\\fscy100)\\fad(60,0)` : "";
  const dx = (o.li ?? 0) % 2 ? 260 : -260;
  // slide: 화면 아래쪽(y > 60%) 글자는 위에서 내려오게 — 아래에서 올라오면 첫 0.1초가 아래 금지칸(1536px~)을 넘음
  const slideFrom = o.y > H * 0.6 ? o.y - Math.round(o.size * 0.6) : o.y + Math.round(o.size * 0.6);
  const place = enter === "slide" ? `\\move(${W / 2},${slideFrom},${W / 2},${o.y},0,250)`
    : enter === "cross" ? `\\move(${W / 2 + dx},${o.y},${W / 2},${o.y},0,300)` : `\\pos(${W / 2},${o.y})`;
  const boxA = (st.boxAlpha ?? 0x50).toString(16).padStart(2, "0").toUpperCase();
  const outline = box ? `\\3c${ass(st.box, st.boxAlpha ?? 0x50)}\\3a&H${boxA}&` : `\\3c${ass(st.strokeColor || TEXT.color.stroke)}`;
  const style = box ? "Box" : "Base";
  // [사용자 2026-11-13] 상자 자막 + 형광펜: 그림으로 그린 형광펜은 상자에 가려 안 보임 → [강조어] 뒤 상자만 0.25~0.5초에 분홍으로 바뀜 (형광펜 칠해지는 때와 같게)
  const bm = box && st.boxMark, mOn = bm ? `\\t(250,500,\\3c${ass(TEXT.boxMarker)})` : "", mOff = bm ? `\\3c${ass(st.box)}\\t(0,1,\\3c${ass(st.box)})` : "";
  let body = colorize(withFallback(o.text, key), color, accent, st.textStyle ? o.size : 0, enter === "accent" ? 0.15 : 0, mOn, mOff).replace(/\[/g, "").replace(/\]/g, "");
  if (enter === "type") body = typeOn(body, { a3: box ? boxA : "00", a4: st.textStyle === "shadow" ? "20" : "00" });
  if (enter === "wave") body = waveOn(body, { a3: box ? boxA : "00", a4: st.textStyle === "shadow" ? "20" : "00" });
  return `Dialogue: ${layer},${ts(start)},${ts(end)},${style},,0,0,0,,{\\an5${place}\\fn${fontName(key)}\\fs${o.size}\\bord${bord}\\shad${shad}\\4c&H000000&${shadA}\\c${ass(color)}${outline}${anim}}${body}`;
}

/** 글자별 물결: 글자마다 납작하게 시작해 차례로 제 높이로 (전체 0.35초 안, 글자마다 0.16초) */
function waveOn(body, { a3, a4 }) {
  const parts = body.split(/(\{[^}]*\})/);
  const n = parts.filter(p => !p.startsWith("{")).reduce((a, p) => a + [...p].filter(ch => ch !== " ").length, 0);
  const step = Math.min(40, 190 / Math.max(1, n));
  let j = 0, out = "";
  for (const p of parts) {
    if (p.startsWith("{")) { out += p; continue; }
    for (const ch of p) {
      if (ch === " ") { out += ch; continue; }
      const t = Math.round(j++ * step);
      out += `{\\fscy40\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(${t},${t + 160},\\fscy100\\1a&H00&\\3a&H${a3}&\\4a&H${a4}&)}${ch}`;
    }
  }
  return out;
}

/** 한 글자씩 나타나기: 글자마다 처음엔 투명 → 차례가 오면 보임 (전체 0.4초 안, 글자당 최대 0.05초) */
function typeOn(body, { a3, a4 }) {
  const parts = body.split(/(\{[^}]*\})/);
  const n = parts.filter(p => !p.startsWith("{")).reduce((a, p) => a + [...p].filter(ch => ch !== " ").length, 0);
  const step = Math.min(50, 400 / Math.max(1, n));
  let j = 0, out = "";
  for (const p of parts) {
    if (p.startsWith("{")) { out += p; continue; }
    for (const ch of p) {
      if (ch === " ") { out += ch; continue; }
      const t = Math.round(j++ * step);
      out += `{\\1a&HFF&\\3a&HFF&\\4a&HFF&\\t(${t},${t + 1},\\1a&H00&\\3a&H${a3}&\\4a&H${a4}&)}${ch}`;
    }
  }
  return out;
}

/** 템플릿 look 에 글꼴 바꾸기(변형) 적용 */
export function styleOf(look, fontOverride) {
  if (!look) return look;
  const st = { ...look };
  if (fontOverride && fontOverride !== "template") st.font = fontOverride;
  st.size = Math.round((st.size || 60) * (SCALE[st.font] || 1));
  if (st.sub) st.sub = Math.round(st.sub * (SCALE[st.subFont || st.font] || 1));
  return st;
}

/**
 * plan.texts + 템플릿 look → ASS 글과 글자 상자 목록(검사용)
 * opts: { font, textStyle: "outline"(기본)|"box"|"shadow", accent: "yellow"|"red"|"white", enter: "pop"(기본)|"type"|"slide", linePos: "top"|"middle"|"bottom" }
 * 글씨 크기는 TEXT 기준이 템플릿 값보다 먼저: 첫 화면 제목 120~160, 장면 자막 70~90, 정보 이름표 55~65. 위 15%·아래 1/5 금지.
 */
export function buildAss(plan, tpl, opts = {}) {
  const F = opts.font;
  const S = TEXT.styles[opts.textStyle] ? opts.textStyle : "outline";
  const A = TEXT.accents[opts.accent] || null;
  const E = TEXT.enters[opts.enter] ? opts.enter : "pop";
  // 같은 글자 등장이 한 영상에 3번 넘게 연속으로 나오지 않게: 4번째마다 다른 등장 하나를 끼움 [사용자 2026-11-03]
  const ALT = { pop: "slide", slide: "pop", type: "pop", wave: "pop", bang: "pop", wipe: "slide", accent: "pop", cross: "slide" };
  let run = 0, cur = E;
  const nextEnter = () => { run++; cur = run % 4 === 0 ? ALT[E] : E; return cur; };
  const sty = st => ({ ...withTextStyle(st, S, A), enter: cur, boxMark: !!opts.boxMarker });
  const top = SAFE.topForbiddenTo;
  const ev = [], boxes = [];
  const push = (t, o, st, layer) => { ev.push(dialogue(t.start, t.end, o, st, layer)); boxes.push({ ...o, kind: t.kind, start: t.start, end: t.end, font: FONTS[st.font] ? st.font : FALLBACK, emph: !!st.textStyle, accent: st.accent || TEXT.color.accent, fill: st.color || TEXT.color.fill }); }; // font: 강조 그래픽이 실제 글꼴로 폭을 잼 · accent/fill: 그린 자막에서 강조어 자리를 찾음
  const look = tpl.look;
  const pad = st => st.box ? 0.85 : 0.6;
  for (const t of plan.texts) {
    if (["hook", "caption"].includes(t.kind)) nextEnter(); else cur = E;
    t.enter = cur; // 결과 검사·보고용 (이 글자에 쓴 등장)
    if (t.kind === "hook" && t.first) {
      // 첫 화면 제목('한마디'): 템플릿 큰 제목 글꼴(없으면 굵은 글꼴), 가운데 위쪽
      const st = sty(styleOf(look.hook || { font: "heavy", size: TEXT.firstTitle.size, y: TEXT.firstTitle.y }, F));
      const k = SCALE[st.font] || 1;
      const fl = firstTitleLines(t.lines.join(" ")).map(o => ({ ...o, size: Math.round(o.size * k), maxW: MAXW * k }));
      layoutLines(fl, H * (look.hook?.y ?? tpl.firstTitleY ?? TEXT.firstTitle.y), pad(st), top).forEach((o, i) => push(t, { ...o, li: i }, st, 2));
    } else if (t.kind === "hook" && look.hook) {
      const st = sty(styleOf(look.hook, F)), k = SCALE[st.font] || 1;
      const sizes = st.lineScale || [0.8, 1];
      const lines = t.lines.map((s, i) => ({ text: s, size: Math.round(st.size * (t.lines.length > 1 ? (sizes[i] ?? 1) : 1)), maxW: MAXW * k }));
      layoutLines(lines, H * st.y, pad(st), top).forEach((o, i) => push(t, { ...o, li: i }, st, 2));
    } else if (t.kind === "caption" || (t.kind === "hook" && !look.hook)) {
      const st = sty(styleOf(look.caption, F));
      const k = SCALE[st.font] || 1, size = Math.round(clamp(Math.round(st.size / k), TEXT.captionRange) * k);
      layoutLines(t.lines.map(s => ({ text: s, size, maxW: MAXW * k })), H * st.y, pad(st), top).forEach((o, i) => push(t, { ...o, li: i }, st, 1));
    } else if (t.kind === "title" && look.title) {
      const st = sty(styleOf(look.title, F));
      const subSt = { ...st, font: look.title.subFont ? (F && F !== "template" ? F : look.title.subFont) : st.font, box: S === "box" ? (look.title.subBox ?? st.box) : null };
      const ty = tpl.linePosY?.[opts.linePos] ?? st.y; // '감성 한 줄'은 위치를 고름
      const L = layoutLines([{ text: t.main, size: Math.max(st.size, TEXT.labelRange.min) }, { text: t.sub, size: clamp(st.sub || 40, TEXT.labelRange) }].filter(x => x.text), H * ty + st.size * 0.6, pad(st), top);
      L.forEach((o, i) => push(t, o, { ...(i ? subSt : st), pop: false }, 0));
    } else if (t.kind === "end") {
      const st = sty(styleOf(look.end || { font: "gothic", size: 60 }, F));
      // 첫 줄(이름)은 크게, 나머지 정보 줄은 이름표 크기 55~65
      const card = t.card.map((c, i) => ({ ...c, size: i ? clamp(Math.round(c.size * (SCALE[st.font] || 1)), TEXT.labelRange) : Math.round(c.size * (SCALE[st.font] || 1)) }));
      const L = layoutLines(card, H * (look.end?.y ?? 0.42), 0.6, top);
      L.forEach((o, i) => push({ ...t, start: t.start + i * 0.12 }, o, { ...st, font: i === 0 && look.end?.firstFont ? (F && F !== "template" ? F : look.end.firstFont) : st.font }, 1));
    }
  }
  return { text: assDocument(ev), boxes };
}

/** 대사 목록 → ASS 파일 글 (맛집·사진관·말하는 영상 공통) */
export function assDocument(ev) {
  return [
    "[Script Info]", "ScriptType: v4.00+", `PlayResX: ${W}`, `PlayResY: ${H}`, "WrapStyle: 2", "ScaledBorderAndShadow: yes", "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    `Style: Base,${fontName(FALLBACK)},60,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,6,0,5,0,0,0,1`,
    // 상자 자막: 테두리 대신 글자 뒤 반투명 상자 (BorderStyle 3)
    `Style: Box,${fontName(FALLBACK)},60,&H00FFFFFF,&H00FFFFFF,&H50000000,&H50000000,0,0,0,0,100,100,0,0,3,14,0,5,0,0,0,1`, "",
    "[Events]", "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...ev, "",
  ].join("\n");
}
