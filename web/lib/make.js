// 사이트판 영상 만들기 한 번의 전체 순서 — 설치판 engine/job.mjs + render.mjs 와 같은 순서·같은 규칙.
// 장면 계획·템플릿·자막(ASS)·썸네일 글자·장면 6장 시각은 설치판 코드를 그대로 불러 씀.
// 다른 점: 컷을 자르고 붙이는 일은 브라우저 하드웨어(WebCodecs)로 한 번에 굽고, 소리·자막 그림만 ffmpeg.wasm.
import { planFood } from "../../engine/food/plan.mjs";
import { FOOD_TEMPLATES, DEFAULT_FOOD_TEMPLATE, autoFoodTemplate } from "../../engine/templates/food.mjs";
import { planStudio } from "../../engine/studio/plan.mjs";
import { STUDIO_TEMPLATES, DEFAULT_STUDIO_TEMPLATE, autoStudioTemplate } from "../../engine/templates/studio.mjs";
import { FONTS, setFontBytes } from "../../engine/fonts.mjs";
import { buildAss, textWidth } from "../../engine/ass.mjs";
import { cleanInfo, thumbAss, thumbPicks, thumbLines, captureTimes } from "../../engine/jobShared.mjs";
import { CANVAS, AUDIO, LANDSCAPE, STUDIO, SAFE, TEXT } from "../../config/standards.mjs";
import { APP_NAME } from "../../config/app.mjs";
import { decodeAt } from "./media.js";
import { detectBeats } from "../../engine/beats.mjs";
import { EMPHASIS, END_CARDS, SAFE_GFX, registerFonts, planGfx, planEmphasis, planEndIcon, gfxBounds, drawGfx, refineEmphasis } from "./gfx.js";
import { MOTIONS, TRANSITIONS, PHOTO_MOTIONS, photoMotionOf, motionAt, withMotion, applyTransition, drawSticker, stickerBox, drawSplit, drawSwipe } from "./fx.js";
import { getFF, fontBytes, run, writeFile, readFile, rm, mkdir, mountFiles, renderSubs, lowestInk, highestInk, resetFF, freshFF, isWasmCrash } from "./ff.js";

export const KINDS = {
  food: { label: "맛집", templates: FOOD_TEMPLATES, def: DEFAULT_FOOD_TEMPLATE, auto: autoFoodTemplate, plan: planFood, nameLabel: "가게 이름" },
  studio: { label: "사진관", templates: STUDIO_TEMPLATES, def: DEFAULT_STUDIO_TEMPLATE, auto: autoStudioTemplate, plan: planStudio, nameLabel: "사진관 이름" },
};
const W = CANVAS.width, H = CANVAS.height, FPS = CANVAS.fps;
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const safeName = s => String(s || "").replace(/[\\/:*?"<>|]+/g, "_").trim().replace(/\s+/g, "_").slice(0, 60) || "영상";
/** 저장 이름: 가게(띄어쓰기는 _)_템플릿(띄어쓰기 없이)_월일 — 예) 테스트식당_저장유도_1101 */
const fileName = (shop, tplName, fontLabel, d = new Date()) =>
  [safeName(shop), safeName(tplName).replace(/_/g, ""), fontLabel && safeName(fontLabel).replace(/_/g, ""), String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0")].filter(Boolean).join("_");

let ready = null;
/** ffmpeg·글꼴 준비 (처음 한 번, 약 25MB 받음) */
export function prepare() {
  if (!ready) ready = (async () => { await getFF(); for (const [n, b] of Object.entries(fontBytes)) setFontBytes(n, b); })();
  return ready;
}

/** 설치판 fitFilter 와 같은 배치: fill(채우기) / band(띠) / frame·framelight(액자) / wide(가로 그대로) */
function drawFit(g, src, sw, sh, fit) {
  g.imageSmoothingQuality = "high";
  if (/^frame/.test(fit)) {
    const f = STUDIO.frame, end = fit.endsWith("-end");
    const bw = f.width, bh = end ? f.endHeight : f.height, cy = Math.round(H * (end ? f.endCenterY : f.centerY));
    const s = Math.min(bw / sw, bh / sh), iw = Math.round(sw * s), ih = Math.round(sh * s);
    g.fillStyle = fit.startsWith("framelight") ? f.light : f.dark; g.fillRect(0, 0, W, H);
    g.drawImage(src, 0, 0, sw, sh, Math.floor((W - iw) / 2), Math.floor(cy - ih / 2), iw, ih);
  } else if (fit === "wide") {
    const ih = Math.round(sh * W / sw / 2) * 2;
    g.fillStyle = STUDIO.frame.dark; g.fillRect(0, 0, W, H);
    g.drawImage(src, 0, 0, sw, sh, 0, Math.floor(Math.round(H * STUDIO.frame.wideCenterY) - ih / 2), W, ih);
  } else if (fit === "band") {
    const b = LANDSCAPE.band, bh = b.bottom - b.top, sq = Math.min(sw, sh), srcH = bh * sq / W;
    g.fillStyle = b.background; g.fillRect(0, 0, W, H);
    g.drawImage(src, (sw - sq) / 2, (sh - sq) / 2 + (sq - srcH) / 2, sq, srcH, 0, b.top, W, bh);
  } else {
    const s = Math.max(W / sw, H / sh), iw = sw * s, ih = sh * s;
    g.drawImage(src, 0, 0, sw, sh, (W - iw) / 2, (H - ih) / 2, iw, ih);
  }
}

/**
 * ffmpeg eq(밝기·채도) + drawbox(검은 막) 를 같은 계산으로 — 정보 카드 장면을 어둡게, 썸네일 살짝 어둡게.
 * ffmpeg 처럼 YUV(제한 범위)에서 계산. 수치는 설치판 ffmpeg 6.1 로 잰 값:
 *  eq brightness b → 밝기(Y) += b×272, saturation s → 색(U·V) × s, drawbox black@0.45 → Y = 0.55Y + 0.45×16, 색 × 0.09
 */
function eqDim(g, bright, sat = 1, cover = 0) {
  const im = g.getImageData(0, 0, W, H), d = im.data, dy = bright * 272, ky = 1 - cover, kc = sat * (cover ? 0.09 : 1);
  for (let p = 0; p < d.length; p += 4) {
    const r = d[p], gg = d[p + 1], b = d[p + 2];
    let y = 16 + (46.559 * r + 156.629 * gg + 15.812 * b) / 255; // BT.709 (휴대폰 영상·브라우저 굽기 모두 709)
    const cb = (-25.664 * r - 86.336 * gg + 112 * b) / 255 * kc, cr = (112 * r - 101.730 * gg - 10.270 * b) / 255 * kc;
    y = Math.max(0, y + dy) * ky + 16 * cover;
    const yy = 1.164 * (y - 16);
    d[p] = yy + 1.793 * cr; d[p + 1] = yy - 0.213 * cb - 0.533 * cr; d[p + 2] = yy + 2.112 * cb;
  }
  g.putImageData(im, 0, 0);
}

/** eqDim 과 같은 계산을 그래픽카드(WebGL)로 — 정보 카드 장면은 프레임마다 해야 해서 빠르게 */
function glDimmer(bright, sat, cover) {
  const c = new OffscreenCanvas(W, H), gl = c.getContext("webgl2", { premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, `#version 300 es
    in vec2 p; out vec2 uv; void main(){ uv = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0,1); }`));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `#version 300 es
    precision highp float; in vec2 uv; uniform sampler2D t; uniform float dy, ky, kc, cv; out vec4 o;
    void main(){ vec3 c = texture(t, uv).rgb * 255.0;
      float y = 16.0 + dot(c, vec3(46.559,156.629,15.812))/255.0;
      float cb = dot(c, vec3(-25.664,-86.336,112.0))/255.0*kc, cr = dot(c, vec3(112.0,-101.730,-10.270))/255.0*kc;
      y = max(0.0, y + dy) * ky + 16.0 * cv; float yy = 1.164*(y-16.0);
      o = vec4(clamp(vec3(yy+1.793*cr, yy-0.213*cb-0.533*cr, yy+2.112*cb)/255.0, 0.0, 1.0), 1.0); }`));
  gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.uniform1f(gl.getUniformLocation(pr, "dy"), bright * 272); gl.uniform1f(gl.getUniformLocation(pr, "ky"), 1 - cover);
  gl.uniform1f(gl.getUniformLocation(pr, "kc"), sat * (cover ? 0.09 : 1)); gl.uniform1f(gl.getUniformLocation(pr, "cv"), cover);
  gl.viewport(0, 0, W, H);
  return src => { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); return c; };
}

/** 자동 템플릿: 같은 재료로 다시 누르면 다른 것 (이 브라우저에 기억) */
function autoPick(K, kind, clips, info) {
  const key = kind + ":" + clips.map(c => c.name).join("|");
  let mem = {}; try { mem = JSON.parse(localStorage.getItem("vifli.auto") || "{}"); } catch {}
  const tid = K.auto(clips, info, mem[key] || [], { site: true });
  mem[key] = [...(mem[key] || []), tid].slice(-6);
  try { localStorage.setItem("vifli.auto", JSON.stringify(mem)); } catch {}
  return tid;
}

// 글자 효과음 3종 — 비플리가 직접 합성한 소리 (assets/sfx/출처.txt)
export const TEXT_SFX = { click: { name: "딸깍", volume: 0.6 }, bloop: { name: "뾰롱", volume: 0.5 }, sizzle: { name: "지글", volume: 0.6 } };

/** 배경음악 박자: 시작 지점부터 sec 초를 모노 11025Hz 로 풀어 박자 찾기 */
async function bgmBeats(bgm, sec) {
  const fname = "bgm." + extOf(bgm.name || bgm.file.name || "a.mp3");
  await mountFiles([new File([bgm.file], fname)]);
  await run(["-ss", String(Math.max(0, +bgm.start || 0)), "-t", String(sec), "-i", `/src/${fname}`, "-ac", "1", "-ar", "11025", "-f", "f32le", "-y", "/job/beat.f32"]);
  const b = await readFile("/job/beat.f32"); await rm("/job/beat.f32");
  return detectBeats(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4)), 11025);
}

/** 컷 바뀌는 때·자막 나오는 때가 박자(±0.05초)에 몇 개 맞았는지 — 결과 검사용 */
function beatFit(plan, beats) {
  const on = t => beats.some(b => Math.abs(b - t) <= 0.05);
  const cuts = plan.shots.slice(1).map(s => s.at), texts = plan.texts.filter(t => ["caption", "hook"].includes(t.kind) && t.start > 0.3).map(t => t.start);
  return { cutsOnBeat: cuts.filter(on).length, cuts: cuts.length, textsOnBeat: texts.filter(on).length, texts: texts.length };
}

/** 배경음악에서 쓸 구간 고르기: 앞 6초(조용한 시작)를 건너뛰고, 영상 길이만큼이 가장 꽉 찬(소리 세기 평균이 큰) 곳. 초 단위 */
export async function pickBgmStart(file, name, need) {
  const fname = "bgmscan." + extOf(name || "a.mp3");
  await prepare(); await mkdir("/job");
  await mountFiles([new File([file], fname)]);
  await run(["-i", `/src/${fname}`, "-ac", "1", "-ar", "2000", "-f", "f32le", "-y", "/job/scan.f32"]);
  const b = await readFile("/job/scan.f32"); await rm("/job/scan.f32");
  const pcm = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4)), sr = 2000;
  const sec = Math.floor(pcm.length / sr), rms = [];
  for (let s = 0; s < sec; s++) { let e = 0; for (let k = s * sr; k < (s + 1) * sr; k++) e += pcm[k] * pcm[k]; rms.push(Math.sqrt(e / sr)); }
  const len = Math.ceil(need);
  if (sec <= len + 8) return 0;
  let best = { s: 0, v: -1 };
  for (let s = 6; s + len <= sec - 1; s++) { let v = 0; for (let k = s; k < s + len; k++) v += rms[k]; if (v > best.v) best = { s, v }; }
  return best.s;
}

const extOf = n => (/\.(\w+)$/.exec(n)?.[1] || "bin").toLowerCase();
let sfxFor = null; // 효과음을 넣어 둔 ffmpeg (새로 켜면 다시 넣음)

/**
 * @param job { kind, clips:[{m:openMedia 결과, a:analyze 결과, hero, fit, caption, role, speed, sticker:{type,pos}}], info, template, font, textStyle, accent, origVolume,
 *              enter(글자 등장), motion(컷 움직임), photoMotion(사진 컷 움직임, 기본 auto), transition(장면 전환), textSfx(글자 효과음), beatSync(박자 맞춤), splitCount, linePos,
 *              bgm?:{ file:File|Blob, name, volume, start, fade, source, credit } }
 * @param log (msg, ratio) => void
 * @returns { name, video:Blob, thumbs:[{name,blob}], captures:{name,blob}, credits:{name,text}, check, plan, seconds }
 */
export async function makeVideo(job, log = () => {}) {
  // ffmpeg.wasm 은 여러 번 쓰면 안쪽 메모리가 쌓여 멈출 수 있음 → 3개마다 새로 켜고, 멈추면 새로 켜서 한 번 더
  await freshFF(3);
  try { return await makeOnce(job, log); }
  catch (e) {
    if (!isWasmCrash(e)) throw e;
    log("영상 부품이 멈춰서 다시 켜고 한 번 더 만들어요", 0.02);
    await resetFF();
    return await makeOnce(job, log);
  }
}

async function makeOnce(job, log) {
  const t0 = performance.now();
  const K = KINDS[job.kind] || KINDS.food;
  const info = cleanInfo(job.info);
  if (!job.clips?.length) throw new Error("영상이나 사진을 하나 이상 넣어 주세요.");
  // 가게 이름은 선택 (안 적으면 이름이 들어가는 자막·카드 줄은 빠짐)
  log("준비 중 (처음 한 번은 부품을 받아요)", 0.01);
  await prepare();

  const clips = job.clips.map(c => ({ ...c.a, hero: !!c.hero, fit: c.fit || "auto", caption: c.caption || "auto", role: c.role || "space", speed: [0.5, 1.5].includes(+c.speed) ? +c.speed : 1 }));
  let tid = job.template;
  if (!tid || tid === "auto") { tid = autoPick(K, job.kind || "food", clips, info); log(`자동으로 고른 템플릿: ${K.templates[tid].name}`, 0.03); }
  const tpl = K.templates[tid] || K.templates[K.def];
  const font = job.font && job.font !== "template" && FONTS[job.font] ? job.font : null;
  const vol = (job.origVolume ?? 1) * (tpl.volume ?? 1);
  await mkdir("/job"); await mkdir("/sfx");
  // 박자 맞춤: 배경음악을 고르고 켰을 때만 — 음악 시작 지점부터 박자를 재서 컷 시점을 맞춤
  let beat = null;
  if (job.beatSync && job.bgm?.file) {
    log("배경음악 박자 재는 중", 0.03);
    // 곡 목록(manifest)·내 음악 분석에 박자가 있으면 그것을 씀 (다시 안 잼)
    beat = job.bgm.beats?.length ? { bpm: job.bgm.bpm || 0, beats: job.bgm.beats, strength: null } : await bgmBeats(job.bgm, (tpl.length || 20) + 15).catch(() => null);
    log(beat?.beats.length ? `박자: ${beat.bpm} BPM (뚜렷함 ${beat.strength})` : "박자가 뚜렷하지 않아 컷 시점은 그대로 둬요", 0.04);
  }
  const plan = K.plan(clips, info, tpl, { beats: beat?.beats, splitCount: job.splitCount, shot: [0.5, 0.7, 1, 1.2, 1.5].includes(+job.shot) ? +job.shot : undefined });
  // 박자를 쓰면 자막 등장도 가까운 박자로 (0초 첫 화면 제목은 그대로, 0.25초 안에서만, 끝은 그대로)
  if (beat?.beats.length) {
    const near = t => beat.beats.reduce((b, x) => Math.abs(x - t) < Math.abs(b - t) ? x : b, beat.beats[0]);
    // 앞으로 당기면 바로 앞 글자의 끝도 같이 당김 (두 자막·강조 그림이 겹쳐 보이지 않게). 앞 글자가 0.8초보다 짧아지면 안 당김
    const txt = plan.texts.filter(t => ["caption", "hook"].includes(t.kind));
    for (const t of txt) if (t.start > 0.3) {
      const b = near(t.start); if (Math.abs(b - t.start) > 0.25 || b >= t.end - 0.5) continue;
      const prev = txt.filter(p => p !== t && p.start < t.start && p.end > b);
      if (prev.some(p => b - p.start < 0.8)) continue;
      prev.forEach(p => { p.end = b; }); t.start = b;
    }
  }
  // 글자 효과음(기본 끔): 켜면 글자가 나올 때마다 고른 소리 하나 (같은 때 겹치면 한 번)
  plan.sfx = TEXT_SFX[job.textSfx] ? plan.texts.filter(x => ["hook", "caption", "end"].includes(x.kind)).map(x => x.start).sort((a, b) => a - b)
    .filter((t, i, a) => !i || t - a[i - 1] > 0.15).map(t => ({ t, type: job.textSfx })) : [];
  // '감성 한 줄'을 위·가운데에 두면 결과 사진(액자) 속 얼굴에 겹침 → 결과 사진이 나오기 전에 그 줄을 끝냄 (아래는 사진 밖이라 그대로)
  if (tpl.linePosY && job.linePos && job.linePos !== "bottom") {
    const firstFrame = plan.shots.find(s => /^frame/.test(s.fit) || s.role === "result" || s.role === "split" || s.role === "swipe");
    for (const t of plan.texts) if (t.kind === "title" && firstFrame && t.end > firstFrame.at) t.end = firstFrame.at;
    plan.texts = plan.texts.filter(t => t.kind !== "title" || t.end - t.start > 0.5);
  }
  // 끝카드 [사용자 2026-11-03]: 끝 문구를 비우면 끝카드는 안 나옴. 적었으면 고른 종류(저장 유도 / 위치 안내 / 문의 안내)로 — 입력한 정보만
  // 위치 안내인데 위치를 안 적었으면 핀 그림이 틀린 안내가 되므로 저장 유도로
  const endKind = !END_CARDS[job.endCard] || (job.endCard === "location" && !info.loc) ? "save" : job.endCard;
  for (const t of plan.texts) if (t.kind === "end") {
    if (!info.outro) t.card = [];
    else if (job.endCard && END_CARDS[job.endCard]) {
      const nameL = info.name && { text: `[${info.name}]`, size: 90 };
      t.card = (endKind === "location" ? [nameL, info.loc && { text: info.loc, size: 60 }, { text: info.outro, size: 64, gapBefore: 34 }]
        : endKind === "contact" ? [nameL, { text: info.outro, size: 66, gapBefore: 30 }]
        : [nameL, [info.menu, info.price].filter(Boolean).join(" ") && { text: [info.menu, info.price].filter(Boolean).join(" "), size: 60 }, { text: info.outro, size: 66, gapBefore: 34 }]).filter(Boolean);
    }
  }
  // 정보 그래픽(가격표·지도 핀·체크리스트): 입력한 정보가 있을 때만, 그 자막 대신 그 시간에 그림
  const gfxPlan = planGfx(plan, info, { info: job.infoGfx || {} });
  if (gfxPlan.hide.size) plan.texts = plan.texts.filter(t => !gfxPlan.hide.has(t));
  // 상자 자막 + 형광펜이면 형광펜은 자막 상자 색으로 (그림 형광펜은 상자에 가려 안 보여서 안 그림)
  const boxMarker = job.textStyle === "box" && job.emphasis === "marker";
  const ass = buildAss(plan, tpl, { font, textStyle: job.textStyle, accent: job.accent, enter: job.enter, linePos: job.linePos, boxMarker });
  // 강조 그래픽([강조어]가 있는 자막마다)·끝카드 그림. 색은 [강조] 색을 씀
  const gfxColor = TEXT.accents[job.accent] || TEXT.color.accent, capY = (tpl.look.caption?.y ?? 0.6) * H;
  const gfx = [...gfxPlan.items.map(it => ({ ...it, cy: it.type === "checklist" ? Math.round(H * 0.5) : Math.round(Math.min(Math.max(capY, SAFE_GFX.top + 120), SAFE_GFX.bottom - 120)) })),
    ...planEmphasis(ass.boxes, boxMarker ? "none" : job.emphasis), ...(info.outro ? planEndIcon(plan, ass.boxes, endKind) : [])];
  if (gfx.length) await registerFonts(fontBytes);
  log(`장면 계획: ${plan.shots.length}컷, ${plan.duration}초, 첫 장면 ${clips[plan.hero.clip].name}${plan.beatMoved ? ` · 박자에 맞춘 컷 ${plan.beatMoved}곳` : ""}`, 0.04);
  const name = fileName(info.name, tpl.name, font && FONTS[font].label);

  // 1) 자막 그림 (설치판과 같은 libass)
  log("자막 그리는 중", 0.05);
  const subs = await renderSubs(ass.text, plan.duration, FPS, "s");
  const emphMeasured = refineEmphasis(gfx, subs, FPS); // 강조 그래픽 자리를 실제 자막 그림에서 다시 잼
  log(`자막 그림 ${subs.frames}장`, 0.15);

  // 2) 영상: 컷마다 풀어서 1080x1920 에 배치 → 자막 얹기 → 하드웨어 H.264
  const chunks = [];
  let encErr = null;
  const enc = new VideoEncoder({ output: c => { const b = new Uint8Array(c.byteLength); c.copyTo(b); chunks.push(b); }, error: e => { encErr = e; } });
  const cfg = { codec: "avc1.640028", width: W, height: H, bitrate: 10e6, framerate: FPS, avc: { format: "annexb" } };
  if (!(await VideoEncoder.isConfigSupported(cfg)).supported) throw new Error("이 브라우저는 영상 굽기(H.264)를 못 해요. 크롬·엣지·사파리 최신판으로 해 주세요.");
  enc.configure(cfg);
  // 그림판은 그래픽카드에서 (willReadFrequently 를 켜면 CPU 로 그려져 아주 느림)
  const main = new OffscreenCanvas(W, H), g = main.getContext("2d");
  const base = new OffscreenCanvas(W, H), gb = base.getContext("2d");
  const dimGL = glDimmer(-0.12, 0.8, 0.45);
  const dimOn = (ctx, cv) => { if (dimGL) ctx.drawImage(dimGL(cv), 0, 0); else eqDim(ctx, -0.12, 0.8, 0.45); };
  const capT = captureTimes(plan), capF = capT.map(t => Math.round(t * FPS));
  const cap = new OffscreenCanvas(capT.length * 366 + 6, 652), gc = cap.getContext("2d");
  gc.fillStyle = "#fff"; gc.fillRect(0, 0, cap.width, cap.height);
  const picks = thumbPicks(plan), thumbBase = new Map();
  const totalF = plan.shots.reduce((a, s) => a + Math.round(s.dur * FPS), 0);
  let n = 0;
  const put = () => {
    const key = subs.keyOf[n];
    if (key) g.drawImage(subs.bitmaps.get(key), 0, 0);
    capF.forEach((f, i) => { if (f === n || (f >= totalF && n === totalF - 1 && i === capF.length - 1)) {
      const x = 6 + i * 366; gc.drawImage(main, x, 6, 360, 640); gc.fillStyle = "rgba(255,0,0,.9)"; gc.fillRect(x, 6 + 512, 360, 2); } });
    const vf = new VideoFrame(main, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) });
    enc.encode(vf, { keyFrame: n % 60 === 0 }); vf.close();
    n++;
  };
  const busy = () => enc.encodeQueueSize > 6;
  // 효과: 컷 움직임(기본 끔)·장면 전환(기본 없음)·스티커(재료마다). 정보 카드·분할·보정 전후 장면에는 컷 움직임을 안 씀
  const photoMotion = PHOTO_MOTIONS[job.photoMotion] ? job.photoMotion : "auto"; let photoN = 0;
  const motion = MOTIONS[job.motion] ? job.motion : "none", trans = TRANSITIONS[job.transition] ? job.transition : "none";
  const prev = new OffscreenCanvas(W, H), gp = prev.getContext("2d");
  // 전환은 박자에 맞춘 컷에서 나오되, 같은 전환이 3번 넘게 연속으로 나오지 않게 4번째 컷은 그냥 컷 [사용자 2026-11-03]
  const transAt = plan.shots.map((s, i) => i > 0 && trans !== "none" && i % 4 !== 0);
  let transUsed = 0;
  const stickerSeen = new Set();
  for (let si = 0; si < plan.shots.length; si++) {
    const s = plan.shots[si], c = job.clips[s.clip], m = c.m, frames = Math.round(s.dur * FPS);
    // 정보 카드에 적을 글자가 없으면(정보를 안 넣음) 어둡게 하지 않고 그냥 장면으로 끝냄
    const dim = s.role === "end" && !/^frame/.test(s.fit) && (plan.texts.find(t => t.kind === "end")?.card?.length ?? 0) > 0;
    const pick = picks.indexOf(s), mid = Math.round(s.dur / 2 * FPS);
    // 컷 움직임(영상 컷, 기본 끔)을 켰으면 모든 컷에, 아니면 사진 컷에만 '사진 컷 움직임'(기본 번갈아)
    const still = !["end", "split", "swipe"].includes(s.role);
    const isPhoto = m.kind === "photo";
    const kindHere = motion !== "none" ? motion : isPhoto ? photoMotionOf(photoMotion, photoN) : "none";
    if (isPhoto && still && motion === "none") photoN++;
    const moves = still && kindHere !== "none";
    const mv = k => moves ? motionAt(kindHere, k / Math.max(1, frames - 1), si, motion === "none") : [1, 0];
    // 스티커는 그 재료가 처음 나올 때만 0.2초 동안 나타나고(한 번만), 같은 재료의 다음 컷에선 그대로 보임
    const stickerFresh = !stickerSeen.has(s.clip); stickerSeen.add(s.clip);
    log(`장면 ${si + 1}/${plan.shots.length} 굽는 중`, 0.15 + 0.6 * n / totalF);
    const fin = k => finishFx(si, s, k, frames, pick, mid, stickerFresh);
    if (s.role === "split") {
      const imgs = s.group.map(i => job.clips[i].m).filter(x => x.kind === "photo");
      for (let k = 0; k < frames; k++) { drawSplit(g, imgs, k / FPS, s.step); fin(k); while (busy()) await sleep(2); }
    } else if (s.role === "swipe") {
      const [a, b] = s.pair.map(i => job.clips[i].m);
      for (let k = 0; k < frames; k++) { drawSwipe(g, a, b, k / FPS, s.hold, s.swipe, drawFit); fin(k); while (busy()) await sleep(2); }
    } else if (m.kind === "photo") {
      drawFit(gb, m.img, m.width, m.height, s.fit); if (dim) dimOn(gb, base);
      for (let k = 0; k < frames; k++) {
        g.fillStyle = "#000"; g.fillRect(0, 0, W, H); withMotion(g, mv(k), () => g.drawImage(base, 0, 0));
        fin(k); while (busy()) await sleep(2);
      }
    } else {
      // 속도: 0.5배면 원본을 반 속도로(같은 장을 두 번), 1.5배면 건너뛰며
      const sp = s.speed || 1, targets = Array.from({ length: frames }, (_, k) => s.start + k * sp / FPS);
      await decodeAt(m, targets, (src, k) => {
        if (moves) { g.fillStyle = "#000"; g.fillRect(0, 0, W, H); }
        withMotion(g, mv(k), () => drawFit(g, src, m.width, m.height, s.fit)); if (dim) dimOn(g, main);
        fin(k);
      }, { tooBusy: busy });
    }
    if (encErr) throw new Error("영상 굽기 중 문제가 생겼어요: " + encErr.message);
  }
  // 컷 하나의 k번째 장을 마무리: 전환 → 스티커 → (앞 컷 마지막 장 저장) → 썸네일 후보 → 자막 얹고 굽기
  function finishFx(si, s, k, frames, pick, mid, fresh) {
    if (transAt[si]) { applyTransition(g, main, prev, trans, k); if (k === 0) transUsed++; }
    const st = job.clips[s.clip].sticker, stOn = st?.type && st.type !== "none" && s.role !== "end", stA = fresh && k < 6 ? (k + 1) / 6 : 1;
    // 다음 전환에 쓸 이 컷 마지막 장은 강조 그림(동그라미·밑줄·마커 등)을 얹기 전에 저장 — 자막은 이미 끝났는데 그림만 옛 화면과 함께 밀려 나가지 않게. 스티커는 그 장면 것이라 같이 저장
    if (k === frames - 1) { gp.clearRect(0, 0, W, H); gp.drawImage(main, 0, 0); if (stOn) drawSticker(gp, st.type, st.pos, stA); }
    if (gfx.length) { const tt = n / FPS; for (const it of gfx) drawGfx(g, it, tt, gfxColor); }
    if (stOn) drawSticker(g, st.type, st.pos, stA);
    if (pick >= 0 && k === mid) { const t = new OffscreenCanvas(W, H); t.getContext("2d").drawImage(main, 0, 0); thumbBase.set(pick, t); }
    put();
  }
  await enc.flush(); enc.close();
  if (encErr) throw new Error("영상 굽기 중 문제가 생겼어요: " + encErr.message);
  const h264 = new Uint8Array(chunks.reduce((a, b) => a + b.length, 0));
  { let o = 0; for (const b of chunks) { h264.set(b, o); o += b.length; } }
  log("영상 그림 완성, 소리 만드는 중", 0.76);

  // 3) 소리: 설치판 renderShot·renderPlan 과 같은 필터 (컷 소리 → 효과음·배경음악 → -14 LUFS 2단계 → 리미터)
  const names = job.clips.map((c, i) => `c${i}.${extOf(c.m.file.name)}`);
  const files = job.clips.map((c, i) => new File([c.m.file], names[i]));
  if (job.bgm?.file) files.push(new File([job.bgm.file], "bgm." + extOf(job.bgm.name || job.bgm.file.name || "a.mp3")));
  await mountFiles(files);
  if (sfxFor !== await getFF()) { for (const k of ["pop", "whoosh", "ding", ...Object.keys(TEXT_SFX)]) await writeFile(`/sfx/${k}.wav`, new Uint8Array(await (await fetch(new URL(`../../assets/sfx/${k}.wav`, import.meta.url))).arrayBuffer())); sfxFor = await getFF(); }
  const inputs = [], al = [];
  plan.shots.forEach((s, i) => {
    const has = s.kind === "video" && s.hasAudio !== false, fade = Math.min(0.03, s.dur / 4);
    const sp = s.speed || 1; // 속도를 바꾼 장면은 소리도 같은 빠르기 (음 높이는 그대로)
    if (has) inputs.push("-ss", String(s.start), "-t", String(s.dur * sp + 0.1), "-i", `/src/${names[s.clip]}`);
    else inputs.push("-f", "lavfi", "-t", String(s.dur + 0.1), "-i", "anullsrc=r=48000:cl=stereo");
    al.push(`[${i}:a]asetpts=PTS-STARTPTS,aresample=48000,${has && sp !== 1 ? `atempo=${sp},` : ""}aformat=sample_fmts=s16:channel_layouts=stereo,volume=${has ? vol : 0},afade=t=in:d=${fade},apad,afade=t=out:st=${(s.dur - fade).toFixed(3)}:d=${fade},atrim=0:${s.dur}[p${i}]`);
  });
  // 원래 소리 나올 때 음악 줄이기(duck): 찍은 소리를 기준으로 음악을 눌러 줌 (말소리·지글지글 소리가 묻히지 않게)
  const duck = !!(job.duck && job.bgm?.file && vol > 0 && plan.shots.some(s => s.kind === "video" && s.hasAudio !== false));
  al.push(plan.shots.map((_, i) => `[p${i}]`).join("") + `concat=n=${plan.shots.length}:v=0:a=1` + (duck ? `,asplit=2[a0][a0k]` : `[a0]`));
  const mixIn = ["[a0]"];
  let idx = plan.shots.length;
  plan.sfx.forEach((e, k) => {
    inputs.push("-i", `/sfx/${e.type}.wav`);
    const ms = Math.round(e.t * 1000);
    al.push(`[${idx++}:a]adelay=${ms}|${ms},volume=${TEXT_SFX[e.type]?.volume ?? (e.type === "pop" ? 0.5 : 0.7)}[s${k}]`); mixIn.push(`[s${k}]`);
  });
  if (job.bgm?.file) {
    inputs.push("-stream_loop", "-1", "-i", `/src/${files[files.length - 1].name}`);
    const start = Math.max(0, +job.bgm.start || 0), fade = Math.min(plan.duration / 2, Math.max(0, job.bgm.fade ?? 2));
    al.push(`[${idx++}:a]atrim=start=${start},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${job.bgm.volume ?? 0.35},atrim=0:${plan.duration}` +
      (fade > 0 ? `,afade=t=out:st=${Math.max(0, plan.duration - fade).toFixed(2)}:d=${fade}` : "") + (duck ? `[bgraw]` : `[bg]`));
    if (duck) al.push(`[a0k]aformat=sample_fmts=fltp:channel_layouts=stereo[sc]`, `[bgraw][sc]sidechaincompress=threshold=0.02:ratio=6:attack=20:release=400:makeup=1[bg]`);
    mixIn.push("[bg]");
  }
  al.push(`${mixIn.join("")}amix=inputs=${mixIn.length}:normalize=0:duration=first[mix]`);
  const baseLoud = `loudnorm=I=${AUDIO.targetLufs}:TP=${AUDIO.truePeakDb}:LRA=${AUDIO.lra}`;
  let loud = baseLoud;
  log("소리 크기 재는 중", 0.8);
  try {
    const out = await run([...inputs, "-filter_complex", [...al, `[mix]${baseLoud}:print_format=json[a]`].join(";"), "-map", "[a]", "-f", "null", "-"]);
    const j = JSON.parse(out.slice(out.lastIndexOf("{"), out.lastIndexOf("}") + 1));
    if (isFinite(+j.input_i) && +j.input_i > -70)
      loud = `${baseLoud}:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true`;
  } catch { /* 재기 실패하면 1단계 loudnorm */ }
  log("소리 맞추는 중", 0.84);
  await run([...inputs, "-filter_complex", [...al, `[mix]${loud},alimiter=limit=0.7:level=false,aresample=48000,aformat=channel_layouts=stereo[a]`].join(";"), "-map", "[a]",
    "-ac", "2", "-c:a", "pcm_s16le", "-ar", "48000", "-t", String(plan.duration), "-y", "/job/a.wav"]);
  // 소리 있는 곳이 짧으면(사진이 많고 효과음만 몇 번) 음량 맞춤이 끝까지 못 올림 → 다시 재서 0.5 LU 넘게 다르면 한 번 더 맞춤
  try {
    const m = await run(["-nostats", "-i", "/job/a.wav", "-af", "ebur128", "-f", "null", "-"]);
    const I = +((m.slice(m.lastIndexOf("Summary:")).match(/I:\s+(-?[\d.]+) LUFS/) || [])[1]);
    if (isFinite(I) && I > -60 && Math.abs(I - AUDIO.targetLufs) > 0.5) {
      log(`소리 크기 한 번 더 맞추는 중 (${I} → ${AUDIO.targetLufs} LUFS)`, 0.87);
      await run(["-i", "/job/a.wav", "-af", `volume=${(AUDIO.targetLufs - I).toFixed(2)}dB,alimiter=limit=0.7:level=false`, "-c:a", "pcm_s16le", "-y", "/job/a2.wav"]);
      await rm("/job/a.wav"); await writeFile("/job/a.wav", await readFile("/job/a2.wav")); await rm("/job/a2.wav");
    }
  } catch { /* 다시 재기 실패하면 그대로 */ }

  // 4) 합치기: 영상은 그대로 복사, 소리만 AAC
  log("영상·소리 합치는 중", 0.9);
  await writeFile("/job/v.h264", h264);
  await run(["-framerate", String(FPS), "-i", "/job/v.h264", "-i", "/job/a.wav", "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-bsf:v", "h264_metadata=video_full_range_flag=0:colour_primaries=1:transfer_characteristics=1:matrix_coefficients=1", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
    "-movflags", "+faststart", "-t", String(plan.duration), "-y", "/job/out.mp4"]);
  const mp4 = await readFile("/job/out.mp4");
  await rm("/job/v.h264"); await rm("/job/a.wav");

  // 5) 검사: 길이·음량(ebur128)·자막 가장 아래 줄
  log("결과 검사 중 (길이·음량·자막 위치)", 0.93);
  const e = await run(["-nostats", "-i", "/job/out.mp4", "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  await rm("/job/out.mp4");
  const sum = e.slice(e.lastIndexOf("Summary:"));
  const gnum = re => { const mm = sum.match(re); return mm ? +mm[1] : null; };
  const dm = /Duration: (\d+):(\d+):([\d.]+)/.exec(e);
  // 스티커도 위 15%·아래 1/5 밖에 있는지
  const gb2 = gfxBounds(gfx), gfxOk = !gb2 || (gb2.top >= SAFE_GFX.top && gb2.bottom <= SAFE_GFX.bottom);
  const stickerSafe = job.clips.every(c => !c.sticker?.type || c.sticker.type === "none" || (b => b.top >= SAFE.topForbiddenTo && b.bottom <= SAFE.bottomForbiddenFrom)(stickerBox(c.sticker.pos)));
  // 스티커가 같은 때 나오는 자막 글자를 가리는지 (글자 상자와 스티커 칸이 겹치면 셈)
  let stickerOverText = 0;
  plan.shots.forEach(s => {
    const st = job.clips[s.clip].sticker; if (!st?.type || st.type === "none" || s.role === "end") return;
    const b = stickerBox(st.pos);
    for (const t of ass.boxes) {
      if (t.end <= s.at || t.start >= s.at + s.dur) continue;
      const half = textWidth(t.text, t.size) / 2;
      if (b.left < W / 2 + half && b.right > W / 2 - half && b.top < t.bottom && b.bottom > t.top) { stickerOverText++; break; }
    }
  });
  const usedSfxKind = TEXT_SFX[job.textSfx] ? job.textSfx : "off";
  const lufs = gnum(/I:\s+(-?[\d.]+) LUFS/), bottom = lowestInk([...subs.bitmaps.values()]), topInk = highestInk([...subs.bitmaps.values()]);
  // 글자 크기: 장면 자막(한 줄, 넓으면 줄어든 크기)이 60px 밑이면 경고
  const capSizes = ass.boxes.filter(b => b.kind === "caption").map(b => b.size), capMin = capSizes.length ? Math.min(...capSizes) : null;
  const first = plan.texts.find(x => x.first), firstBoxes = ass.boxes.filter(b => b.kind === "hook" && b.start === 0);
  const check = { duration: dm ? Math.round((+dm[1] * 3600 + +dm[2] * 60 + +dm[3]) * 100) / 100 : null, frames: n, plannedShots: plan.shots.length,
    lufs, peak: gnum(/Peak:\s+(-?[\d.]+) dBFS/), lufsOk: lufs != null && Math.abs(lufs - AUDIO.targetLufs) <= AUDIO.lufsTolerance,
    textBottomPx: bottom, bottomFifthFrom: SAFE.bottomForbiddenFrom, bottomFifthOk: bottom == null || bottom <= SAFE.bottomForbiddenFrom,
    stickersOk: stickerSafe, stickerOverText, gfxTopPx: gb2?.top ?? null, gfxBottomPx: gb2?.bottom ?? null, gfxOk,
    effects: { motion, photoMotion, transition: trans, transitionsUsed: transUsed, enter: job.enter || "pop", entersUsed: [...new Set(plan.texts.filter(t => t.enter && ["hook", "caption"].includes(t.kind)).map(t => t.enter))],
      emphasis: boxMarker ? ["marker"] : [...new Set(gfx.filter(g => EMPHASIS[g.type]).map(g => g.type))], emphasisSpans: boxMarker ? ass.boxes.filter(b => b.text.includes("[")).map(b => `marker(상자) y${Math.round(b.y)} ${b.text}`) : gfx.filter(g => EMPHASIS[g.type]).map(g => `${g.type} x${Math.round(g.x0)}~${Math.round(g.x1)} y${Math.round(g.y)}${g.measured ? " 잼" : " 어림"}`), infoGfx: [...new Set(gfx.filter(g => ["price", "pin", "checklist"].includes(g.type)).map(g => g.type + (g.count ? "+count" : "")))],
      endCard: info.outro ? endKind : "없음(끝 문구 없음)", textSfx: usedSfxKind, beat: beat ? { bpm: beat.bpm, strength: beat.strength, moved: plan.beatMoved || 0, ...beatFit(plan, beat.beats) } : null, duck, speeds: [...new Set(plan.shots.map(s => s.speed || 1))], stickers: job.clips.filter(c => c.sticker?.type && c.sticker.type !== "none").length },
    textTopPx: topInk, topFrom: SAFE.topForbiddenTo, topOk: topInk == null || topInk >= SAFE.topForbiddenTo,
    captionMinPx: capMin, captionWarnBelow: TEXT.captionRange.warnBelow, captionSizeOk: capMin == null || capMin >= TEXT.captionRange.warnBelow,
    firstTitle: first ? { end: first.end, sizePx: Math.min(...firstBoxes.map(b => b.size)), lines: firstBoxes.map(b => b.text) } : null };

  // 6) 썸네일 3안 + 장면 6장
  log("썸네일 3안 만드는 중", 0.95);
  const L = thumbLines(info), thumbs = [];
  for (let k = 0; k < picks.length; k++) {
    const t = thumbBase.get(k); if (!t) continue;
    const tg = t.getContext("2d", { willReadFrequently: true }); eqDim(tg, -0.06);
    const ts = await renderSubs(thumbAss(L[k], job.accent), 0.1, FPS, "t");
    if (ts.keyOf[0]) tg.drawImage(ts.bitmaps.get(ts.keyOf[0]), 0, 0);
    thumbs.push({ name: `${name}_썸네일${"ABC"[k]}.jpg`, blob: await t.convertToBlob({ type: "image/jpeg", quality: 0.92 }) });
  }
  const captures = { name: `${name}_장면6.jpg`, blob: await cap.convertToBlob({ type: "image/jpeg", quality: 0.9 }) };

  const usedSfx = [...new Set(plan.sfx.map(e => e.type))];
  const credits = [`${APP_NAME} — ${name}.mp4`, usedSfx.length ? `효과음: ${usedSfx.map(k => TEXT_SFX[k]?.name || k).join(", ")} — ${APP_NAME}가 ffmpeg 소리 합성으로 직접 만든 소리(외부 음원 아님, 상업용 사용 가능)` : "효과음: 없음",
    job.bgm?.file ? `배경음악: ${job.bgm.name} — 출처: ${job.bgm.source || "사용자가 넣은 음악"}` + (job.bgm.start ? ` · ${job.bgm.start}초부터` : "") + (job.bgm.credit ? `\n영상 설명에 붙여 넣을 출처 문구: ${job.bgm.credit}` : "") : "배경음악: 없음(찍은 영상 원래 소리)",
    `글꼴: Pretendard 등 (SIL OFL 1.1)`, `${K.label} 정보(입력값): ${JSON.stringify(info)}`, `만든 곳: ${APP_NAME} 사이트판 (영상은 이 기기 안에서만 처리, 어디에도 올리지 않음)`].join("\n") + "\n";
  const seconds = Math.round((performance.now() - t0) / 100) / 10;
  log(`완성: ${name}.mp4 (${seconds}초 걸림)`, 1);
  return { name, video: new Blob([mp4], { type: "video/mp4" }), thumbs, captures, credits: { name: `${name}_출처.txt`, text: credits }, check, plan, template: tpl.id, templateName: tpl.name, seconds, captureTimes: capT };
}
