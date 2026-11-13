// 블로그 글 줄 → 가게 정보 '후보'. 글에 적힌 말만 옮기고 새 말을 지어내지 않는다.
// 칸마다 { value, from(근거가 된 글 줄), others(다른 후보) } 를 돌려주고, 사장님이 화면에서 확인·수정한다.

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu;
const clean = s => String(s).replace(EMOJI, "").replace(/^[\s\-·•*ㄴ>▶►✔︎]+/, "").replace(/\s+/g, " ").trim();
const CITY = { 서울특별시: "서울", 부산광역시: "부산", 대구광역시: "대구", 인천광역시: "인천", 광주광역시: "광주", 대전광역시: "대전", 울산광역시: "울산", 세종특별자치시: "세종", 제주특별자치도: "제주", 강원특별자치도: "강원", 전북특별자치도: "전북" };
const shortCity = a => { const t = a.split(" ")[0]; return CITY[t] || t.replace(/(특별시|광역시|특별자치시|특별자치도|도)$/, ""); };
const PRICE = /(\d{1,3}(?:,\d{3})+|\d{4,6})\s*원|(\d+(?:\.\d)?)\s*만\s*원/;
// 받침이 있으면 '이', 없으면 '가'가 붙음 → 메뉴 이름 끝의 조사만 뗌 (양념구이의 '이'는 안 뗌)
const dropParticle = w => { const m = /^(.+)([이가])$/.exec(w); if (!m) return w; const c = m[1].charCodeAt(m[1].length - 1) - 0xac00; const batchim = c >= 0 && c < 11172 && c % 28 !== 0; return (m[2] === "이") === batchim ? m[1] : w; };
const NOT_MENU = /가격|메뉴|금액|총|합계|결제|원래|할인|주차|배달|예약|영업|시간|인당|1인|기본|추가|정도|약|후기|방문/;

function cand(list, maxLen = 30) {
  const seen = new Set();
  const out = list.filter(c => c && c.value && c.value.length <= maxLen && !seen.has(c.value) && seen.add(c.value));
  return out.length ? { value: out[0].value, from: out[0].from, others: out.slice(1, 6).map(c => c.value) } : { value: "", from: "", others: [] };
}

// 사진관 글: 촬영 종류는 글에 실제로 적힌 낱말만 고름 [사용자 2026-11-12 사진관에도 열기]
const SHOOTS = ["리마인드웨딩", "바디프로필", "반려동물사진", "가족사진", "증명사진", "여권사진", "취업사진", "프로필사진", "장수사진", "영정사진", "돌사진", "백일사진", "만삭사진", "웨딩사진", "커플사진", "우정사진", "졸업사진", "커플프로필", "프로필", "스냅"];
const SHOOT_RE = new RegExp(SHOOTS.join("|"));
const STUDIO_WORD = /사진관|스튜디오|포토|사진|촬영|가족|후기|추천|예약|[동구시]$/;

/** doc: readBlog/parsePasted 결과, kind: "food" | "studio" → { area, name, menu, price, loc, hook, lines[] } */
export function blogFields(doc, kind = "food") {
  const studio = kind === "studio";
  const texts = doc.blocks.filter(b => b.type === "text").map(b => clean(b.text)).filter(Boolean);
  const place = doc.blocks.find(b => b.type === "place");
  const title = clean(doc.title || "");
  const tags = (doc.tags || []).map(clean).filter(Boolean);

  // 가게 이름: ① 글에 붙인 장소(지도) ② '상호/가게 이름:' 줄 ③ 제목에도 나오는 해시태그 (맛집·지역 말 빼고)
  const nameC = [];
  if (place?.name) nameC.push({ value: place.name, from: `글에 붙인 장소: ${place.name}` });
  for (const t of texts) { const m = /^(?:상호|상호명|가게\s*이름|가게명|매장명)\s*[:：]?\s*(.{2,20})$/.exec(t); if (m) nameC.push({ value: m[1].trim(), from: t }); }
  for (const t of texts) if (t.length >= 3 && t.length <= 15 && t.split(" ").length <= 2 && title.includes(t) && !/맛집|후기|추천|방문|[동구시]$/.test(t)) nameC.push({ value: t, from: `제목에도 있는 줄: ${t}` });
  // 제목 낱말 중 글에 가장 많이 나온 것 (3번 이상)
  const words = title.split(/[\s|ㅣ,·]+/).filter(w => w.length >= 3 && !/맛집|후기|추천|방문|내돈내산|솔직|현지인|[동구시]$/.test(w));
  const body = texts.join("\n");
  const best = words.map(w => ({ w, n: body.split(w).length - 1 })).filter(x => x.n >= 3).sort((a, b) => b.n - a.n)[0];
  if (best) nameC.push({ value: best.w, from: `제목 낱말이 글에 ${best.n}번` });
  for (const g of tags) if (!/맛집|추천|여행|데이트|맛스타|먹스타|일상|후기|가볼만한|내돈내산|[동구시]$/.test(g) && title.includes(g)) nameC.push({ value: g, from: `해시태그 #${g}` });
  if (studio) {
    // 사진관 이름: '○○ 사진관 / ○○스튜디오' 처럼 글에 그대로 적힌 이름을 먼저 (촬영 종류 낱말은 이름에서 뺌)
    const studioName = [];
    for (const t of [title, ...texts.slice(0, 60)]) for (const m of t.matchAll(/([가-힣A-Za-z0-9]{1,10}\s?(?:사진관|스튜디오|포토스튜디오))/g)) {
      const v = m[1].trim(); if (!/^(가족|증명|프로필|장수|돌|백일|만삭|웨딩|우리|동네|이번|저희|이)\s?(사진관|스튜디오)$/.test(v) && !SHOOT_RE.test(v)) studioName.push({ value: v, from: t === title ? "글 제목" : t });
    }
    nameC.splice(0, nameC.length, ...studioName, ...nameC.filter(c => !SHOOT_RE.test(c.value) && !STUDIO_WORD.test(c.value)));
  }

  // 주소: 장소 주소 → '주소/📍' 줄
  const addrC = [];
  if (place?.address) addrC.push({ value: place.address, from: `글에 붙인 장소: ${place.address}` });
  for (const t of texts) { const m = /^(?:주소|위치)?\s*[:：]?\s*((?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)[가-힣]*\s+[가-힣]+[시군구]\s+.{2,40})$/.exec(t); if (m) addrC.push({ value: m[1].trim(), from: t }); }
  // '주소:'·'위치:'로 시작하는 줄을 먼저 (제목 '대구 수성구 ○○ 사진관 후기'가 주소로 잡히지 않게)
  addrC.sort((a, b) => (/^(주소|위치)/.test(b.from) ? 1 : 0) - (/^(주소|위치)/.test(a.from) ? 1 : 0));
  const addr = addrC[0]?.value || "";

  // 지역: 주소의 시 + 제목·글에 나온 '~동'(없으면 주소의 구)
  const areaC = [];
  if (addr) {
    const city = shortCity(addr);
    const dongs = [title, ...texts.slice(0, 40)].flatMap(t => [...t.matchAll(/([가-힣]{1,4}동)(?=맛집|\s|$|[,.!])/g)].map(m => m[1])).filter(d => !/^(동|행동|활동|이동|자동|공동|운동|감동|정동)$/.test(d));
    const gu = (/\s([가-힣]+[구군])\s/.exec(addr) || [])[1];
    if (dongs[0]) areaC.push({ value: `${city} ${dongs[0]}`, from: `주소(${city}) + 글의 '${dongs[0]}'` });
    if (gu) areaC.push({ value: `${city} ${gu}`, from: `주소: ${addr}` });
  } else {
    // 주소가 없으면 제목의 '도시 + ~동'
    const m = /(서울|부산|대구|인천|광주|대전|울산|세종|제주|수원|성남|고양|용인|창원|전주|청주|천안|포항|김해|강릉|여수|경주)\s*([가-힣]{1,4}동)?/.exec(title);
    if (m) areaC.push({ value: m[2] ? `${m[1]} ${m[2]}` : m[1], from: "글 제목" });
  }

  // 메뉴·가격: '메뉴 이름 + 금액'이 함께 있는 줄을 먼저, 없으면 '대표 메뉴/시그니처' 줄
  const priceC = [], menuC = [];
  for (const t of texts) {
    const m = PRICE.exec(t); if (!m || t.length > 40) continue;
    const before = t.slice(0, m.index).replace(/[:：\-–=]+\s*$/, "").trim();
    const nm = (/([가-힣A-Za-z][가-힣A-Za-z0-9 ()]{0,14})$/.exec(before) || [])[1]?.trim();
    const amount = m[0].replace(/\s+/g, "");
    // '양념구이 (소) 40,000원' → 메뉴 '양념구이', 가격 '소 40,000원' (가격 칸에 메뉴 이름을 겹쳐 넣지 않음)
    const sz = nm && /\s*\(?\s*(소|중|대|S|M|L)\s*\)?$/.exec(nm);
    const menu = sz ? nm.slice(0, sz.index).trim() : nm;
    if (menu && menu.length >= 2 && !NOT_MENU.test(menu)) { menuC.push({ value: menu, from: t }); priceC.push({ value: `${sz ? sz[1] + " " : ""}${amount}`, from: t }); }
    else if (/가격|메뉴|금액/.test(before)) priceC.push({ value: amount, from: t });
  }
  for (const t of texts) {
    const m = /(?:대표\s*메뉴|시그니처(?:\s*메뉴)?|주\s*메뉴|추천\s*메뉴)\s*(?:은|는|:|：)\s*([가-힣A-Za-z ]{2,14}?)(?:\s*(?:입니다|이에요|예요|이고|,|$))/.exec(t);
    if (m && !NOT_MENU.test(m[1])) menuC.push({ value: m[1].trim(), from: t });
    const l = /^([가-힣]{2,8})(?:,\s*([가-힣]{2,8}))+(?:,|이|가)?\s*(?:주\s*메뉴|대표\s*메뉴)/.exec(t);
    if (l) for (const w of t.split(/,\s*/)) { const x = /^([가-힣]{2,9})/.exec(w); if (x) menuC.push({ value: dropParticle(x[1]), from: t }); }
  }

  if (studio) {
    // 촬영 종류: 제목에 나온 것 먼저, 그다음 글에 많이 나온 순서. 가격: '○○원'이 있는 줄을 그대로 (지어내지 않음)
    menuC.length = 0; priceC.length = 0;
    const count = w => (title.includes(w) ? 100 : 0) + (body.split(w).length - 1);
    const found = SHOOTS.filter(w => body.includes(w) || title.includes(w)).filter((w, _, a) => !a.some(o => o !== w && o.includes(w) && count(o) >= count(w)));
    for (const w of found.sort((a, b) => count(b) - count(a))) menuC.push({ value: w, from: title.includes(w) ? "글 제목" : `글에 ${count(w)}번` });
    for (const t of texts) {
      const m = PRICE.exec(t); if (!m || t.length > 40) continue;
      const v = t.slice(0, m.index + m[0].length).replace(/^(?:가격|금액|비용|촬영\s*비용|촬영비)\s*[:：]?\s*/, "").replace(/\s+/g, " ").trim();
      if (v.length <= 24) priceC.push({ value: v, from: t });
    }
  }

  // 위치 한 줄: '역 n번 출구 / 도보 n분 / n m' 줄 → 없으면 주소에서 시를 뺀 것
  const locC = [];
  for (const t of texts) if (/역|출구|정류장/.test(t) && /(\d+\s*번\s*출구|도보\s*\d+\s*분|\d+\s*m\b|\d+\s*미터)/.test(t) && t.length <= 30) locC.push({ value: t.replace(/^(?:위치|오시는 길)\s*[:：]?\s*/, ""), from: t });
  if (addr) locC.push({ value: addr.split(" ").slice(1).join(" "), from: `주소: ${addr}` });

  // 한마디: 지어내지 않음 → 비워 두고, 제목만 후보로 보여 줌
  const hookC = title ? [{ value: "", from: "" }, { value: title.slice(0, 30), from: "글 제목" }] : [];

  // 자막 더 넣기 후보: 사실 정보 줄 (시간·주차·예약·좌석·포장 …) — 사장님이 체크해야 들어감
  const lines = [], seen = new Set();
  for (const t of texts) {
    if (t.length < 4 || t.length > 24 || /http|www\.|#/.test(t)) continue;
    const fact = studio ? /^(영업|휴무|정기\s*휴무|주차|예약|촬영\s*시간|소요|원본|보정|액자|앨범|의상|헤어|메이크업|대기실|반려동물|키즈)/ : /^(영업|브레이크|휴무|정기\s*휴무|주차|예약|단체|룸|좌석|포장|배달|발렛|키즈)/;
    if ((/\d{1,2}:\d{2}/.test(t) || fact.test(t)) && !seen.has(t)) { seen.add(t); lines.push(t); }
  }
  if (place?.tel) lines.push(`전화 ${place.tel}`);

  const hk = hookC.length ? { value: "", from: "", others: [hookC[1].value] } : { value: "", from: "", others: [] };
  return { area: cand(areaC, 16), name: cand(nameC, 20), menu: cand(menuC, 16), price: cand(priceC, 24), loc: cand(locC, 30), hook: hk, lines: lines.slice(0, 10) };
}
