// '자동으로 만들기': 재료만 넣으면 같은 재료로 3가지 버전(신나는 / 감성 / 정보형)을 차례로 만듦
//  1) 구간 고르기: 엔진(pickWindows)이 어둡거나 크게 흔들리는 구간을 빼고 좋은 구간만 (컷 0.5~1.5초)
//  2) 0초 장면: 가장 밝고 움직임이 큰 1초(pickHero), ★ 첫 장면이 있으면 그것
//  3) 분위기: 용도 + 영상 움직임 양으로 추천 하나를 정함 (3개 모두 만들고 추천에 표시)
//  4) 음악: 분위기에 맞는 곡(이 탭의 곡 중) + 가장 꽉 찬 구간, 컷·자막 등장을 박자에 맞춤
//  5) 원래 소리가 있으면 그때 음악을 줄이고(duck), 끝 음량은 -14 LUFS
// 자막은 입력한 정보만 — 고정 문구 없음 (템플릿 끝 문구도 사용자가 적었을 때만)
import { makeVideo, pickBgmStart } from "./make.js";

export const VERSIONS = {
  excited:   { label: "신나는", moods: ["신나는", "잔잔한", "감성"] },
  emotional: { label: "감성",   moods: ["감성", "잔잔한", "신나는"] },
  info:      { label: "정보형", moods: ["정보형", "잔잔한", "감성"] },
};

// 버전마다 쓰는 템플릿·컷 길이·글자 등장·전환·사진 컷 움직임 (모두 기존 기능 안의 값 — '직접 고치기'에 그대로 채울 수 있음)
const SETTINGS = {
  food: {
    excited:   I => ({ template: I.price ? "price" : "mukbang", shot: 0.7, enter: "pop", transition: "push", photoMotion: "auto" }),
    emotional: () => ({ template: "regular", shot: 1.2, enter: "slide", transition: "none", photoMotion: "zoom" }),
    info:      () => ({ template: "info", shot: 1.0, enter: "type", transition: "none", photoMotion: "pan" }),
  },
  studio: {
    excited:   () => ({ template: "fast", shot: 0.7, enter: "pop", transition: "push", photoMotion: "auto" }),
    emotional: () => ({ template: "hand", shot: 1.5, enter: "slide", transition: "none", photoMotion: "zoom" }),
    info:      () => ({ template: "info", shot: 1.2, enter: "type", transition: "none", photoMotion: "pan" }),
  },
};

/** 영상들의 움직임 양(0.1초마다 화면이 바뀐 정도의 가운데값) — 분위기 추천에 씀 */
export function motionLevel(clips) {
  const v = clips.filter(c => c.a?.kind === "video").flatMap(c => c.a.motion.map(x => x.v)).sort((a, b) => a - b);
  return v.length ? Math.round(v[v.length >> 1] * 10) / 10 : 0;
}
/** 추천 분위기: 사진관은 감성, 맛집은 움직임이 크면(가운데값 6 넘게) 신나는, 아니면 정보형 */
export function recommend(kind, clips) {
  if (kind === "studio") return "emotional";
  return motionLevel(clips) > 6 ? "excited" : "info";
}

/**
 * 3버전 곡 고르기 [사용자 2026-11-03]: 기본 곡 + 받은 곡 + 내 곡을 합쳐서, 같은 용도(탭)의 곡을 먼저, 버전마다 분위기·길이에 맞는 곡.
 * 같은 용도 곡으로 서로 다른 3곡이 안 되면 그때만 다른 용도 곡도 씀.
 * 3버전은 서로 다른 곡(곡이 모자라면 같은 곡을 다른 구간으로), 최근에 쓴 곡 5개는 되도록 피함.
 * 점수: 분위기 순서(첫째 +6, 둘째 +3, 셋째 +1) · 최근 안 씀 +2 · 영상 길이보다 긺 +2 · 박자 뚜렷함 +1 · 신나는은 빠른 곡, 잔잔한·감성은 느린 곡 조금 더
 * @returns { excited|emotional|info: { track, exact, reused } | null }
 */
export function chooseTracks(tracks, kind, need, recent = []) {
  const usable = tracks.filter(t => t.license);
  const same = usable.filter(t => (t.tabs || ["food", "studio"]).includes(kind));
  const ok = same.length >= 3 ? same : [...same, ...usable.filter(t => !same.includes(t))];
  const sameUse = new Set(same.map(t => t.id));
  const picked = {}, used = new Set();
  for (const v of ["excited", "emotional", "info"]) {
    const moods = VERSIONS[v].moods;
    const score = t => { const mi = moods.indexOf(t.mood); return (mi === 0 ? 6 : mi === 1 ? 3 : mi === 2 ? 1 : 0) + (recent.includes(t.id) ? 0 : 2) + ((t.duration || 0) >= need ? 2 : 0) + ((t.beats?.length || 0) > 8 ? 1 : 0) + (v === "excited" ? (t.bpm || 0) / 200 : -(t.bpm || 0) / 400) + (sameUse.has(t.id) ? 20 : 0); };
    const fresh = ok.filter(t => !used.has(t.id)).sort((a, b) => score(b) - score(a));
    const t = fresh[0] || ok.sort((a, b) => score(b) - score(a))[0];
    if (!t) { picked[v] = null; continue; }
    picked[v] = { track: t, exact: t.mood === moods[0], reused: used.has(t.id) };
    used.add(t.id);
  }
  return picked;
}
/** 곡에서 쓸 구간: highlight 시작(영상이 더 길면 앞으로 당김), 그 구간의 박자(0초 기준으로 옮김) */
export function segmentOf(track, need, reuseShift = 0) {
  const dur = track.duration || 0;
  let start = track.highlight?.start ?? 0;
  if (reuseShift) start = Math.max(0, Math.min(dur - need - 1, start + reuseShift)); // 같은 곡을 다시 쓰면 다른 구간
  if (dur && start + need > dur) start = Math.max(0, Math.floor(dur - need - 0.5));
  const beats = (track.beats || []).filter(b => b >= start && b <= start + need + 2).map(b => Math.round((b - start) * 100) / 100);
  return { start, beats };
}

// 3차 [사용자 2026-11-03] 분위기마다 어울리는 글자 등장·강조 그래픽·정보 그래픽·끝카드 조합 (정보 그래픽은 그 정보를 적었을 때만 나옴)
//  신나는 = 크게 쾅 + 동그라미 + 빠른 밀기 / 감성 = 아래에서 밀려 올라오기 + 명조 + 그냥 컷 + 밑줄 / 정보형 = 타자 + 가격표(숫자 올라가기) + 지도 핀 + 체크리스트 + 형광펜
// [사용자 2026-11-13] 세 버전 글씨가 비슷해 보임 → 버전마다 글꼴·글씨 스타일·강조 색을 다르게 (모두 '직접 고치기'에 있는 값)
//  신나는 = 검은 제목체 + 테두리 + 빨강 / 감성 = 손글씨 + 테두리 + 노랑 (그림자는 가는 손글씨가 밝은 화면에서 안 읽혀 테두리로) / 정보형 = 레트로(도현) + 상자 + 노랑
const LOOKS = {
  excited:   { enter: "bang", emphasis: "circle", transition: "push", font: "title", textStyle: "outline", accent: "red", infoGfx: { price: true, count: true }, endCard: "save" },
  emotional: { enter: "slide", emphasis: "underline", transition: "none", font: "hand", textStyle: "outline", accent: "yellow", infoGfx: {}, endCard: "save" },
  info:      { enter: "type", emphasis: "marker", transition: "none", font: "retro", textStyle: "box", accent: "yellow", infoGfx: { price: true, count: true, pin: true, checklist: true }, endCard: "location" },
};
/** 버전 하나의 만들기 설정 (makeVideo 에 넘기는 값 + 화면에 다시 채울 값) */
export function versionSettings(kind, version, info) { return { ...SETTINGS[kind][version](info), textStyle: "outline", accent: "yellow", motion: "none", textSfx: "off", duck: true, beatSync: true, ...LOOKS[version] }; }

/**
 * @param o { kind, clips:[{m,a,hero,fit,caption,role,speed,sticker}], info, tracks, fetchTrack:(t)=>Blob, log(msg, ratio), onVersion(result) }
 * @returns [{ version, label, recommended, settings, bgm, result }]
 */
export async function autoMake(o) {
  const order = o.only ? [o.only] : ["excited", "emotional", "info"], rec = recommend(o.kind, o.clips); // only: 시험용으로 한 버전만
  const hasAudio = o.clips.some(c => c.a?.kind === "video" && c.a.hasAudio !== false);
  const blobs = new Map(), out = [];
  const need = (o.kind === "studio" ? 15 : 20) + 2;
  const picks = chooseTracks(o.tracks, o.kind, need, o.recent || []);
  const shifts = new Map();
  for (let i = 0; i < order.length; i++) {
    const v = order[i], label = VERSIONS[v].label, set = versionSettings(o.kind, v, o.info);
    const say = (m, p) => o.log(`[${i + 1}/3 ${label}] ${m}`, (i + (p ?? 0)) / order.length);
    // 음악: 분위기·길이에 맞는 곡 → 그 곡의 highlight 구간, 미리 잰 박자
    const pick = picks[v];
    let bgm = null;
    if (pick) {
      const t = pick.track;
      if (!blobs.has(t.id)) blobs.set(t.id, t.file instanceof Blob ? t.file : await o.fetchTrack(t));
      const shift = shifts.get(t.id) ?? 0; shifts.set(t.id, shift + need + 3);
      let seg = segmentOf(t, need, shift);
      if (!t.beats && !t.highlight) seg = { start: await pickBgmStart(blobs.get(t.id), t.file?.name || t.file, need).catch(() => 0), beats: null };
      bgm = { file: blobs.get(t.id), name: t.file?.name || String(t.file).split("/").pop(), title: t.title, id: t.id, mood: t.mood, exactMood: pick.exact, reused: pick.reused, local: !!t.local,
        license: t.licenseName || t.license, volume: hasAudio ? 0.35 : 0.8, start: seg.start, beats: seg.beats, bpm: t.bpm, fade: 2,
        source: t.source + (t.licenseName && t.licenseName !== t.source ? ` (${t.licenseName})` : "") + (t.page ? " " + t.page : ""), credit: t.attribution ? t.credit : "" };
      say(`음악: ${t.title} (${t.mood}${pick.exact ? "" : " — 이 분위기 곡이 없어서 가까운 곡"}${pick.reused ? " · 곡이 모자라 다른 구간으로 다시 씀" : ""}) ${Math.floor(bgm.start / 60)}:${String(bgm.start % 60).padStart(2, "0")}부터`, 0.02);
    } else say("이 탭에 쓸 수 있는 곡이 없어서 찍은 소리만 써요", 0.02);
    const result = await makeVideo({ kind: o.kind, clips: o.clips, info: o.info, ...set, beatSync: !!bgm, origVolume: 1, bgm }, (m, p) => say(m, p));
    const item = { version: v, label, recommended: v === rec, settings: { ...set, beatSync: !!bgm }, bgm: bgm && { id: bgm.id, title: bgm.title, mood: bgm.mood, exactMood: bgm.exactMood, reused: bgm.reused, local: bgm.local, license: bgm.license, credit: bgm.credit, bpm: bgm.bpm, start: bgm.start, volume: bgm.volume }, result };
    out.push(item); o.onVersion?.(item);
  }
  return out;
}
