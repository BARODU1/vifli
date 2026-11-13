// '내 음악 폴더' — 사용자 PC에만 있는 곡. 어디에도 올리지 않음(파일은 이 기기 안에서만 읽음).
//  · [음악 폴더 연결]: File System Access API 로 폴더를 한 번 고르면 그 '연결'을 이 브라우저(IndexedDB)에 기억 → 다음부터 자동으로 읽음
//    (브라우저가 '다시 허락'을 물으면 버튼 한 번). 지원 안 하는 브라우저(사파리 등)는 '여러 파일 넣기'로 대신.
//  · 새 곡은 앱이 직접 분석: BPM · 박자 위치 · 에너지가 가장 큰 구간(highlight) · 분위기 추정 → 결과는 이 기기에만 저장, 같은 곡은 다시 분석 안 함
//  · 곡마다 라이선스 메모(Pixabay / Mixkit / CC0 / 기타), 없으면 '확인 필요'
//  · [사용자 2026-11-03] 곡 목록(catalog.json)의 추가 곡을 [받기]로 받으면 이 폴더에 saveAs 이름으로 저장(폴더는 읽기·쓰기로 연결)
//    폴더 안 파일이 목록 곡이면(이름이 saveAs 와 같거나, 제목이 비슷하고 길이가 ±2초) 목록 곡으로 보고 목록 정보(용도·분위기·CC0 1.0·출처)를 씀
//  · 앱 창으로 돌아올 때(focus)와 [다시 찾기]를 누를 때 폴더를 다시 읽음
import { getFF, run, readFile, rm, mkdir, mountFiles } from "./ff.js";
import { analyzePcm, guessMood } from "../../engine/trackAnalysis.mjs";
export { guessMood };

export const LICENSE_MEMOS = { "": "확인 필요", pixabay: "Pixabay", mixkit: "Mixkit", cc0: "CC0", etc: "기타" };
const AUDIO = /\.(mp3|m4a|aac|wav|ogg|flac)$/i;

// ---- IndexedDB (이 브라우저에만) ----
let dbp = null;
function db() {
  dbp ??= new Promise((ok, no) => { const q = indexedDB.open("vifli-music", 1); q.onupgradeneeded = () => { q.result.createObjectStore("tracks", { keyPath: "key" }); q.result.createObjectStore("kv"); }; q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
  return dbp;
}
async function tx(store, mode, fn) { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(store, mode), s = t.objectStore(store), r = fn(s); t.oncomplete = () => ok(r?.result); t.onerror = () => no(t.error); }); }
const getAll = () => tx("tracks", "readonly", s => s.getAll());
const putTrack = r => tx("tracks", "readwrite", s => s.put(r));
const kvGet = k => tx("kv", "readonly", s => s.get(k));
const kvSet = (k, v) => tx("kv", "readwrite", s => s.put(v, k));

export const keyOf = f => `${f.name}|${f.size}|${f.lastModified}`;
export const canPickFolder = () => "showDirectoryPicker" in window;

/** 곡 분석 (ffmpeg.wasm 으로 모노 11025Hz 로 풀어서): BPM·박자·highlight(20초)·분위기 추정 */
export async function analyzeFile(file) {
  await getFF(); await mkdir("/job");
  const ext = (/\.(\w+)$/.exec(file.name)?.[1] || "mp3").toLowerCase(), nm = `my.${ext}`;
  await mountFiles([new File([file], nm)]);
  await run(["-i", `/src/${nm}`, "-ac", "1", "-ar", "11025", "-f", "f32le", "-y", "/job/my.f32"]);
  const b = await readFile("/job/my.f32"); await rm("/job/my.f32");
  const sr = 11025, pcm = new Float32Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 4));
  return { ...analyzePcm(pcm, sr), moodGuessed: true }; // 기본 곡 추가 명령과 같은 계산 (engine/trackAnalysis.mjs)
}

// ---- 곡 목록(catalog.json)과 맞추기 ----
let catalog = [];
export function setCatalog(list) { catalog = list || []; local = local.map(t => asTrack(t.rec, t.file)); }
const norm = s => String(s || "").toLowerCase().normalize("NFKC").replace(/\.\w+$/, "").replace(/[^\p{L}\p{N}]/gu, "");
/** 파일 이름이 saveAs 와 같거나, 제목이 비슷하고(한쪽이 다른 쪽을 품음) 길이가 ±2초 → 목록 곡 */
export function matchCatalog(name, duration) {
  const exact = catalog.find(c => c.saveAs === name); if (exact) return exact;
  const n = norm(name);
  return catalog.find(c => { const t = norm(c.title); return t.length >= 3 && (n.includes(t) || t.includes(n)) && Math.abs((duration || 0) - c.duration) <= 2; }) || null;
}
export const USE_TABS = { 맛집: ["food"], 사진관: ["studio"], AI: ["ai"] };

/** 저장된 분석 결과 + 지금 읽은 파일 → 화면·자동 만들기에서 쓰는 곡 (목록 곡이면 목록 정보로) */
const asTrack = (rec, file) => { const c = matchCatalog(rec.name, rec.duration); return c ? asCatalogTrack(rec, file, c) : asLocal(rec, file); };
const asCatalogTrack = (rec, file, c) => ({ id: "cat:" + c.id, catalogId: c.id, key: rec.key, rec, title: c.title, artist: c.artist, composer: c.artist, file, url: file ? URL.createObjectURL(file) : null, mine: true, local: true, fromCatalog: true,
  mood: rec.moodSet ? rec.mood : c.mood, moodGuessed: false, bpm: rec.bpm, beats: rec.beats, highlight: rec.highlight, duration: rec.duration, use: c.use, tabs: USE_TABS[c.use] || ["food", "studio"],
  licenseMemo: "cc0", license: "CC0", licenseName: c.license, page: c.page, source: c.source, attribution: false });
const asLocal = (rec, file) => ({ rec, id: "local:" + rec.key, key: rec.key, title: rec.name.replace(/\.\w+$/, ""), file, url: file ? URL.createObjectURL(file) : null, mine: true, local: true,
  mood: rec.moodSet ? rec.mood : rec.measures ? guessMood(rec.bpm, rec.beatStrength, rec.measures) : rec.mood, moodGuessed: !rec.moodSet, bpm: rec.bpm, beats: rec.beats, highlight: rec.highlight, duration: rec.duration,
  licenseMemo: rec.license || "", license: rec.license ? LICENSE_MEMOS[rec.license] : "확인 필요", licenseName: rec.license ? LICENSE_MEMOS[rec.license] : "확인 필요",
  source: "내 음악 폴더 (이 PC에만)", tabs: ["food", "studio"], attribution: false });

let local = [], onChange = () => {};
export const localTracks = () => local;
export function onLocalChange(fn) { onChange = fn; }

/** 파일들 읽기: 처음 보는 곡만 분석해서 저장 (progress(i, n, name)) */
async function ingest(files, progress = () => {}) {
  const known = new Map((await getAll()).map(r => [r.key, r]));
  const out = [];
  files = files.filter(f => AUDIO.test(f.name));
  for (let i = 0; i < files.length; i++) {
    const f = files[i], key = keyOf(f);
    let rec = known.get(key);
    if (!rec) {
      progress(i, files.length, f.name);
      try { rec = { key, name: f.name, size: f.size, lastModified: f.lastModified, ...(await analyzeFile(f)), analyzedAt: new Date().toISOString() }; await putTrack(rec); }
      catch (e) { console.warn("곡 분석 실패", f.name, e); continue; }
    }
    out.push(asTrack(rec, f));
  }
  local = out; progress(files.length, files.length, ""); // 곡 수는 새로 읽은 뒤 기준으로
  onChange(local);
  return out;
}

async function filesIn(dir) {
  const out = [];
  for await (const h of dir.values()) if (h.kind === "file" && AUDIO.test(h.name)) out.push(await h.getFile());
  return out;
}
/** [음악 폴더 연결]: 폴더를 고르고 연결을 기억 */
export async function connectFolder(progress) {
  const dir = await window.showDirectoryPicker({ id: "vifli-music", mode: "readwrite" });
  await kvSet("dir", dir);
  return ingest(await filesIn(dir), progress);
}
/** 앱을 열 때: 기억한 폴더가 있으면 읽기. 브라우저가 다시 허락을 물어야 하면 { needsClick: true, name } */
export async function restoreFolder(progress, ask = false) {
  if (!canPickFolder()) return { none: true };
  const dir = await kvGet("dir").catch(() => null);
  if (!dir) return { none: true };
  let p = await dir.queryPermission({ mode: "read" });
  if (p !== "granted" && ask) p = await dir.requestPermission({ mode: "read" });
  if (p !== "granted") return { needsClick: true, name: dir.name };
  return { tracks: await ingest(await filesIn(dir), progress), name: dir.name };
}
/** 연결한 폴더 (없으면 null) */
export const folderInfo = async () => { if (!canPickFolder()) return null; const dir = await kvGet("dir").catch(() => null); return dir ? { name: dir.name, dir } : null; };
/** [다시 찾기]·창으로 돌아올 때: 허락이 이미 있으면 폴더를 다시 읽음 (새 파일만 분석) */
export async function rescan(progress, ask = false) { return restoreFolder(progress, ask); }
/** [받기]: 연결한 폴더에 name 으로 저장하고 다시 읽음. 폴더가 없으면 { noFolder: true } */
export async function saveToFolder(name, blob, progress) {
  const f = await folderInfo(); if (!f) return { noFolder: true };
  let p = await f.dir.queryPermission({ mode: "readwrite" });
  if (p !== "granted") p = await f.dir.requestPermission({ mode: "readwrite" });
  if (p !== "granted") return { noPermission: true, name: f.name };
  const h = await f.dir.getFileHandle(name, { create: true }), w = await h.createWritable();
  await w.write(blob); await w.close();
  return { tracks: await ingest(await filesIn(f.dir), progress), name: f.name };
}
/** 대신하는 방법: 곡 파일 여러 개 넣기 (분석 결과는 똑같이 기억) */
export const addFiles = (files, progress) => ingest([...local.map(t => t.file).filter(Boolean), ...files].filter((f, i, a) => a.findIndex(g => keyOf(g) === keyOf(f)) === i), progress);

/** 라이선스 메모·분위기 고치기 (이 기기에만 저장) */
export async function setMeta(key, { license, mood } = {}) {
  const rec = (await getAll()).find(r => r.key === key); if (!rec) return;
  if (license != null) rec.license = license;
  if (mood) { rec.mood = mood; rec.moodSet = true; }
  await putTrack(rec);
  local = local.map(t => t.key === key ? asTrack(rec, t.file) : t); onChange(local);
}

// ---- 최근에 쓴 곡 (자동 만들기에서 되도록 피함) ----
export function recentMusic() { try { return JSON.parse(localStorage.getItem("vifli.recentMusic") || "[]"); } catch { return []; } }
export function markUsed(ids) { try { localStorage.setItem("vifli.recentMusic", JSON.stringify([...ids, ...recentMusic().filter(x => !ids.includes(x))].slice(0, 5))); } catch {} }
