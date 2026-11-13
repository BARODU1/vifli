// 사이트판 화면 — 설치판 ui/index.html 과 같은 칸·같은 말. 서버 없이 이 기기 안에서 만들기.
import { openMedia, analyze, thumbOf } from "./lib/media.js";
import { makeVideo, KINDS, prepare, TEXT_SFX } from "./lib/make.js";
import { autoMake, VERSIONS } from "./lib/auto.js";
import { LICENSE_MEMOS, canPickFolder, connectFolder, restoreFolder, addFiles as addMyFiles, localTracks, onLocalChange, setMeta, recentMusic, markUsed, setCatalog, folderInfo, saveToFolder, rescan, USE_TABS } from "./lib/mymusic.js";
import { MOTIONS, TRANSITIONS, PHOTO_MOTIONS, STICKERS, STICKER_POS_NAMES } from "./lib/fx.js";
import { EMPHASIS, END_CARDS } from "./lib/gfx.js";
import { TEXT } from "../config/standards.mjs";
import { romanize } from "../engine/romanize.mjs";
import { FONTS } from "../engine/fonts.mjs";
import { blogFields } from "../engine/blogFields.mjs";

const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

// 이 브라우저로 되는지 먼저 확인 (영상 풀기·굽기 기능)
const lacks = [!("VideoDecoder" in window) && "영상 풀기(VideoDecoder)", !("VideoEncoder" in window) && "영상 굽기(VideoEncoder)", !("OffscreenCanvas" in window) && "그림판(OffscreenCanvas)"].filter(Boolean);
if (lacks.length) {
  $("stop").style.display = "block";
  $("stop").innerHTML = `이 브라우저로는 영상을 만들 수 없어요 (없는 기능: ${lacks.join(", ")}).<br>컴퓨터는 <b>크롬·엣지 최신판</b>, 맥·아이패드는 <b>사파리 17 이상</b>으로 열어 주세요.`;
  $("app").style.opacity = .4; $("app").style.pointerEvents = "none";
}

const clips = []; // {file, name, m, a, thumb, hero, fit, caption, role, loading, error}
let KIND = "food", chosen = ["auto"], bgm = null;
const KIND_UI = {
  food: { title: "가게 정보", name: ["가게 이름", "예) 대정양곱창"], menu: ["대표 메뉴", "예) 소금구이"], price: ["가격", "예) 소 40,000원"], loc: ["위치 한 줄", "예) 자갈치역 3번 출구 320m"], hook: ["한마디 (첫 화면)", "예) 지인이 데려간 찐맛집"], area: ["지역", "예) 부산 남포동"],
    outro: ["끝 문구 (마지막 화면 · 비우면 안 나와요)", "예) [저장]해두고 가봐"], lines: "예) 사장님이 직접 구워 주심\n예) 2층 단체석 있음", em: "지인이 데려간 [찐맛집]",
    hint: "위에서부터 순서대로 들어가요. <b>★ 첫 장면</b>을 고르면 그 영상이 0초에 나와요(안 고르면 자동). 가로 영상은 넣는 방법을 고를 수 있어요.", menuCap: "메뉴", nameCap: "가게 이름" },
  studio: { title: "사진관 정보", name: ["사진관 이름", "예) 너를봄 사진관"], menu: ["촬영 종류", "예) 가족사진"], price: ["가격", "예) 가족 4인 기본 000,000원"], loc: ["위치 한 줄", "예) ○○역 2번 출구 앞"], hook: ["한마디 (첫 화면)", "예) 우리 가족 첫 가족사진"], area: ["지역", "예) 대구"],
    outro: ["끝 문구 (마지막 화면 · 비우면 안 나와요)", "예) [저장]해두고 예약하기"], lines: "예) 촬영 후 바로 사진 고르기\n예) 원본 전체 제공", em: "우리 가족 [첫 가족사진]",
    hint: "위에서부터 순서대로 들어가요. 완성 사진은 <b>'결과 사진'</b>으로 표시해 주세요 — 끝에 얼굴이 잘리지 않게 액자로 나와요. <b>★</b>를 고른 영상은 '원테이크 공개'에 쓰여요. 공간 사진의 파일 이름(예: 대기실.jpg)은 '공간 투어'에서 이름표가 돼요.", menuCap: "촬영 종류", nameCap: "사진관 이름" },
};
const FIELDS = ["area", "name", "menu", "price", "loc", "hook", "outro"];
const ACCENT_UI = { yellow: ["노란색", "#d4a800"], red: ["빨간색", "#e0301e"], white: ["흰색", "#666"] };
function drawEmHint() {
  const [nm, col] = ACCENT_UI[$("accent").value] || ACCENT_UI.yellow;
  const ex = esc(KIND_UI[KIND].em).replace(/\[([^\]]+)\]/, `[<b style="color:${col}">$1</b>]`);
  $("emHint").innerHTML = `[대괄호]로 감싼 글자는 ${nm}으로, 1.15배 크게 강조돼요. 예) ${ex}`;
}
$("accent").onchange = drawEmHint;

// 블로그 글로 채우기 [사용자 2026-11-12] — 설치판 '글 붙여넣기'와 같은 계산(engine/blogFields.mjs). 글은 이 기기 안에서만 읽음.
//  글에 적힌 말만 노란 칸에 후보로 넣고(한마디는 비워 둠), '자막으로 쓸 만한 줄'은 체크한 것만 넣음. 확인 체크를 해야 만들 수 있음.
//  사이트판은 블로그 주소로 가져오기가 안 됨(브라우저가 다른 사이트 글을 못 읽음) → 사진은 1번 칸에 직접
const BLOG_FIELDS = ["area", "name", "menu", "price", "loc", "hook"];
let blogLines = [];
const parsePasted = text => { const lines = String(text || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean); return { title: lines[0] || "", blocks: lines.map(t => ({ type: "text", text: t })), tags: (String(text).match(/#[^\s#]{1,30}/g) || []).map(s => s.slice(1)) }; };
// 칸 바로 뒤의 "글에서:" 줄 (한마디 칸은 부모가 3번 칸 전체라 부모에서 찾으면 다른 칸 줄을 지움)
const srcOf = el => el.nextElementSibling?.classList.contains("src") ? el.nextElementSibling : null;
function clearBlogMarks() {
  for (const k of [...BLOG_FIELDS, "lines"]) { const el = $("i_" + k); el.classList.remove("fromblog"); srcOf(el)?.remove(); }
  $("blogConfirmBox").style.display = "none"; $("blogConfirm").checked = false;
  $("blogStatus").textContent = ""; $("blogLinesWrap").innerHTML = ""; blogLines = [];
}
function fillBlogFields(f) {
  BLOG_FIELDS.forEach(k => {
    const el = $("i_" + k), c = f[k];
    srcOf(el)?.remove(); el.classList.remove("fromblog");
    if (!c.value && !c.others.length) { el.value = ""; return; }
    el.value = c.value || ""; // 지난번 다른 가게 정보가 남지 않게
    if (c.value) el.classList.add("fromblog");
    const d = document.createElement("div"); d.className = "src";
    d.innerHTML = (c.value ? `글에서: ${esc(c.from)}` : "글에 없음") + (c.others.length ? `<br>다른 후보: ${c.others.map(o => `<span class="alt">${esc(o)}</span>`).join("")}` : "");
    d.onclick = e => { if (e.target.classList.contains("alt")) { el.value = e.target.textContent; el.classList.add("fromblog"); $("blogConfirmBox").style.display = "block"; } };
    el.after(d);
  });
  if (BLOG_FIELDS.some(k => f[k].value)) { $("blogConfirmBox").style.display = "block"; $("blogConfirm").checked = false; $("moreInfo").open = true; }
}
$("blogTextGo").onclick = () => {
  const text = $("blogText").value.trim();
  if (!text) { $("blogStatus").textContent = "블로그 글을 붙여 넣어 주세요."; return; }
  const f = blogFields(parsePasted(text), KIND); // 사진관은 촬영 종류·가격 줄을 사진관 규칙으로
  fillBlogFields(f);
  blogLines = f.lines || [];
  $("blogLinesWrap").innerHTML = blogLines.length ? `<b>자막으로 쓸 만한 줄</b> <span class="hint">— 체크하면 '자막 더 넣기'에 들어가요 (지금도 맞는 정보만)</span>` +
    blogLines.map((l, i) => `<label style="display:block;font-size:15px;margin:4px 0"><input type="checkbox" data-line="${i}"> ${esc(l)}</label>`).join("") : "";
  const found = BLOG_FIELDS.filter(k => f[k].value).length;
  $("blogStatus").textContent = found ? `✓ ${KIND_UI[KIND].title} ${found}칸을 찾았어요. 아래 노란 칸을 꼭 확인해 주세요. 사진은 1번 칸에 직접 넣어 주세요.` : `글에서 ${KIND_UI[KIND].title}를 찾지 못했어요. 3번 칸에 직접 적어 주세요.`;
};
$("blogLinesWrap").onchange = e => {
  const i = e.target.dataset.line; if (i == null) return;
  const line = blogLines[+i], cur = $("i_lines").value.split("\n").map(s => s.trim()).filter(Boolean);
  $("i_lines").value = (e.target.checked ? [...cur.filter(x => x !== line), line] : cur.filter(x => x !== line)).slice(0, 6).join("\n");
  $("i_lines").classList.toggle("fromblog", $("i_lines").value !== "");
  $("blogConfirmBox").style.display = "block"; $("moreInfo").open = true;
};
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

function setKind(k) {
  KIND = k; const U = KIND_UI[k];
  document.querySelectorAll(".tab[data-kind]").forEach(t => t.classList.toggle("on", t.dataset.kind === k));
  $("infoTitle").textContent = U.title; $("clipHint").innerHTML = U.hint;
  FIELDS.forEach(f => { $("l_" + f).textContent = U[f][0]; $("i_" + f).placeholder = U[f][1]; $("i_" + f).value = ""; });
  $("i_lines").value = "";
  try { const s = JSON.parse(store.get("vifli.info." + k) || "{}"); FIELDS.forEach(f => { if (s[f]) $("i_" + f).value = s[f]; }); if (s.lines) $("i_lines").value = s.lines; } catch {}
  $("i_lines").placeholder = U.lines; drawEmHint(); $("aiNote").style.display = "none";
  clearBlogMarks(); $("blogTextGo").textContent = `글에서 ${U.title} 찾기`; $("blogCard").style.display = k === "food" || k === "studio" ? "" : "none"; // 맛집·사진관 [사용자 2026-11-12 사진관에도 열기]
  $("areaEnBox").style.display = k === "food" ? "" : "none"; $("splitBox").style.display = $("lineBox").style.display = k === "studio" ? "" : "none";
  areaEnEdited = false; $("i_areaEn").value = autoAreaEn();
  chosen = ["auto"]; drawChosen(); drawClips(); clearResults();
  // 다른 탭 곡이 골라져 있으면 뺌 (맛집에 가족사진 곡이 남지 않게)
  if (bgm && !bgm.mine && !(bgm.tabs || []).includes(k)) $("bgmClear").click();
}
/** 결과 칸 비우기 (탭을 바꾸면 이전 영상·검사·썸네일·받기 버튼을 지움) */
function clearResults() {
  results = []; logText = ""; versions = []; $("versions").innerHTML = "";
  $("player").innerHTML = `<div class="empty">만든 영상이 여기에 나와요</div>`;
  for (const id of ["check", "thumbs", "dl"]) $(id).innerHTML = "";
  $("status").textContent = ""; $("bar").style.width = "0%"; $("log").textContent = "";
}
document.querySelectorAll(".tab[data-kind]").forEach(t => t.onclick = () => { if (KIND !== t.dataset.kind && !busy) setKind(t.dataset.kind); });
$("aiTab").onclick = () => { $("aiNote").style.display = "block"; };

// 템플릿: '자동' + 템플릿마다 실제 장면 3장(맛집만 — 사진관 미리보기는 손님 얼굴이라 넣지 않음)
const AUTO = { id: "auto", name: "자동", desc: "영상·정보를 보고 알아서 골라요. 다시 누르면 다른 걸 골라요." };
const tplList = () => [AUTO, ...Object.values(KINDS[KIND].templates).map(t => ({ id: t.id, name: t.name, desc: t.desc || "",
  previews: KIND === "food" ? [1, 2, 3].map(n => `../assets/previews/food/${t.id}_${n}.jpg`) : [] }))];
const tplOf = id => tplList().find(t => t.id === id) || AUTO;
function drawChosen() {
  $("chosen").innerHTML = chosen.map(id => { const t = tplOf(id); return `<div class="chip">${t.previews?.[0] ? `<img src="${t.previews[0]}" onerror="this.remove()">` : '<span style="font-size:26px">✨</span>'}<span>${esc(t.name)}<br><span class="hint" style="font-weight:400">${esc(t.desc)}</span></span></div>`; }).join("");
}
function drawPicker() {
  const multi = $("multi").checked;
  $("pickHint").textContent = multi ? `— 여러 개 고를 수 있어요 (${chosen.length}개 고름)` : "— 하나를 눌러 고르세요";
  $("pgrid").innerHTML = tplList().map(t => `<div class="pcard ${chosen.includes(t.id) ? "on" : ""}" data-id="${t.id}">
    ${t.id === "auto" ? `<div class="auto">자동</div>` : t.previews.length ? `<div class="imgs">${t.previews.map(u => `<img src="${u}" loading="lazy" onerror="this.style.visibility='hidden'">`).join("")}</div>` : ""}
    <b>${esc(t.name)}</b><div class="hint">${esc(t.desc)}</div></div>`).join("");
}
$("openPicker").onclick = () => { drawPicker(); $("picker").classList.add("on"); };
$("pickDone").onclick = () => { $("picker").classList.remove("on"); drawChosen(); };
$("pgrid").onclick = e => {
  const c = e.target.closest(".pcard"); if (!c) return;
  const id = c.dataset.id;
  if ($("multi").checked) { chosen = chosen.includes(id) ? chosen.filter(x => x !== id) : [...chosen, id]; if (!chosen.length) chosen = [id]; drawPicker(); }
  else { chosen = [id]; $("picker").classList.remove("on"); drawChosen(); }
};
$("multi").onchange = () => { if (!$("multi").checked) chosen = chosen.slice(0, 1); drawChosen(); };
// 편집 효과 칸 (기본: 컷 움직임 끔, 글자 튀어나오기, 전환 없음, 효과음 끔)
const opts = (o, def) => Object.entries(o).map(([v, l]) => `<option value="${v}" ${v === def ? "selected" : ""}>${l}</option>`).join("");
$("fx_motion").innerHTML = opts(MOTIONS, "none");
$("fx_photo").innerHTML = opts(PHOTO_MOTIONS, "auto");
$("fx_enter").innerHTML = opts(TEXT.enters, "pop");
$("fx_trans").innerHTML = opts(TRANSITIONS, "none");
$("fx_emph").innerHTML = opts(EMPHASIS, "none");
$("fx_end").innerHTML = opts(END_CARDS, "save");
$("fx_sfx").innerHTML = opts({ off: "끔", ...Object.fromEntries(Object.entries(TEXT_SFX).map(([k, v]) => [k, v.name])) }, "off");
for (const id of ["fx_emph", "fx_end", "fx_motion", "fx_photo", "fx_enter", "fx_trans", "fx_sfx", "fx_split", "fx_line"]) { const v = store.get("vifli." + id); if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v; $(id).addEventListener("change", () => store.set("vifli." + id, $(id).value)); }
$("sfxTry").onclick = e => { e.preventDefault(); const k = $("fx_sfx").value; if (TEXT_SFX[k]) new Audio(`../assets/sfx/${k}.wav`).play(); };
// 영어 지역명: 지역 칸의 마지막 낱말을 자동으로 바꿔 채움 (사장님이 고쳐 쓰면 그대로 둠)
let areaEnEdited = false;
const autoAreaEn = () => romanize($("i_area").value.trim().split(/\s+/).pop() || "");
$("i_areaEn").oninput = () => { areaEnEdited = !!$("i_areaEn").value.trim(); };
$("i_area").addEventListener("input", () => { if (!areaEnEdited) $("i_areaEn").value = autoAreaEn(); });
function drawBeat() { $("fx_beat").disabled = !bgm; $("beatHint").textContent = bgm ? "음악의 박자를 재서 컷 바뀌는 때를 가까운 박자로 옮겨요" : "4번 칸에서 배경음악을 고르면 쓸 수 있어요"; if (!bgm) $("fx_beat").checked = false; }

// 글씨 스타일·강조색은 이 브라우저에 기억
for (const id of ["textStyle", "accent"]) { const v = store.get("vifli." + id); if (v && [...$(id).options].some(o => o.value === v)) $(id).value = v; $(id).addEventListener("change", () => store.set("vifli." + id, $(id).value)); }
$("font").innerHTML = `<option value="template">템플릿대로</option>` + Object.entries(FONTS).map(([id, f]) => `<option value="${id}">${f.label}</option>`).join("");

// 재료 넣기: 넣자마자 이 기기 안에서 살펴봄(하나씩 차례로)
let queue = Promise.resolve();
function addFiles(list) {
  for (const file of list) {
    if (!/^(video|image)\//.test(file.type) && !/\.(mp4|mov|m4v|jpe?g|png|webp|heic|heif)$/i.test(file.name)) continue;
    if (clips.some(c => c.file.name === file.name && c.file.size === file.size)) continue;
    const c = { file, name: file.name, loading: true, fit: "auto", caption: "auto", role: "space" };
    clips.push(c); drawClips();
    queue = queue.then(async () => {
      try { c.m = await openMedia(file); c.thumb = await thumbOf(c.m); drawClips(); c.a = await analyze(c.m, file.name); }
      catch (e) { c.error = e.message; }
      c.loading = false; drawClips();
    });
  }
}
$("pick").onclick = () => $("files").click();
$("files").onchange = () => { addFiles([...$("files").files]); $("files").value = ""; };
const drop = $("drop");
drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); addFiles([...e.dataTransfer.files]); };

function drawClips() {
  // 파일 읽는 진행: "3개 중 2개 읽음"
  const done = clips.filter(c => !c.loading).length;
  $("readProg").innerHTML = clips.length && done < clips.length ? `⏳ 파일 읽는 중 — <b>${clips.length}개 중 ${done}개 읽음</b>` : clips.length ? `✓ ${clips.length}개 모두 읽음` : "";
  $("clips").innerHTML = clips.map((c, i) => `<div class="clip">
    ${c.thumb ? `<img src="${c.thumb}">` : `<img>`}
    <div><div class="nm">${i + 1}. ${esc(c.name)}</div>
      <div class="meta">${c.error ? "⚠ " + esc(c.error) : !c.m ? "여는 중…" : (c.m.kind === "photo" ? "사진" : `영상 ${c.m.duration.toFixed(1)}초`) + (c.m.width > c.m.height ? '<span class="badge">가로</span>' : '<span class="badge">세로</span>') + (c.loading ? " · 살펴보는 중…" : "")}</div>
      ${c.m ? `<div class="row">
        ${c.m.kind === "video" ? `<span class="star ${c.hero ? "on" : ""}" data-hero="${i}">★ 첫 장면</span>` : ""}
        ${KIND === "studio" ? `<label style="margin:0">${c.m.kind === "video" ? "이 장면은" : "이 사진은"} <select data-role="${i}">${[["space", "공간·촬영 현장"], ["result", "결과 사진"], ["before", "보정 전"], ["after", "보정 후"]].map(([v, l]) => `<option value="${v}" ${c.role === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        <label style="margin:0">이 장면 글자 <select data-cap="${i}">
          ${[["auto", "자동"], ["none", "글자 없음"], ["name", KIND_UI[KIND].nameCap], ["menu", KIND_UI[KIND].menuCap], ["price", "가격"], ["loc", "위치"], ["hook", "한마디"]].map(([v, l]) => `<option value="${v}" ${c.caption === v ? "selected" : ""}>${l}</option>`).join("")}
        </select></label>
        ${c.m.kind === "video" ? `<label style="margin:0">속도 <select data-speed="${i}">${[["0.5", "0.5배"], ["1", "1배"], ["1.5", "1.5배"]].map(([v, l]) => `<option value="${v}" ${String(c.speed || 1) === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        <label style="margin:0">스티커 <select data-st="${i}">${Object.entries(STICKERS).map(([v, l]) => `<option value="${v}" ${(c.sticker?.type || "none") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${c.sticker?.type && c.sticker.type !== "none" ? `<label style="margin:0">위치 <select data-stpos="${i}">${Object.entries(STICKER_POS_NAMES).map(([v, l]) => `<option value="${v}" ${(c.sticker.pos || "tr") === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>` : ""}
        ${c.m.width > c.m.height ? `<label style="margin:0">가로 넣기 <select data-fit="${i}">
          <option value="auto" ${c.fit === "auto" ? "selected" : ""}>템플릿대로</option>
          <option value="fill" ${c.fit === "fill" ? "selected" : ""}>잘라서 채우기</option>
          <option value="band" ${c.fit === "band" ? "selected" : ""}>가로 그대로 + 위아래 바탕</option></select></label>` : ""}
      </div>` : ""}</div>
    <div class="ctl"><button data-mv="${i}" data-d="-1" title="위로">▲</button><button data-mv="${i}" data-d="1" title="아래로">▼</button><button data-del="${i}" title="빼기">✕</button></div>
  </div>`).join("");
}
$("clips").onclick = e => {
  const t = e.target;
  if (t.dataset.hero != null) { const i = +t.dataset.hero, on = !clips[i].hero; clips.forEach(c => c.hero = false); clips[i].hero = on; }
  else if (t.dataset.mv != null) { const i = +t.dataset.mv, j = i + +t.dataset.d; if (j < 0 || j >= clips.length) return; [clips[i], clips[j]] = [clips[j], clips[i]]; }
  else if (t.dataset.del != null) clips.splice(+t.dataset.del, 1);
  else return;
  drawClips();
};
$("clips").onchange = e => {
  const d = e.target.dataset;
  if (d.fit != null) clips[+d.fit].fit = e.target.value;
  if (d.cap != null) clips[+d.cap].caption = e.target.value;
  if (d.role != null) clips[+d.role].role = e.target.value;
  if (d.speed != null) clips[+d.speed].speed = +e.target.value;
  if (d.st != null) { const c = clips[+d.st]; c.sticker = { type: e.target.value, pos: c.sticker?.pos || "tr" }; drawClips(); }
  if (d.stpos != null) clips[+d.stpos].sticker.pos = e.target.value;
};
$("i_vol").oninput = () => $("volv").textContent = $("i_vol").value + "%";

// 배경음악: 사이트에 있는 곡(바로두 음원·출처 표시 곡) + 내 음악 파일
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const secOf = v => { const m = /^(\d+):(\d{1,2})$/.exec(String(v).trim()); return m ? +m[1] * 60 + +m[2] : Math.max(0, +v || 0); };
const player = new Audio();
let SITE = null, TRACKS = [], CATALOG = null;
async function loadTracks() {
  if (!SITE) {
    try { SITE = ((await (await fetch("./music/manifest.json")).json()).tracks || []).filter(t => t.license).map(t => ({ ...t, url: "./music/" + encodeURIComponent(t.file) })); }
    catch { SITE = []; }
  }
  // 곡 목록(기본 곡 + 추가 곡 받기): 추가 곡은 파일이 사이트에 없고 주소만 있음 → [받기]로 내 음악 폴더에 저장
  if (!CATALOG) { try { CATALOG = (await (await fetch("./music/catalog.json")).json()).tracks || []; } catch { CATALOG = []; } setCatalog(CATALOG); }
  TRACKS = [...SITE, ...localTracks().filter(t => !(t.catalogId && SITE.some(s => s.catalogId === t.catalogId)))]; // 기본 곡과 같은 파일이 폴더에 있으면 기본 곡만
  return TRACKS;
}
const LICENSE_UI = { CC0: ["CC0 · 출처 표시 없어도 됨", "free"], "CC-BY-4.0": ["CC BY · 영상 설명에 출처 표기 필요", "need"], OWN: ["바로두 자체 제작(소유)", "own"] };
// 곡 목록 [사용자 2026-11-03]: 용도 탭(맛집/사진관/AI, 지금 고른 용도가 먼저) + 분위기 필터
//  곡마다 이름 · 만든 사람 · 길이 · 라이선스 · 상태(기본 / 받음 ✓ / 안 받음). 안 받은 곡은 [받기] → 내 음악 폴더에 저장
const MOODS = ["전체", "신나는", "감성", "잔잔한", "정보형"];
const KIND_USE = { food: "맛집", studio: "사진관" }, USES = ["맛집", "사진관", "AI"];
let mood = "전체", useTab = null, useTabKind = null;
const dl = {}; // 받는 중·실패 표시 { catalogId: "받는 중" | "실패: …" }
const inUse = (t, u) => (t.tabs || ["food", "studio"]).includes(USE_TABS[u][0]);
const STATUS = { base: ["기본", "free"], got: ["받음 ✓", "own"], todo: ["안 받음", "need"], mine: ["내 곡", "own"], file: ["내 파일", "own"] };
function musicRow(t, st) {
  const c = st === "todo" ? t : null, id = c ? "" : t.id, playing = !c && player.dataset.id === t.id && !player.paused;
  const lic = c ? c.license : t.fromCatalog ? t.licenseName : t.local ? (t.licenseMemo ? t.license : "") : t.mine ? "" : (LICENSE_UI[t.license] || [t.licenseName || t.license])[0];
  const licCls = c || t.fromCatalog ? "free" : t.local && !t.licenseMemo ? "need" : (LICENSE_UI[t.license] || ["", "free"])[1];
  const who = c ? c.artist : t.artist || t.composer, dur = c ? c.duration : t.duration, m = c ? c.mood : t.mood;
  const state = c && dl[c.id] ? `<span class="mbadge ${/^실패/.test(dl[c.id]) ? "need" : ""}">${esc(dl[c.id])}</span>` : `<span class="mbadge ${STATUS[st][1]}">${STATUS[st][0]}</span>`;
  return `<div class="mrow ${!c && bgm?.id === t.id ? "on" : ""}">
    <button class="play" ${c ? `disabled title="받은 뒤에 들을 수 있어요" style="opacity:.3"` : `data-play="${id}"`}>${playing ? "❚❚" : "▶"}</button>
    <div><div class="t">${esc(t.title)} ${state} ${m ? `<span class="mbadge">${esc(m)}${!c && t.moodGuessed ? " (추정)" : ""}</span>` : ""} ${lic ? `<span class="mbadge ${licCls}">${esc(lic)}</span>` : st === "mine" ? '<span class="mbadge need">라이선스 확인 필요</span>' : ""}</div>
      <div class="s">${[who, dur ? mmss(dur) + (t.fullDuration ? ` (원곡 ${mmss(t.fullDuration)} 중 75초)` : "") : "", !c && t.bpm ? t.bpm + " BPM" : "", !c && !t.local ? t.source : c ? c.source : ""].filter(Boolean).map(esc).join(" · ")} ${(c || t).page ? `· <a href="${(c || t).page}" target="_blank" rel="noopener">출처</a>` : ""}
        ${st === "mine" ? `· 분위기 <select data-mood="${esc(t.key)}" style="font-size:12px">${MOODS.slice(1).map(x => `<option ${t.mood === x ? "selected" : ""}>${x}</option>`).join("")}</select> · 라이선스 메모 <select data-lic="${esc(t.key)}" style="font-size:12px">${Object.entries(LICENSE_MEMOS).map(([v, l]) => `<option value="${v}" ${(t.licenseMemo || "") === v ? "selected" : ""}>${l}</option>`).join("")}</select>` : ""}</div></div>
    ${c ? `<button class="btn light" data-get="${c.id}" ${dl[c.id] === "받는 중" ? "disabled" : ""}>${dl[c.id] === "받는 중" ? "받는 중…" : "받기"}</button>` : `<button class="btn" data-use="${t.id}">${bgm?.id === t.id ? "✓ 고름" : "고르기"}</button>`}</div>`;
}
async function drawMusic() {
  const all = await loadTracks(), cur = KIND_USE[KIND] || "맛집";
  if (useTabKind !== KIND) { useTab = cur; useTabKind = KIND; } // 용도를 바꾸면 그 용도 탭부터
  const order = [cur, ...USES.filter(u => u !== cur)];
  $("uses").innerHTML = order.map(u => `<button class="btn ${u === useTab ? "" : "light"}" data-usetab="${u}" style="padding:5px 14px">${u === "맛집" ? "🍜" : u === "사진관" ? "📷" : "🎙"} ${u}${u === cur ? " (지금 용도)" : ""}</button>`).join("");
  const got = new Set(all.filter(t => t.catalogId).map(t => t.catalogId));
  const have = all.filter(t => !(t.local && !t.fromCatalog) && inUse(t, useTab));
  const todo = (CATALOG || []).filter(c => !c.bundled && c.use === useTab && !got.has(c.id));
  const mine = all.filter(t => t.local && !t.fromCatalog);
  const okMood = x => mood === "전체" || x.mood === mood;
  $("moods").innerHTML = MOODS.map(m => `<button class="btn ${m === mood ? "" : "light"}" data-mood="${m}" style="padding:5px 12px;font-size:14px">${m}${m === "전체" ? "" : ` (${[...have, ...todo].filter(t => t.mood === m).length})`}</button>`).join("");
  const rows = [...(bgm?.mine && !bgm.local ? [musicRow(bgm, "file")] : []),
    ...have.filter(okMood).map(t => musicRow(t, t.fromCatalog ? "got" : "base")),
    ...todo.filter(okMood).map(c => musicRow(c, "todo"))];
  const mineRows = mine.filter(okMood).map(t => musicRow(t, "mine"));
  $("getAll").textContent = `⬇ ${useTab} 곡 모두 받기 (${todo.length}곡)`; $("getAll").disabled = !todo.length || bulkBusy;
  $("mlist").innerHTML = (rows.length ? rows.join("") : `<div class="empty" style="padding:24px">${mood === "전체" ? `'${useTab}' 곡이 없어요.` : `'${esc(useTab)}' · '${esc(mood)}' 곡이 없어요.`}</div>`)
    + (mineRows.length ? `<h3 style="margin:16px 0 0;font-size:15px">내 곡 (음악 폴더 · 넣은 파일)</h3>${mineRows.join("")}` : "");
}
// [받기]: 곡 목록의 mp3 주소(files.freemusicarchive.org)에서 받아 내 음악 폴더에 saveAs 이름으로 저장 → 다시 읽어서 ▶ 켜짐
async function getCatalogTrack(c) {
  if (!canPickFolder()) { $("dlStatus").textContent = "이 브라우저는 음악 폴더에 저장을 못 해요 — 크롬이나 엣지에서 열어 주세요"; return false; }
  if (!(await folderInfo())) { $("dlStatus").textContent = "먼저 위의 [📁 음악 폴더 연결]을 눌러 곡을 저장할 폴더를 골라 주세요"; $("connectFolder").focus(); return false; }
  dl[c.id] = "받는 중"; drawMusic();
  try {
    if (new URL(c.mp3).host !== "files.freemusicarchive.org") throw new Error("곡 목록에 없는 주소");
    const r = await fetch(c.mp3); if (!r.ok) throw new Error("HTTP " + r.status);
    const s = await saveToFolder(c.saveAs, await r.blob(), myProg);
    if (s.noPermission) throw new Error("폴더에 저장할 허락이 없어요");
    delete dl[c.id];
  } catch (e) { dl[c.id] = "실패: " + (e.message || e); }
  await loadTracks(); drawMusic();
  return !dl[c.id];
}
let bulkBusy = false;
$("getAll").onclick = async () => {
  const got = new Set(TRACKS.filter(t => t.catalogId).map(t => t.catalogId));
  const list = (CATALOG || []).filter(c => !c.bundled && c.use === useTab && !got.has(c.id));
  if (!list.length) return;
  if (!(await folderInfo())) { $("dlStatus").textContent = "먼저 위의 [📁 음악 폴더 연결]을 눌러 곡을 저장할 폴더를 골라 주세요"; return; }
  bulkBusy = true; const fails = [];
  for (let i = 0; i < list.length; i++) {
    $("dlStatus").textContent = `받는 중 ${i + 1}/${list.length} — ${list[i].title}`;
    if (!(await getCatalogTrack(list[i]))) fails.push(list[i]);
  }
  bulkBusy = false;
  $("dlStatus").textContent = `${list.length - fails.length}/${list.length}곡 받음` + (fails.length ? ` · 실패 ${fails.length}곡` : "");
  $("dlFails").innerHTML = fails.length ? "받지 못한 곡: " + fails.map(c => `<b>${esc(c.title)}</b> (${esc(dl[c.id] || "")})`).join(", ") + " — 곡마다 [받기]로 다시 해 보세요" : "";
  drawMusic();
};
$("uses").onclick = e => { const u = e.target.closest("[data-usetab]")?.dataset.usetab; if (u) { useTab = u; drawMusic(); } };
// 다시 찾기 · 앱 창으로 돌아올 때: 음악 폴더를 다시 읽음 (폴더에 직접 넣은 곡이 자동으로 들어옴)
$("rescanFolder").onclick = async () => { try { const r = await rescan(myProg, true); if (r.none) $("myMusicStatus").textContent = "연결한 음악 폴더가 없어요 — [📁 음악 폴더 연결]을 눌러 주세요"; } catch (e) { $("myMusicStatus").textContent = "⚠ " + e.message; } };
let focusScan = 0;
window.addEventListener("focus", () => { const now = Date.now(); if (now - focusScan < 1500) return; focusScan = now; rescan(myProg).catch(() => {}); });
// 파일 끌어다 놓기: 음악 폴더가 연결돼 있으면 그 폴더에 복사(다음에도 남음), 아니면 이번에만
$("musicBox").addEventListener("dragover", e => { e.preventDefault(); $("dropMusic").classList.add("on"); });
$("musicBox").addEventListener("dragleave", e => { if (e.target === $("musicBox")) $("dropMusic").classList.remove("on"); });
$("musicBox").addEventListener("drop", async e => {
  e.preventDefault(); $("dropMusic").classList.remove("on");
  const fs = [...e.dataTransfer.files].filter(f => /\.(mp3|m4a|aac|wav|ogg|flac)$/i.test(f.name)); if (!fs.length) return;
  if (await folderInfo()) { for (const f of fs) { const s = await saveToFolder(f.name, f, myProg); if (s.noPermission) { await addMyFiles(fs, myProg); break; } } }
  else await addMyFiles(fs, myProg);
});
$("mlist").onchange = async e => {
  const d = e.target.dataset;
  if (d.lic != null) await setMeta(d.lic, { license: e.target.value });
  else if (d.mood != null) await setMeta(d.mood, { mood: e.target.value });
  else return;
  await loadTracks(); drawMusic();
};
// 내 음악 폴더: 연결 · 다시 열기 · 여러 파일 넣기
const myProg = (i, n, name) => { $("myMusicStatus").textContent = name ? `곡 분석 중 ${i + 1}/${n} — ${name}` : `내 곡 ${localTracks().length}개`; };
onLocalChange(async () => { await loadTracks(); if ($("musicBox").classList.contains("on")) drawMusic(); });
if (!canPickFolder()) { $("connectFolder").style.display = "none"; $("myMusicStatus").textContent = "이 브라우저는 폴더 연결을 못 해요 — '여러 파일 넣기'를 써 주세요"; }
$("connectFolder").onclick = async () => { try { await connectFolder(myProg); $("reconnectFolder").style.display = "none"; } catch (e) { if (e.name !== "AbortError") $("myMusicStatus").textContent = "⚠ " + e.message; } };
$("reconnectFolder").onclick = async () => { try { const r = await restoreFolder(myProg, true); if (r.tracks) $("reconnectFolder").style.display = "none"; } catch (e) { $("myMusicStatus").textContent = "⚠ " + e.message; } };
$("myFilesBtn").onclick = () => $("myFiles").click();
$("myFiles").onchange = async () => { const fs = [...$("myFiles").files]; $("myFiles").value = ""; await addMyFiles(fs, myProg); };
// 앱을 열 때: 연결해 둔 폴더가 있으면 자동으로 읽음 (브라우저가 다시 허락을 물으면 버튼 한 번)
setTimeout(async () => { try { const r = await restoreFolder(myProg); if (r.needsClick) { $("reconnectFolder").style.display = ""; $("reconnectFolder").textContent = `↻ '${r.name}' 폴더 다시 열기`; } } catch {} }, 1500);
$("moods").onclick = e => { const m = e.target.dataset.mood; if (m) { mood = m; drawMusic(); } };
const findTrack = id => TRACKS.find(t => t.id === id) || (bgm?.id === id ? bgm : null);
$("bgmPick").onclick = async () => { await drawMusic(); $("musicBox").classList.add("on"); };
$("musicClose").onclick = () => { player.pause(); $("musicBox").classList.remove("on"); };
$("mlist").onclick = async e => {
  const d = e.target.dataset;
  if (d.play) {
    const t = findTrack(d.play);
    if (player.dataset.id === t.id && !player.paused) player.pause();
    else { if (player.dataset.id !== t.id) { player.src = t.url; player.dataset.id = t.id; } player.play(); }
    player.onpause = player.onplay = drawMusic; drawMusic();
  } else if (d.use) useTrack(findTrack(d.use));
  else if (d.get) { const c = (CATALOG || []).find(x => x.id === d.get); if (c) getCatalogTrack(c); }
};
function useTrack(t) {
  bgm = t;
  $("bgmName").textContent = `${t.title}${t.duration ? ` (${mmss(t.duration)})` : ""}`; $("bgmClear").style.display = "inline";
  $("bgmSet").style.display = "block"; $("bgmStart").value = "0:00";
  $("bgmCreditBox").style.display = t.attribution ? "block" : "none";
  player.pause(); $("musicBox").classList.remove("on"); drawBeat();
}
$("ownMusicBtn").onclick = () => $("ownMusic").click();
$("ownMusic").onchange = () => {
  const f = $("ownMusic").files[0]; if (!f) return;
  const a = new Audio(URL.createObjectURL(f));
  const t = { id: "mine:" + f.name, title: f.name.replace(/\.\w+$/, ""), file: f, url: a.src, mine: true, own: true, source: "사용자가 넣은 음악 파일", license: "사용자가 직접 확인한 상업용 음원" };
  a.onloadedmetadata = () => { t.duration = a.duration; if (bgm === t) useTrack(t); };
  useTrack(t); $("ownMusic").value = "";
};
$("bgmClear").onclick = e => { e.preventDefault(); bgm = null; setTimeout(drawBeat); $("bgmName").textContent = "없음"; $("bgmClear").style.display = "none"; $("bgmSet").style.display = "none"; player.pause(); };
$("bgmVol").oninput = () => { $("bgmVolV").textContent = $("bgmVol").value + "%"; };
$("bgmTry").onclick = () => {
  if (!bgm) return;
  if (player.dataset.id === bgm.id && !player.paused) { player.pause(); $("bgmTry").textContent = "▶ 여기부터 듣기"; return; }
  if (player.dataset.id !== bgm.id) { player.src = bgm.url; player.dataset.id = bgm.id; }
  player.currentTime = secOf($("bgmStart").value); player.play(); $("bgmTry").textContent = "❚❚ 멈춤";
};
$("bgmCredit").onclick = async () => { await navigator.clipboard.writeText(bgm.credit || ""); $("bgmCredit").textContent = "✓ 복사됨"; setTimeout(() => $("bgmCredit").textContent = "📋 출처 문구 복사", 1500); };

// 만들기
let logText = "", busy = false;
const st = $("status");
function log(m, r) {
  if (r != null) $("bar").style.width = Math.round(r * 100) + "%";
  st.style.color = ""; st.textContent = m;
  const line = `[${new Date().toLocaleTimeString()}] ${m}`; logText += line + "\n"; $("log").textContent += line + "\n"; $("log").scrollTop = 1e9;
}
function save(name, blob) { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
let results = [];
function show(r) {
  $("player").innerHTML = `<video src="${URL.createObjectURL(r.video)}" controls autoplay playsinline></video>`;
  const c = r.check;
  $("check").innerHTML = `길이 <b>${c.duration}초</b> · 컷 <b>${c.plannedShots}개</b> · ${c.lufs != null && c.lufs < -60 ? '소리 <b>없음</b> <span class="bad">사진만 넣었으면 직접 고치기 → C칸에서 배경음악을 골라 주세요</span>' : `소리 <b>${c.lufs} LUFS</b> ${c.lufsOk ? '<span class="ok">✓</span>' : '<span class="bad">확인 필요</span>'}`}<br>
    자막 가장 아래 ${c.textBottomPx ?? "-"}px / 금지선 ${c.bottomFifthFrom}px ${c.bottomFifthOk ? '<span class="ok">✓ 아래 1/5 비움</span>' : '<span class="bad">침범!</span>'}<br>
    자막 가장 위 ${c.textTopPx ?? "-"}px / 금지선 ${c.topFrom}px ${c.topOk ? '<span class="ok">✓ 위 15% 비움</span>' : '<span class="bad">침범!</span>'}<br>
    글자 크기 ${c.captionMinPx == null ? "장면 자막 없음" : `장면 자막 가장 작은 것 ${c.captionMinPx}px`} ${c.captionSizeOk ? '<span class="ok">✓ OK</span>' : `<span class="bad">작음 (${c.captionWarnBelow}px 미만)</span>`}${c.firstTitle ? ` · 첫 화면 제목 ${c.firstTitle.sizePx}px, 0~${c.firstTitle.end}초${c.firstTitle.sizePx < 120 ? ' <span class="hint">(한마디가 길어 줄였어요 — 한 줄 10자 안쪽으로 쓰면 120px 넘게 나와요)</span>' : ""}` : ""}<br>
    ${c.stickersOk === false ? '<span class="bad">스티커가 금지 구역에 걸려요</span><br>' : ""}${c.stickerOverText ? `<span class="bad">스티커가 자막을 가리는 장면 ${c.stickerOverText}곳 — 스티커 위치를 바꿔 보세요</span><br>` : ""}${c.effects ? `<span class="hint">효과: 컷 움직임 ${MOTIONS[c.effects.motion] || "끔"} · 사진 컷 ${PHOTO_MOTIONS[c.effects.photoMotion] || "끔"} · 글자 ${TEXT.enters[c.effects.enter] || ""} · 전환 ${TRANSITIONS[c.effects.transition] || "없음"} · 효과음 ${TEXT_SFX[c.effects.textSfx]?.name || "끔"}${c.effects.emphasis?.length ? ` · 강조 ${c.effects.emphasis.map(k => EMPHASIS[k]).join(", ")}` : ""}${c.effects.infoGfx?.length ? ` · 정보 그래픽 ${c.effects.infoGfx.join(", ")}` : ""} · 끝카드 ${END_CARDS[c.effects.endCard] || c.effects.endCard}${c.effects.beat ? ` · 박자 ${c.effects.beat.bpm} BPM, 박자 위 컷 ${c.effects.beat.cutsOnBeat}/${c.effects.beat.cuts}` : ""}${c.effects.duck ? " · 원래 소리 날 때 음악 줄임" : ""}${c.effects.stickers ? ` · 스티커 ${c.effects.stickers}개` : ""}</span><br>` : ""}
    원본 파일 <span class="ok">✓ 그대로</span> <span class="hint">(읽기만 함)</span>` +
    (results.length > 1 ? `<div class="results"><b>만든 영상 ${results.length}개</b> (눌러서 보기)` + results.map((x, k) => `<a href="#" data-k="${k}">▶ ${esc(x.name)} — ${x.check.duration}초 · ${x.check.lufs} LUFS ${x.check.bottomFifthOk && x.check.topOk && x.check.captionSizeOk ? "✓" : "⚠"}</a>`).join("") + "</div>" : "");
  $("thumbs").innerHTML = r.thumbs.map(t => `<img src="${URL.createObjectURL(t.blob)}" title="${esc(t.name)}">`).join("");
  $("dl").innerHTML = `<button class="btn" data-dl="video">⬇ 영상 받기</button><button class="btn light" data-dl="thumbs">⬇ 썸네일 3장</button><button class="btn light" data-dl="cap">⬇ 장면 6장</button><button class="btn light" data-dl="credit">⬇ 출처 기록</button>`;
  $("dl").onclick = e => {
    const k = e.target.dataset.dl; if (!k) return;
    if (k === "video") save(r.name + ".mp4", r.video);
    if (k === "thumbs") r.thumbs.forEach((t, i) => setTimeout(() => save(t.name, t.blob), i * 400));
    if (k === "cap") save(r.captures.name, r.captures.blob);
    if (k === "credit") save(r.credits.name, new Blob([r.credits.text], { type: "text/plain;charset=utf-8" }));
  };
}
$("check").onclick = e => { const a = e.target.closest("a[data-k]"); if (!a) return; e.preventDefault(); show(results[+a.dataset.k]); };

/** 입력한 정보 모으기 (가게 이름도 선택 — 안 적은 칸은 자막에 안 나옴) + 재료 확인 */
function gather() {
  const info = Object.fromEntries(FIELDS.map(k => [k, $("i_" + k).value.trim()]));
  info.lines = $("i_lines").value;
  store.set("vifli.info." + KIND, JSON.stringify(info));
  info.areaEn = KIND === "food" && $("fx_areaEn").checked ? $("i_areaEn").value.trim() : "";
  if ($("blogConfirmBox").style.display === "block" && !$("blogConfirm").checked) throw new Error("3번 칸 아래 '노란 칸이 지금도 맞는지 확인했어요'에 체크해 주세요. 블로그 글은 예전 정보일 수 있어요.");
  if (!clips.length) throw new Error("1번 칸에 찍은 영상이나 사진을 넣어 주세요.");
  if (clips.some(c => c.loading)) throw new Error("재료를 아직 살펴보는 중이에요. 잠깐만 기다려 주세요.");
  const use = clips.filter(c => !c.error && c.a);
  if (!use.length) throw new Error("열 수 있는 영상·사진이 없어요.");
  return { info, use, jobClips: use.map(c => ({ m: c.m, a: c.a, hero: c.hero, fit: c.fit, caption: c.caption, role: c.role, speed: c.speed, sticker: c.sticker })) };
}

$("make").onclick = async () => {
  if (busy) return;
  st.style.color = "";
  try {
    const { info, jobClips } = gather();
    busy = true; $("auto").disabled = true; $("versions").innerHTML = ""; $("make").disabled = true; logText = ""; $("log").textContent = ""; $("check").innerHTML = ""; $("thumbs").innerHTML = ""; $("dl").innerHTML = ""; results = [];
    // 내 파일은 그대로, 사이트에 있는 곡은 받아서 (bgm.file 이 사이트 곡에서는 경로 글자라서 구분)
    const bgmJob = bgm ? { file: bgm.mine ? bgm.file : await (await fetch(bgm.url)).blob(), name: bgm.mine ? bgm.file.name : bgm.file.split("/").pop(), volume: +$("bgmVol").value / 100, beats: null,
      start: secOf($("bgmStart").value), fade: Math.max(0, +$("bgmFade").value || 0), source: bgm.source + ((bgm.licenseName || bgm.license) && (bgm.licenseName || bgm.license) !== bgm.source ? ` (${bgm.licenseName || bgm.license})` : "") + (bgm.page ? " " + bgm.page : ""), credit: bgm.attribution ? bgm.credit : "" } : null;
    for (let i = 0; i < chosen.length; i++) {
      const tname = tplOf(chosen[i]).name, pre = chosen.length > 1 ? `[${i + 1}/${chosen.length} ${tname}] ` : "";
      const r = await makeVideo({ kind: KIND, clips: jobClips, shot: $("fx_shot").value, duck: $("fx_duck").checked,
        emphasis: $("fx_emph").value, endCard: $("fx_end").value, infoGfx: { price: $("fx_price").checked, count: $("fx_count").checked, pin: $("fx_pin").checked, checklist: $("fx_check").checked },
        motion: $("fx_motion").value, photoMotion: $("fx_photo").value, enter: $("fx_enter").value, transition: $("fx_trans").value, textSfx: $("fx_sfx").value, beatSync: $("fx_beat").checked, splitCount: +$("fx_split").value, linePos: $("fx_line").value,
        info, template: chosen[i], font: $("font").value, textStyle: $("textStyle").value, accent: $("accent").value, origVolume: +$("i_vol").value / 100, bgm: bgmJob },
        (m, p) => log(pre + m, (i + (p ?? 0)) / chosen.length));
      results.push(r); show(r);
    }
    const r = results[results.length - 1];
    st.textContent = `완성! ${r.name}.mp4 · ${r.seconds}초 걸림 — '영상 받기'를 눌러 저장하세요`;
  } catch (e) { st.textContent = "⚠ " + e.message.split("\n")[0]; st.style.color = "var(--warn)"; if (busy) log("오류: " + e.message); console.error(e); }
  busy = false; $("make").disabled = false; $("auto").disabled = false;
};

// ---- 자동으로 만들기: 같은 재료로 3가지(신나는·감성·정보형)를 만들어 나란히 ----
let versions = [];
function drawVersions() {
  const ids = versions.filter(x => x.bgm).map(x => x.bgm.id), sameSong = ids.length > 1 && new Set(ids).size < ids.length;
  $("versions").innerHTML = !versions.length ? "" : (sameSong ? `<div class="note" style="margin-bottom:8px">🎵 음악 폴더를 연결하면 버전마다 다른 곡이 들어가요 — 직접 고치기 → C칸 '음악 고르기'에서 <b>📁 음악 폴더 연결</b></div>` : "") + `<div class="vgrid">${["excited", "emotional", "info"].map(v => {
    const x = versions.find(y => y.version === v);
    if (!x) return `<div class="vcard"><b>${VERSIONS[v].label}</b><div class="empty" style="padding:40px 0">만드는 중…</div></div>`;
    const c = x.result.check, b = c.effects?.beat;
    return `<div class="vcard ${x.recommended ? "rec" : ""}"><b>${x.label}</b> ${x.recommended ? '<span class="mbadge own">추천</span>' : ""}
      <video src="${x.url}" controls playsinline muted></video>
      <div>${c.duration}초 · ${c.lufs < -60 ? "소리 없음" : c.lufs + " LUFS"}<br>${esc(x.result.templateName)}${x.bgm ? ` · 🎵 ${esc(x.bgm.title)}${x.bgm.local && !/Pixabay|Mixkit|CC0|기타/.test(x.bgm.license || "") ? ' <span class="mbadge need">라이선스 확인 필요</span>' : ""}${x.bgm.credit ? ` <a href="#" data-vcredit="${v}" class="hint">📋 출처 문구 복사(영상 설명에 표기 필요)</a>` : ""}` : " · 음악 없음"}<br>${b ? `박자 위 컷 ${b.cutsOnBeat}/${b.cuts}` : "박자 맞춤 안 함"}</div>
      <button class="btn" data-vsave="${v}">⬇ 이 버전 저장</button>
      <button class="btn light" data-vshow="${v}">크게 보기</button>
      <button class="btn light" data-vedit="${v}">✎ 이 버전 직접 고치기</button></div>`; }).join("")}</div>`;
}
$("versions").onclick = e => {
  const d = e.target.dataset, v = d.vsave || d.vshow || d.vedit || d.vcredit; if (!v) return;
  const x = versions.find(y => y.version === v); if (!x) return;
  if (d.vcredit) { e.preventDefault(); navigator.clipboard.writeText(x.bgm.credit).then(() => { e.target.textContent = "✓ 복사됨"; }); return; }
  if (d.vsave) { save(x.result.name + ".mp4", x.result.video); setTimeout(() => save(x.result.credits.name, new Blob([x.result.credits.text], { type: "text/plain;charset=utf-8" })), 400); }
  if (d.vshow) { results = [x.result]; show(x.result); }
  if (d.vedit) fillManual(x);
};
/** '이 버전 직접 고치기': 그 버전을 만든 설정을 '직접 고치기' 칸에 그대로 채움 */
async function fillManual(x) {
  const s = x.settings;
  chosen = [s.template]; $("multi").checked = false; drawChosen();
  const setv = (id, v) => { if (v != null && [...$(id).options].some(o => o.value === String(v))) { $(id).value = String(v); $(id).dispatchEvent(new Event("change")); } };
  setv("font", s.font); setv("textStyle", s.textStyle); setv("accent", s.accent);
  setv("fx_emph", s.emphasis); setv("fx_end", s.endCard);
  $("fx_price").checked = !!s.infoGfx?.price; $("fx_count").checked = !!s.infoGfx?.count; $("fx_pin").checked = !!s.infoGfx?.pin; $("fx_check").checked = !!s.infoGfx?.checklist;
  setv("fx_motion", s.motion); setv("fx_photo", s.photoMotion); setv("fx_enter", s.enter); setv("fx_trans", s.transition); setv("fx_sfx", s.textSfx); setv("fx_shot", s.shot);
  if (x.bgm) {
    await loadTracks(); const t = TRACKS.find(y => y.id === x.bgm.id);
    if (t) { useTrack(t); $("bgmStart").value = mmss(x.bgm.start); $("bgmVol").value = Math.round(x.bgm.volume * 100); $("bgmVolV").textContent = $("bgmVol").value + "%"; }
  } else if (bgm) $("bgmClear").click();
  drawBeat(); $("fx_beat").checked = !!(x.bgm && s.beatSync); $("fx_duck").checked = !!s.duck;
  results = [x.result]; show(x.result);
  $("manual").open = true; $("manual").scrollIntoView({ behavior: "smooth", block: "start" });
  st.style.color = ""; st.textContent = `'${x.label}' 버전 설정을 '직접 고치기'에 채웠어요 — 바꾼 뒤 '이 설정으로 만들기'를 누르세요`;
}
$("auto").onclick = async () => {
  if (busy) return;
  st.style.color = "";
  try {
    const { info, jobClips } = gather();
    busy = true; $("auto").disabled = $("make").disabled = true; logText = ""; $("log").textContent = ""; $("check").innerHTML = ""; $("thumbs").innerHTML = ""; $("dl").innerHTML = ""; results = [];
    $("player").innerHTML = ""; versions = []; drawVersions();
    $("versions").innerHTML = `<div class="vgrid">${["excited", "emotional", "info"].map(v => `<div class="vcard"><b>${VERSIONS[v].label}</b><div class="empty" style="padding:40px 0">기다리는 중</div></div>`).join("")}</div>`;
    const t0 = performance.now();
    const made = await autoMake({ kind: KIND, clips: jobClips, info, tracks: await loadTracks(), recent: recentMusic(), fetchTrack: async t => (await fetch(t.url)).blob(), log,
      onVersion: x => { x.url = URL.createObjectURL(x.result.video); versions.push(x); drawVersions(); } });
    markUsed([...new Set(made.filter(x => x.bgm).map(x => x.bgm.id))]);
    st.textContent = `완성! 3가지 버전 · ${Math.round((performance.now() - t0) / 1000)}초 걸림 — 마음에 드는 버전의 '저장'을 누르세요`;
  } catch (e) { st.textContent = "⚠ " + e.message.split("\n")[0]; st.style.color = "var(--warn)"; if (busy) log("오류: " + e.message); console.error(e); }
  busy = false; $("make").disabled = false; $("auto").disabled = false;
};
$("copyLog").onclick = async () => { await navigator.clipboard.writeText(logText || "(기록 없음)"); $("copyLog").textContent = "✓ 복사됨"; setTimeout(() => $("copyLog").textContent = "📋 기록 복사", 1500); };

setKind("food"); drawBeat();
// 부품(ffmpeg·글꼴)을 미리 받아 둠 — 처음 만들기를 빠르게
if (!lacks.length) setTimeout(() => prepare().catch(() => {}), 500);
