// 배경음악 한 곡 분석 — 모노 PCM 에서 BPM·박자 위치·highlight(가장 꽉 찬 20초)·분위기 추정
// 사이트판 '내 음악 폴더'(web/lib/mymusic.js)와 기본 곡 추가 명령(tools/add-music.mjs)·묶음 만들기가 함께 씀 (순수 계산)
import { detectBeats } from "./beats.mjs";

const r2 = x => Math.round(x * 100) / 100;

/**
 * 분위기 추정 (대략 — 화면에서 고칠 수 있음). 시험곡 3개(댄스 팝·잔잔한 피아노·기업 홍보 음악)로 잰 값 기준:
 *  박자 뚜렷함 0.25 미만 → 잔잔한 / 112 BPM 넘고 고음이 많음(밝음 0.12↑) → 신나는 / 박자가 아주 뚜렷하고(0.5↑) 소리가 고름 → 정보형 / 나머지 → 감성
 */
export function guessMood(bpm, strength, m = {}) {
  if (!bpm || strength < 0.25) return "잔잔한";
  if (bpm >= 112 && (m.bright ?? 0) >= 0.12) return "신나는";
  if (strength >= 0.5 && (m.steady ?? 1) < 0.45) return "정보형";
  return "감성";
}

/** @param pcm Float32Array 모노, sr 표본 수/초 → { bpm, beatStrength, beats, highlight:{start,end}, duration, mood, measures } */
export function analyzePcm(pcm, sr) {
  const { bpm, beats, strength } = detectBeats(pcm, sr);
  const sec = Math.floor(pcm.length / sr), rms = [], zcr = [];
  for (let s = 0; s < sec; s++) {
    let e = 0, z = 0;
    for (let k = s * sr; k < (s + 1) * sr; k++) { e += pcm[k] * pcm[k]; if (k && (pcm[k] >= 0) !== (pcm[k - 1] >= 0)) z++; }
    rms.push(Math.sqrt(e / sr)); zcr.push(z / sr);
  }
  // highlight: 앞 6초(조용한 시작)를 건너뛰고 20초 동안 소리 세기 평균이 가장 큰 곳
  const L = Math.min(20, Math.max(5, sec - 8));
  let best = { s: 0, v: -1 };
  for (let s = Math.min(6, Math.max(0, sec - L)); s + L <= sec; s++) { let v = 0; for (let k = s; k < s + L; k++) v += rms[k]; if (v > best.v) best = { s, v }; }
  const avg = a => a.reduce((x, y) => x + y, 0) / (a.length || 1), loud = avg(rms), bright = avg(zcr);
  const steady = Math.sqrt(avg(rms.map(v => (v - loud) ** 2))) / (loud || 1);
  const measures = { loud: Math.round(loud * 1e4) / 1e4, bright: Math.round(bright * 1e4) / 1e4, steady: r2(steady) };
  return { bpm, beatStrength: strength, beats: beats.map(r2), highlight: { start: best.s, end: best.s + L }, duration: r2(pcm.length / sr), mood: guessMood(bpm, strength, measures), measures };
}
