import {
  state, activeTripId, supabase, cloudReady, cloudSaveFailed, photoOf, saveToCloud, switchDay, saveAndPaint, bootSupabase,
  shareTrip, listTrips, openTrip, handOver, tripIdOf, joinTrip, createTrip, countTripMembers, leaveTrip, needMaps, inKorea, findNaverPlaces, findPlaces, findDestinations, destinationOf, tripCenter, DETAIL_FIELDS, placeDetails, inferCategory, setCategory,
  fillMissingPlaces, legOrigin, legDestination, moveInsertionBounds, normalizeSelectedHotel,
  getHotelStop, placeKey, isSamePlace, googlePlaceUrl, formatDistance, straightDistance, escapeHtml, tripReady,
} from "./app.js";
import { GROUPS, groupOf, kindOf, isAirport, pageNumbers, pagesTurned, glideTo, openHours, josa, removeDay, isVisit, addDays, dateText, daysBetween, monthOf, routeLink } from "./logic.js";

const root = document.querySelector("#mobile");
const toastBox = document.querySelector("#mobileToast");
const confirmBox = document.querySelector("#mobileConfirm");
const boxes = Object.fromEntries(["PLACES", "PLAN", "TRIP", "SUB"].map((name) => [name, Object.assign(document.createElement("div"), { hidden: true })]));
root.append(...Object.values(boxes));
let box = boxes.PLACES;
const $ = (selector) => box.querySelector(selector);
const NONE = "<!---->";
const PAGE_SIZE = 6;
const ROW_STEP = 88;
const SORTS = { NEW: "추가한 순", NEAR: "가까운 순", RATING: "별점 높은 순", TABELOG: "타베로그 높은 순" };
const CARDS = { YES: "카드 가능", NO: "카드 불가능" };
const UNDO_KEYS = ["tripName", "startDate", "tripPhoto", "tripCover", "tripCoverY", "destination", "days", "wishlist", "selectedHotel", "activeDay"];
const AIRPORT = { placeId: null, name: "간사이국제공항", address: "", location: { lat: 34.4347, lng: 135.244 }, category: "공항", isFixed: true, fixedRole: "airport_arrival" };
const MAX_DAYS = 30;
const MOVED = "일행이 이 장소를 옮기거나 삭제했어요";
const ICONS = {
  맛집: "M7 3v18M4 3v5c0 1.66 1.34 3 3 3s3-1.34 3-3V3M17 21v-7M17 14c-2 0-3-2-3-5.5S15.5 3 17 3z",
  카페: "M4 9h13v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v2.5M13 3v2.5",
  관광: "M3 21h18M3 10l9-6 9 6zM6 10v11M10 10v11M14 10v11M18 10v11",
  쇼핑: "M5 8h14l1 13H4zM8.5 8V6.5a3.5 3.5 0 0 1 7 0V8",
  숙소: "M3 19V6M3 16h18v3M21 16v-3a3 3 0 0 0-3-3h-7v6M5.2 11.5a1.8 1.8 0 1 0 3.6 0a1.8 1.8 0 1 0-3.6 0",
  기타: "M12 21c4.5-4.6 7-7.93 7-11a7 7 0 1 0-14 0c0 3.07 2.5 6.4 7 11zM9.5 10a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0",
  일정: "M3.5 18a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M15.5 6a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5",
  여행: "M8.5 7h7A2.5 2.5 0 0 1 18 9.5v8a2.5 2.5 0 0 1-2.5 2.5h-7A2.5 2.5 0 0 1 6 17.5v-8A2.5 2.5 0 0 1 8.5 7zM9.5 7V3h5v4M10 11v5M14 11v5M8.5 20v1.5M15.5 20v1.5",
  검색: "M4 11a7 7 0 1 0 14 0a7 7 0 1 0-14 0M20 20l-4-4",
  시간: "M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7v5l3 2",
  달력: "M6 5h12a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM4 10h16M8 3v4M16 3v4",
  뒤로: "M15 5l-7 7 7 7",
  더하기: "M12 5v14M5 12h14",
  체크: "M5 12l5 5 9-10",
  손잡이: "M5 9h14M5 15h14",
  복사: "M10.5 8h7A1.5 1.5 0 0 1 19 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 9 17.5v-8A1.5 1.5 0 0 1 10.5 8zM15 5.5A1.5 1.5 0 0 0 13.5 4h-7A1.5 1.5 0 0 0 5 5.5v8A1.5 1.5 0 0 0 6.5 15",
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const DOWN = `<svg class="m-down" viewBox="0 0 12 24" aria-hidden="true"><path d="M1 9.5l5 5 5-5"/></svg>`;
const NEXT = `<svg class="m-next" viewBox="0 0 8 24" aria-hidden="true"><path d="M1 6l6 6-6 6"/></svg>`;
const memoIcon = (written) => `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 2h11v8.3L9.5 14h-7z"/><path d="M9.5 14v-3.7h4${written ? "M5.25 5.5h5.5M5.25 8.25h3" : ""}"/></svg>`;
const POP = `<svg class="m-pop" viewBox="0 0 60 44" aria-hidden="true"><path d="M6 15.5V6M29 21l4.300-8.500M46 36.500l8-5"/></svg>`;
const PENCIL =`<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 13.5v-3l8-8 3 3-8 8zM8.7 4.3l3 3"/></svg>`;
const star = (rating, className = "") => rating ? `<span class="m-star ${className}"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 0l2.06 4.17 4.6.67-3.33 3.24.78 4.58L7 10.5l-4.11 2.16.78-4.58L.34 4.84l4.6-.67z"/></svg>${Number(rating).toFixed(1)}</span>` : "";

const stack = [];
const filter = { group: "전체", kind: "전체", sort: "NEW", card: null };
const search = { query: "", places: [], sort: "NEAR", message: "" };
let tab = "PLACES";
let picks = [];
let pickDay = 0;
let menuOpen = false;
let openStop = -1;
let ordering = false;
let memo = null;
let drag = null;
let slide = null;
let pull = null;
let pulled = false;
let turning = null;
let drawWaiting = false;
let listPages = [];
let fillTimer;
let trips = [];
let infoOpen = "";
let fromOpen = false;
let draft = {};
let searchTimer;
let toastTimer;
let toastAction = null;

document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" }));
history.replaceState(null, "");

const isTyping = () => root.contains(document.activeElement) && document.activeElement.matches("input");
const currentView = () => stack.at(-1) || { name: tab };

export function render() {
  if (drag || slide || turning || (pull && pulled) || (isTyping() && currentView().name !== "SEARCH")) drawWaiting = true;
  else draw();
}

function draw() {
  const view = currentView();
  drawWaiting = false;
  picks = picks.filter(savedPlace);
  pickDay = Math.min(pickDay, state.days.length - 1);
  document.title = `${state.tripName} > TAP`;
  if (view.name === "SEARCH" && root.dataset.view === "SEARCH") return drawResults();
  const moved = root.dataset.view !== view.name;
  const pagerLeft = moved ? 0 : $(".m-pager")?.scrollLeft;
  if (moved) stopTurning();
  root.dataset.view = view.name;
  showBox(boxes[stack.length ? "SUB" : tab]);
  paintParts(view.name, VIEWS[view.name](view));
  if (view.name === "SEARCH") drawResults();
  const pager = $(".m-pager");
  if (pager) {
    [...pager.firstChild.children].forEach((page, index) => { if (page.firstChild && page.html !== pageHtml(index)) page.replaceChildren(); });
    pager.scrollLeft = pagerLeft || 0;
  }
  syncDots();
  showSelected();
}

function showBox(next) {
  if (next === box && !box.hidden) return;
  if (box.contains(document.activeElement)) document.activeElement.blur();
  box.hidden = true;
  box = next;
  box.hidden = false;
}

function paintParts(name, parts) {
  const old = box.view === name ? box.parts : null;
  box.view = name;
  box.parts = Array.isArray(parts) ? parts : null;
  if (!box.parts) box.innerHTML = parts;
  else if (old?.length !== parts.length) {
    box.innerHTML = parts.join("");
    if (box.childNodes.length !== parts.length) throw new Error(`RULE ${name} 화면은 한 칸에 요소 하나만 넣어야 해요`);
  } else {
    parts.forEach((part, index) => {
      if (part === old[index]) return;
      const made = document.createElement("template");
      made.innerHTML = part;
      box.childNodes[index].replaceWith(made.content);
    });
  }
}

function showSelected() {
  for (const tabs of box.querySelectorAll(".m-tabs, .m-days, .m-pills")) {
    const on = tabs.querySelector(".on");
    if (!on) continue;
    const left = on.getBoundingClientRect().left - tabs.getBoundingClientRect().left + tabs.scrollLeft;
    if (left + on.offsetWidth > tabs.clientWidth - 24) tabs.scrollLeft = left - 20;
  }
}

function open(name, data) {
  menuOpen = false;
  ordering = false;
  stack.push({ name, ...data, tab, scroll: scrollY, page: $(".m-pager")?.scrollLeft || 0 });
  history.pushState({ depth: stack.length }, "");
  draw();
  scrollTo(0, 0);
}

const back = (steps = 1) => { if (stack.length) history.go(-steps); };

window.addEventListener("popstate", () => {
  const depth = history.state?.depth || 0;
  if (depth > stack.length) return history.go(stack.length - depth);
  let closed = null;
  while (stack.length > depth) {
    closed = stack.pop();
    if (closed.name === "CANDIDATES") picks = closed.kept;
  }
  menuOpen = false;
  draw();
  if (!closed) return;
  const same = closed.tab === tab;
  scrollTo(0, same ? closed.scroll : 0);
  if (same) $(".m-pager")?.scrollTo(closed.page, 0);
  syncDots();
  if (same && draft.edit && (closed.name === "DATES" || closed.mode === "destination")) openEdit();
});

function toast(text, label = "", action = null, stay = false) {
  clearTimeout(toastTimer);
  toastAction = action;
  toastBox.innerHTML = `<span>${escapeHtml(text)}</span>${action ? `<button>${label}</button>` : ""}`;
  toastBox.classList.add("on");
  if (!stay) toastTimer = setTimeout(hideToast, 5000);
}

function hideToast() {
  toastAction = null;
  toastBox.classList.remove("on");
}

toastBox.addEventListener("click", (event) => {
  const action = event.target.closest("button") && toastAction;
  if (!action) return;
  hideToast();
  action();
});

export function showSyncToast() {
  if (!isTyping()) closeStop();
  toast("일행이 바꾼 내용을 반영했어요");
  render();
}

export const showProblem = () => toast(cloudSaveFailed ? "저장하지 못했어요" : "공유에 연결하지 못했어요", "다시 시도", () => cloudSaveFailed ? saveToCloud() : bootSupabase().then(() => { if (listsTrips()) loadTrips(); }), true);

export function askPin() {
  if (currentView().name !== "JOIN") open("JOIN", { link: location.href });
  return "";
}

function ask({ title, note = "", fields = "", label, danger = false, action, cancel, foot = "" }) {
  confirmBox.innerHTML = `<form method="dialog"><strong>${title}</strong>${note ? `<p>${note}</p>` : ""}${fields}<div><button type="button" class="m-line-button">취소</button><button class="${danger ? "m-danger" : "m-main"}" value="ok">${label}</button></div>${foot}</form>`;
  confirmBox.querySelector(".m-line-button").onclick = () => confirmBox.close();
  confirmBox.returnValue = "";
  confirmBox.onclose = () => { if (confirmBox.returnValue === "ok") action(new FormData(confirmBox.firstChild)); else cancel?.(); };
  confirmBox.showModal();
}

function change(mutate, message = "") {
  if (activeTripId && !cloudReady) {
    toast("여행을 불러온 뒤에 바꿀 수 있어요");
    return false;
  }
  const before = message && JSON.stringify(Object.fromEntries(UNDO_KEYS.map((key) => [key, state[key] ?? null])));
  mutate();
  hideToast();
  saveAndPaint();
  if (message) toast(message, "되돌리기", () => { Object.assign(state, JSON.parse(before)); closeStop(); saveAndPaint(); });
  return true;
}

function closeStop() {
  openStop = -1;
  memo = null;
  fromOpen = false;
}

const metersTo = (place) => {
  const hotel = getHotelStop();
  return hotel ? straightDistance(hotel.location, place.location) : null;
};
const kindLine = (place, meters) => escapeHtml(kindOf(place.category)) + (meters ? `, ${formatDistance(meters)}` : "");
const takesCard = (place) => place.acceptsCashOnly === true ? false : place.acceptsCreditCards ?? null;
const savedPlace = (key) => state.wishlist.find((place) => placeKey(place) === key);
const findStop = ({ index, key }) => [state.stops[index], ...state.stops].find((stop) => stop && placeKey(stop) === key);
const startOf = (day) => day.stops[0]?.isFixed || day.stops[0]?.isHotel ? day.stops[0] : null;
const hotelStop = (hotel) => ({ ...normalizeSelectedHotel(hotel), isHotel: true, isFixed: true, fixedRole: "hotel" });

function photo(place, soon = false, own = "") {
  const hotel = place.category === "숙소" || place.isHotel || place.isHotelReturn;
  const airport = !hotel && isAirport(place);
  const icon = hotel ? "숙소" : place.isCustom ? "시간" : groupOf(place);
  const uri = airport ? "img/airport.jpg" : own || (hotel ? "img/hotel.jpg" : "");
  return uri
    ? `<span class="m-photo"><img src="${escapeHtml(uri)}" alt="" loading="${soon ? "eager" : "lazy"}" decoding="async" data-icon="${icon}" /></span>`
    : `<span class="m-photo">${svg(icon)}</span>`;
}

function sortBy(places, sort) {
  const value = { NEAR: (place) => -(metersTo(place) ?? Infinity), NEW: (_, index) => index, RATING: (place) => Number(place.rating) || 0, TABELOG: (place) => Number(place.tabelogRating) || 0 }[sort];
  return places.map((place, index) => [value(place, index), place]).sort((a, b) => b[0] - a[0] || 0).map(([, place]) => place);
}

const tripTitle = (label) => `<span>${escapeHtml(state.tripName)}</span>&nbsp;${label}`;
const titleBar = () => `<header class="m-head"><h1>${tab === "TRIP" ? "여행 목록" : tripTitle(tab === "PLAN" ? "일정" : "장소")}</h1></header>`;
const backBar = (title = "", right = "") => `<header class="m-head"><button class="m-back" data-act="back" aria-label="뒤로">${svg("뒤로")}</button><h1>${title}</h1>${right}</header>`;
const foot = (bar = "") => `<footer class="m-foot">${bar && `<div class="m-bar">${bar}</div>`}<nav class="m-nav">${[["PLACES", "기타", "장소"], ["PLAN", "일정", "일정"], ["TRIP", "여행", "여행"]].map(([name, icon, label]) => `<button type="button" class="${tab === name ? "on" : ""}" data-act="tab" data-tab="${name}">${svg(icon)}${label}</button>`).join("")}</nav></footer>`;
const dayButtons = (selected, act) => state.days.map((_, day) => `<button class="m-box-button ${day === selected ? "on" : ""}" data-act="${act}" data-day="${day}">${day + 1}일차</button>`).join("");
const dayBar = (count, off = false) => `<div class="m-bar-row"><div class="m-days">${dayButtons(pickDay, "pickDay")}</div></div><button class="m-main" data-act="put" ${off ? "disabled" : ""}>${pickDay + 1}일차에 ${count ? `${count}곳 ` : ""}넣기</button>`;

function sortMenu(sort, sorts, withCard) {
  const item = (act, value, label, on) => `<button data-act="${act}" data-value="${value}" aria-pressed="${on}">${label}${on ? svg("체크") : ""}</button>`;
  const cards = withCard ? `<hr />${Object.entries(CARDS).map(([value, label]) => item("card", value, label, filter.card === value)).join("")}` : "";
  const menu = menuOpen ? `<div class="m-menu">${sorts.map((value) => item("sort", value, SORTS[value], value === sort)).join("")}${cards}</div>` : "";
  return `<div class="m-sort"><button class="${menuOpen ? "up" : ""}" data-act="menu" aria-expanded="${menuOpen}">${SORTS[sort]}${DOWN}</button>${menu}</div>`;
}

const coverUri = () => state.tripCover || state.tripPhoto;
const sky = () => coverUri()
  ? `<button class="m-sky" data-act="openCover" aria-label="여행 사진 위치 맞추기" style="--y: ${state.tripCoverY}"><img src="${coverUri()}" alt="" /></button>`
  : `<div class="m-sky"></div>`;

function moveCover(y) {
  const frame = $(".m-frame");
  if (!frame) return;
  currentView().y = Math.round(Math.min(100, Math.max(0, y)) * 10) / 10;
  frame.style.setProperty("--y", currentView().y);
  $(".m-veil").setAttribute("aria-valuenow", currentView().y);
}

function coverView({ y }) {
  const image = `<img src="${coverUri()}" alt="" />`;
  return [
    `<div class="m-veil" tabindex="0" role="slider" aria-orientation="vertical" aria-label="사진 위치" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${y}"><b>사진 위치</b><div class="m-frame" style="--y: ${y}">${image}<div class="m-sky">${image}</div>${titleBar()}</div><p>위아래로 끌어 맞춰요</p></div>`,
    foot(`<div class="m-pair"><button class="m-line-button" data-act="back">취소</button><button class="m-main" data-act="saveCover">저장</button></div>`),
  ];
}

function placesView(view) {
  const target = view.name === "CANDIDATES" ? findStop(view) || { name: view.title } : null;
  const skip = new Set(target ? [target, ...(target.alternatives || [])].map(placeKey) : []);
  const saved = state.wishlist.filter((place) => !skip.has(placeKey(place)));
  const inGroup = filter.group === "전체" ? saved : saved.filter((place) => groupOf(place) === filter.group);
  const kinds = filter.group === "전체" ? [] : [...new Set(inGroup.map((place) => kindOf(place.category)))];
  if (!kinds.includes(filter.kind)) filter.kind = "전체";
  const matches = (place) => (filter.kind === "전체" || kindOf(place.category) === filter.kind) && (!filter.card || takesCard(place) === (filter.card === "YES"));
  const places = sortBy(inGroup.filter(matches), filter.sort);
  listPages = Array.from({ length: Math.ceil(places.length / PAGE_SIZE) }, (_, page) => places.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE));
  const label = kinds.length > 1
    ? `<div class="m-pills">${["전체", ...kinds].map((kind) => `<button class="${kind === filter.kind ? "on" : ""}" data-act="kind" data-kind="${escapeHtml(kind)}">${escapeHtml(kind)}</button>`).join("")}</div>`
    : `<span>모아 둔 곳 ${places.length}곳</span>`;
  const info = saved.length ? `<div class="m-info">${label}${sortMenu(filter.sort, Object.keys(SORTS), true)}</div>` : NONE;
  const list = places.length
    ? [`<div class="m-pager"><div class="m-track">${listPages.map(() => `<section class="m-page"></section>`).join("")}</div></div>`, dotsHtml(listPages.length)]
    : [`<p class="m-empty">${saved.length ? "<b>여기에 맞는 곳이 없어요</b>" : "<b>아직 모아 둔 곳이 없어요</b>가고 싶은 곳을 검색해 추가해 보세요"}</p>`, NONE];
  return [
    ...target ? [backBar("후보 고르기")] : [sky(), titleBar()],
    `<button class="m-search" data-act="search">${svg("검색")}장소를 검색해 추가</button>`,
    `<div class="m-tabs">${GROUPS.map((group) => `<button class="${group === filter.group ? "on" : ""}" data-act="group" data-group="${group}">${group}</button>`).join("")}</div>`,
    info, ...list, placesFoot(),
  ];
}

const pageHtml = (index) => listPages[index].map(placeRow).join("");

function placeRow(place) {
  const rawKey = placeKey(place);
  const key = escapeHtml(rawKey);
  const order = picks.indexOf(rawKey) + 1;
  const meters = metersTo(place);
  return `<article class="m-place"><div class="m-open" data-act="detail" data-key="${key}">${photo(place, true)}<div class="m-copy"><button><b>${escapeHtml(place.name)}</b></button><small>${star(place.rating)}${kindButton(place)}${meters ? formatDistance(meters) : ""}</small></div></div><button class="m-check ${order ? "on" : ""}" data-act="pick" data-key="${key}" aria-pressed="${order > 0}" aria-label="${escapeHtml(place.name)} 고르기">${order || ""}</button></article>`;
}

const kindButton = (place) => `<button class="m-kind" data-act="editKind" data-key="${escapeHtml(placeKey(place))}" aria-label="${escapeHtml(kindOf(place.category))} 분류 바꾸기">${escapeHtml(kindOf(place.category))}${NEXT}</button>`;

const pickedView = ({ keys }) => `${backBar("고른 곳")}<div class="m-picked-list">${keys.map(savedPlace).filter(Boolean).map(placeRow).join("")}</div>${placesFoot()}`;
const candidateView = () => stack.find(({ name }) => name === "CANDIDATES");

function placesFoot() {
  if (currentView().name !== "PICKED") return foot(picks.length ? `<button class="m-main" data-act="picked">고른 ${picks.length}곳 보기</button>` : "");
  const target = candidateView();
  if (target) return foot(`<div class="m-bar-row"><p>${escapeHtml(target.title)}의 후보 리스트</p></div><button class="m-main" data-act="putCandidates" ${picks.length ? "" : "disabled"}>후보로 ${picks.length}곳 넣기</button>`);
  return foot(dayBar(picks.length, !picks.length));
}

function syncPicks() {
  box.querySelectorAll(".m-check").forEach((check) => {
    const order = picks.indexOf(check.dataset.key) + 1;
    check.classList.toggle("on", order > 0);
    check.setAttribute("aria-pressed", order > 0);
    check.textContent = order || "";
  });
  box.querySelectorAll(".m-page").forEach((page) => { page.html = null; });
  const footer = placesFoot();
  $(".m-foot").outerHTML = footer;
  if (box.parts) box.parts[box.parts.length - 1] = footer;
  showSelected();
}

function dotsHtml(count) {
  if (count <= 5) return `<div class="m-dots" data-count="${count}">${count > 1 ? "<i></i>".repeat(count) : ""}</div>`;
  return `<div class="m-dots m-numbers" data-count="${count}">${`<button data-act="page">…</button>`.repeat(pageNumbers(0, count).length)}</div>`;
}

function drawDots(dots, page) {
  dots.dataset.page = page;
  if (listPages.length <= 5) {
    [...dots.children].forEach((dot, index) => { dot.className = index === page ? "on" : ""; });
    return;
  }
  pageNumbers(page, listPages.length).forEach((index, slot) => {
    const button = dots.children[slot];
    button.firstChild.data = index === null ? "…" : index + 1;
    button.disabled = index === null;
    button.dataset.page = index;
    button.className = index === page ? "on" : "";
    button.ariaLabel = index === null ? null : `${index + 1}쪽`;
    button.ariaPressed = index === null ? null : index === page;
  });
}

function syncDots() {
  const pager = $(".m-pager");
  if (!pager) return;
  const left = (turning ? turningLeft() : pager.scrollLeft) / pager.clientWidth;
  const page = Math.round(left);
  const dots = $(".m-dots");
  if (page >= 0 && dots.dataset.page !== String(page)) drawDots(dots, page);
  fillPages(Math.floor(left), Math.ceil(left));
  clearTimeout(fillTimer);
  if (!turning && !pull) fillTimer = setTimeout(fillNear, 60, pager, Math.round(left));
}

function fillPages(first, last) {
  const pages = $(".m-pager").firstChild.children;
  for (let index = Math.max(0, first); index <= last && pages[index]; index += 1) {
    if (!pages[index].firstChild) pages[index].innerHTML = pages[index].html = pageHtml(index);
  }
}

function fillNear(pager, page) {
  if ($(".m-pager") !== pager) return;
  const index = [1, -1, 2, -2, 3, -3].map((step) => page + step).find((near) => pager.firstChild.children[near]?.firstChild === null);
  if (index === undefined) return;
  fillPages(index, index);
  fillTimer = setTimeout(fillNear, 30, pager, page);
}

function legMeters(index) {
  const stop = state.stops[index];
  const from = legOrigin(state.stops, index) || getHotelStop();
  const to = legDestination(stop);
  return from && to.location ? straightDistance(from.location, to.location) : 0;
}

const routeStops = () => [startOf(state) ? null : getHotelStop(), ...state.stops.map(legDestination)].filter((place) => place?.location);

function planView() {
  const fixedStart = startOf(state);
  const first = fixedStart ? 1 : 0;
  const start = fixedStart || getHotelStop();
  const meters = state.stops.map((_, index) => index < first ? 0 : legMeters(index));
  const total = meters.reduce((sum, value) => sum + value, 0);
  const canOrder = state.stops.filter((stop) => !stop.isFixed).length > 1;
  const inOrder = ordering && canOrder;
  return [
    sky(),
    titleBar(),
    `<div class="m-day-row"><div class="m-tabs">${state.days.map((_, day) => `<button class="${day === state.activeDay ? "on" : ""}" data-act="day" data-day="${day}">${day + 1}일차</button>`).join("")}</div><button class="m-plus" data-act="addDay" aria-label="일차 추가">${svg("더하기")}</button></div>`,
    `<div class="m-info"><div class="m-from"><button class="${fromOpen ? "up" : ""}" data-act="from" aria-expanded="${fromOpen}"><span>${start ? `${escapeHtml(start.name)}에서 출발` : "출발할 곳 고르기"}</span>${DOWN}</button>${total ? `<span>총 ${formatDistance(total)}</span>` : ""}</div>${canOrder ? `<button class="m-blue" data-act="order">${inOrder ? "완료" : "순서 변경"}</button>` : ""}</div>`,
    fromOpen ? fromBox(start) : NONE,
    `<div class="m-stops">${state.stops.map((stop, index) => index < first ? "" : stopRow(stop, index, index - first + 1, meters[index], inOrder)).join("")}</div>`,
    inOrder ? NONE : `<div class="m-pair"><button class="m-line-button" data-act="addFree">자유 일정 추가</button>${routeStops().length > 1 ? `<button class="m-line-button" data-act="map">${inKorea() ? "네이버" : "구글"} 지도로 보기</button>` : ""}</div>`,
    inOrder || state.days.length < 2 ? NONE : `<button class="m-line-button m-red" data-act="removeDay">${state.activeDay + 1}일차 삭제</button>`,
    foot(),
  ];
}

const choice = (place, about, on, act, extra) => `<button data-act="${act}" ${extra} aria-pressed="${on}">${photo(place)}<span class="m-copy"><b>${escapeHtml(place.name)}</b>${about ? `<small>${escapeHtml(about)}</small>` : ""}</span><i class="m-picked">${on ? svg("체크") : ""}</i></button>`;
const more = (label, act) => `<button data-act="${act}"><span class="m-photo">${svg("더하기")}</span>${label}</button>`;

function fromBox(start) {
  const hotel = getHotelStop();
  const airport = airportStop();
  const same = (place) => Boolean(start && place) && isSamePlace(start, place);
  const starts = [hotel && ["hotel", hotel], airport && ["airport", airport], start && !same(hotel) && !same(airport) && ["same", start]].filter(Boolean);
  return `<div class="m-panel m-choices m-from-box">${starts.map(([kind, place]) => choice(place, { hotel: "숙소", airport: "공항" }[kind] || kindOf(place.category), same(place), "start", `data-kind="${kind}"`)).join("")}<hr />${hotel ? "" : more("숙소 고르기", "trip")}${more("다른 곳 찾기", "findStart")}</div>`;
}

function stopRow(stop, index, number, meters, inOrder) {
  const count = stop.alternatives?.length || 0;
  const name = escapeHtml(stop.name);
  const act = (name) => inOrder ? "" : `data-act="${name}" data-index="${index}"`;
  const what = stop.isCustom ? stop.customStart && `${escapeHtml(stop.customStart)} ~ ${escapeHtml(stop.customEnd)}` : stop.isHotelReturn ? "숙소 복귀" : escapeHtml(kindOf(stop.category));
  const small = what ? `<small>${what}${meters ? `, ${formatDistance(meters)}` : ""}${count ? `<i>후보 ${count}</i>` : ""}</small>` : "";
  if (stop.isFixed) return `<article class="m-stop" data-index="${index}"><div class="m-stop-line"><span class="m-number"></span>${photo(stop)}<div class="m-copy"><b>${name}</b>${small}</div></div></article>`;
  return `<article class="m-stop" data-index="${index}"><div class="m-stop-line" ${act("stop")}><span class="m-number">${number}</span>${photo(stop)}<div class="m-copy"><div class="m-name"><button ${act("stop")} aria-expanded="${openStop === index}">${name}</button><button class="m-memo ${stop.note ? "on" : ""}" ${act("memo")} aria-label="${name} 메모">${memoIcon(stop.note)}</button></div>${small}</div>${inOrder ? `<button class="m-grip" data-index="${index}" aria-label="${name} 순서 바꾸기">${svg("손잡이")}</button>` : ""}</div>${memo?.index === index ? memoBox(stop) : ""}${openStop === index ? stopBox(stop, index) : ""}</article>`;
}

function memoBox(stop) {
  return memo.edit
    ? `<form class="m-panel m-memo-box" data-form="memo"><input name="note" maxlength="300" placeholder="메모 적기" aria-label="메모" value="${escapeHtml(stop.note)}" autocomplete="off" /><button class="m-blue">저장</button></form>`
    : `<div class="m-panel m-memo-box"><span>${escapeHtml(stop.note)}</span><button data-act="editMemo">수정</button></div>`;
}

function stopBox(stop, index) {
  const detail = stop.isCustom || stop.isHotelReturn ? "" : `<button class="m-box-button" data-act="stopDetail" data-index="${index}">자세히</button>`;
  const buttons = `<div class="m-days m-stop-days">${detail}${dayButtons(state.activeDay, "moveTo")}<button class="m-box-button m-red" data-act="removeStop">삭제</button></div>`;
  if (!isVisit(stop)) return buttons;
  const candidates = (stop.alternatives || []).map((place, order) => `<div class="m-candidate"><button class="m-open" data-act="stopDetail" data-index="${index}" data-order="${order}"><span class="m-copy"><b>${escapeHtml(place.name)}</b><small>${kindLine(place, straightDistance(stop.location, place.location))}</small></span></button><button data-act="swap" data-order="${order}" aria-label="${escapeHtml(josa(place.name, "으로/로"))} 바꾸기">바꾸기</button></div>`).join("");
  return `${buttons}<div class="m-panel m-candidates"><h3>후보 리스트</h3>${candidates}${candidates && "<hr />"}<button class="m-more" data-act="addCandidate">${svg("더하기")}후보 추가</button></div>`;
}

function hero(place) {
  const own = isAirport(place) ? null : photoOf(place);
  const authors = own?.authors.map(({ displayName, uri }) => `, <a href="${escapeHtml(uri)}" target="_blank" rel="noopener">${escapeHtml(displayName)}</a>`).join("");
  return `<div class="m-hero">${photo(place, true, own?.src)}${own ? `<p class="m-by">Google Maps${authors}</p>` : ""}</div>`;
}

function detailView(view) {
  const saved = savedPlace(view.key);
  const place = saved || view.place;
  const hours = openHours(place.openingHours, new Date().getDay());
  const card = takesCard(place);
  const meters = metersTo(place);
  const tags = [typeof place.isReservable === "boolean" && (place.isReservable ? "예약 가능" : "예약 안 받음"), card !== null && (card ? CARDS.YES : CARDS.NO)].filter(Boolean);
  const bar = view.from === "PLAN" ? "" : view.from === "SEARCH" && !saved ? `<button class="m-main" data-act="addDetail">추가</button>` : dayBar(0);
  return `${backBar("", saved && view.from !== "PLAN" ? `<button class="m-red" data-act="removePlace">삭제</button>` : "")}${hero(place)}<h2>${escapeHtml(place.name)}</h2>
    <div class="m-meta">${star(place.rating)}${star(place.tabelogRating, "m-tabelog")}${saved ? kindButton(place) : `<span>${escapeHtml(kindOf(place.category))}</span>`}</div><hr />
    <p class="m-fact">${svg("기타")}<span>${meters ? `숙소에서 <b>${formatDistance(meters)}</b>` : "주소"}</span></p>
    <p class="m-address">${escapeHtml(place.address)} <a class="m-blue" href="${escapeHtml(googlePlaceUrl(place))}" target="_blank" rel="noopener">지도</a></p>
    ${hours ? `<p class="m-fact">${svg("시간")}${hours.time}</p><p class="m-fact">${svg("달력")}${hours.closed}</p>` : ""}
    ${tags.length ? `<div class="m-tags">${tags.map((tag) => `<span>${tag}</span>`).join("")}</div>` : ""}${foot(bar)}`;
}

function searchView({ mode }) {
  const label = { hotel: "숙소 검색", start: "출발할 곳 검색", destination: "여행지 검색" }[mode] || "장소를 검색해 추가";
  return `<header class="m-head"><button class="m-back" data-act="back" aria-label="뒤로">${svg("뒤로")}</button><label class="m-search">${svg("검색")}<input type="search" enterkeyhint="search" autocomplete="off" placeholder="${label}" aria-label="${label}" value="${escapeHtml(search.query)}" /></label></header><div class="m-results"></div>${foot()}`;
}

function drawResults() {
  const { mode } = currentView();
  const hint = { hotel: "숙소 이름이나 주소로 찾아요", start: "출발할 곳 이름이나 주소로 찾아요", destination: "도시나 섬 이름으로 찾아요" }[mode] || "가게 이름이나 라멘, 카페처럼 종류로 찾아요";
  const known = new Set(mode ? [] : state.wishlist.map((place) => place.placeId));
  const row = (place) => {
    const id = escapeHtml(place.placeId);
    const button = known.has(place.placeId) ? `<span class="m-added">추가됨</span>` : `<button class="m-add" data-act="addResult" data-id="${id}">${mode ? "선택" : "추가"}</button>`;
    return `<article class="m-result"><button class="m-open" data-act="result" data-id="${id}"><span class="m-copy"><b>${escapeHtml(place.name)}</b><small>${star(place.rating)}${kindLine(place, metersTo(place))}</small></span></button>${button}</article>`;
  };
  const town = ({ name, area }, index) => {
    const open = `data-act="town" data-index="${index}"`;
    return `<article class="m-result"><button class="m-open" ${open}><span class="m-copy"><b>${escapeHtml(name)}</b><small>${escapeHtml(area)}</small></span></button><button class="m-add" ${open}>선택</button></article>`;
  };
  $(".m-results").innerHTML = search.places.length && mode === "destination" ? `<div class="m-towns">${search.places.map(town).join("")}</div>` : search.places.length
    ? `<div class="m-info"><span>검색 결과 ${search.places.length}곳</span>${inKorea() ? "" : sortMenu(search.sort, ["NEAR", "RATING"], false)}</div>${sortBy(search.places, inKorea() ? "NEAR" : search.sort).map(row).join("")}`
    : `<p class="m-hint">${search.message || hint}</p>`;
}

async function runSearch() {
  const query = search.query;
  const view = stack.findLast(({ name }) => name === "SEARCH");
  if (!view) return;
  const { mode } = view;
  const forTown = mode === "destination";
  const byNaver = !forTown && inKorea();
  Object.assign(search, { places: [], message: query && "찾는 중" });
  if (currentView().name === "SEARCH") drawResults();
  if (!query) return;
  let next;
  try {
    const found = byNaver ? await findNaverPlaces(query, mode === "start") : await needMaps() && await (forTown ? findDestinations(query) : findPlaces(query, ["rating"]));
    next = !found ? { message: "지도 연결이 안 돼서 지금은 찾을 수 없어요" } : {
      message: "찾는 곳이 없어요",
      places: forTown || byNaver ? found : found.filter((source) => source.location).map((source) => ({
        source, placeId: source.id, name: source.displayName || "이름 없음", address: source.formattedAddress || "", rating: Number(source.rating) || null,
        location: { lat: source.location.lat(), lng: source.location.lng() }, category: inferCategory(`${query} ${source.displayName || ""}`, source.primaryType),
      })),
    };
  } catch (error) {
    console.error(error);
    next = { places: [], message: "찾지 못했어요. 잠시 뒤 다시 해 주세요" };
  }
  if (query !== search.query || !stack.includes(view)) return;
  Object.assign(search, next);
  if (currentView().name === "SEARCH") drawResults();
}

function savePlace({ source, ...place }, message) {
  if (savedPlace(placeKey(place))) return true;
  const added = change(() => state.wishlist.push({ ...place, isHotel: false }), message);
  if (added) fillMissingPlaces();
  return added;
}

function chooseResult(place) {
  const { mode, day } = currentView();
  if (!mode) {
    if (savePlace(place, `${josa(place.name, "을/를")} 추가했어요`) && stack.some((view) => view.shared)) back(stack.length);
    return;
  }
  const { source, ...plain } = place;
  const done = mode === "hotel"
    ? savePlace({ ...plain, category: "숙소", group: undefined }) && setHotel(plain)
    : setStart(day, { ...plain, isHotel: false, isFixed: true, fixedRole: null });
  if (done) back();
}

async function chooseTown(town) {
  const view = currentView();
  const target = draft;
  if (view.choosing) return;
  view.choosing = true;
  try {
    const destination = await destinationOf(town);
    if (currentView() !== view) return;
    target.destination = destination;
    if (!target.edit && (!target.name || target.name === target.townName)) target.name = target.townName = `${town.name.slice(0, 27)} 여행`;
    back();
  } catch (error) {
    console.error(error);
    view.choosing = false;
    toast("여행지를 고르지 못했어요");
  }
}

function setHotel(place) {
  return change(() => {
    state.selectedHotel = normalizeSelectedHotel(place);
    state.days.forEach((day) => { day.stops = day.stops.map((stop) => stop.isHotel ? hotelStop(place) : stop); });
  });
}

function setStart(dayIndex, stop) {
  return change(() => {
    const day = state.days[dayIndex];
    const rest = day.stops.slice(startOf(day) ? 1 : 0);
    if (rest[0]?.isHotel && isSamePlace(rest[0], stop)) rest.shift();
    day.stops = [stop, ...rest];
    closeStop();
  });
}

function airportStop() {
  const known = state.days.flatMap((day) => day.stops).find((stop) => stop.fixedRole === "airport_arrival");
  if (known) return known;
  return straightDistance(AIRPORT.location, getHotelStop()?.location || tripCenter()) < 150000 ? AIRPORT : null;
}

function hotels() {
  const seen = new Set();
  return [state.selectedHotel, ...state.days.flatMap((day) => day.stops), ...state.wishlist]
    .filter((place) => place?.location && !place.isCustom && (place.isHotel || place.category === "숙소") && !seen.has(placeKey(place)) && seen.add(placeKey(place)));
}

function tripView() {
  const hotel = getHotelStop();
  const picking = infoOpen === "hotel";
  const hotelBox = picking ? `<div class="m-panel m-choices">${hotels().map((place, index) => choice(place, place.address, isSamePlace(place, hotel), "hotel", `data-index="${index}"`)).join("")}<hr />${more("숙소 추가", "findHotel")}</div>` : NONE;
  return [
    sky(),
    titleBar(),
    `<div class="m-trips"><div class="m-place m-trip">${cover(state.tripPhoto)}<div class="m-copy"><div class="m-name"><b>${escapeHtml(state.tripName)}</b><button class="m-memo" data-act="editTrip" aria-label="여행 수정">${PENCIL}</button></div><small>${tripWhen(state.startDate, state.days.length)}</small></div><i class="m-picked on">${svg("체크")}</i></div>${otherTrips("openTrip")}</div>`,
    `<div class="m-pair"><button class="m-line-button" data-act="newTrip">새 여행 만들기</button><button class="m-line-button" data-act="joinTrip">링크로 참여하기</button></div>`,
    `<hr class="m-wide" />`,
    `<h3>${escapeHtml(state.tripName)}</h3>`,
    `<button class="m-hotel" data-act="info" data-info="hotel" aria-expanded="${picking}">${photo(hotel || { isHotel: true }, true)}<span><small>숙소</small><b>${escapeHtml(hotel?.name || "어디서 묵으세요?")}</b></span><i>${picking ? "닫기" : hotel ? "바꾸기" : "고르기"}</i></button>`,
    hotelBox,
    `<button class="m-invite" data-act="share">${POP}<span><b>일행 초대하기</b><small>공유 링크 복사</small></span>${svg("복사")}</button>`,
    foot(),
  ];
}

const cover = (uri) => `<span class="m-photo">${uri ? `<img src="${uri}" alt="" />` : svg("여행")}</span>`;
const tripWhen = (start, days) => start ? `${dateText(start, days)}, ${days === 1 ? "하루" : `${days}일간`}` : "날짜 미정";
const tripRow = (act, { id, name, tripPhoto, startDate, days }) => `<button class="m-place m-trip" data-act="${act}" data-id="${escapeHtml(id)}">${cover(tripPhoto)}<span class="m-copy"><b>${escapeHtml(name || "이름 없는 여행")}</b><small>${tripWhen(startDate, days)}</small></span><i class="m-picked"></i></button>`;
const otherTrips = (act) => trips.filter((trip) => trip.id !== activeTripId).map((trip) => tripRow(act, trip)).join("");
const sharedView = ({ place }) => [
  backBar(escapeHtml(place || "공유한 장소")),
  `<h3>어느 여행에 추가할까요?</h3>`,
  `<div class="m-trips">${tripRow("shareTo", { ...state, id: "", name: state.tripName, days: state.days.length })}${otherTrips("shareTo")}</div>`,
  foot(),
];
const coverField = () => `<div class="m-cover-field"><label class="m-cover">${cover(draft.photo)}<b>${draft.photo ? "사진 바꾸기" : "사진 추가"}</b><input type="file" accept="image/*" /></label>${draft.photo ? `<button type="button" class="m-cover-off">사진 삭제</button>` : ""}</div>`;
const pickButton = (act, value, empty) => `<button type="button" class="m-date ${value ? "" : "m-gray"}" data-act="${act}">${value || empty}</button>`;
const dateButton = () => pickButton("dates", draft.start && tripWhen(draft.start, draft.days), "날짜 고르기");
const townButton = () => pickButton("destination", escapeHtml(draft.destination?.name), "어디로 가세요?");

const listsTrips = () => ["TRIP", "SHARED"].includes(currentView().name);

function loadTrips() {
  tripReady.then(() => supabase ? listTrips() : trips).then((list) => { trips = list; if (listsTrips()) draw(); }, () => toast("여행 목록을 불러오지 못했어요"));
}

function openEdit() {
  ask({
    title: "여행 수정", label: "저장", action: saveTrip,
    fields: `${coverField()}<label class="m-field">여행지${townButton()}</label><label class="m-field">여행 이름<input name="name" required autocomplete="off" maxlength="30" pattern=".*\\S.*" enterkeyhint="done" value="${escapeHtml(draft.name)}" /></label><label class="m-field">날짜${dateButton()}</label>`,
    foot: `<button type="button" class="m-remove">여행 삭제</button>`,
  });
  const leave = (next) => () => {
    draft.name = confirmBox.querySelector("[name=name]").value;
    confirmBox.onclose = () => next();
    confirmBox.close();
  };
  for (const act of ["dates", "destination"]) confirmBox.querySelector(`[data-act=${act}]`).onclick = leave(actions[act]);
  confirmBox.querySelector(".m-remove").onclick = leave(askRemove);
}

async function askRemove() {
  const failed = (error) => { console.error(error); toast("여행을 삭제하지 못했어요"); };
  try {
    const shared = await countTripMembers() > 1;
    ask({
      title: `${escapeHtml(josa(state.tripName, "을/를"))} 삭제할까요?`, note: shared ? "일행에게는 그대로 남아요" : "되돌릴 수 없어요", label: "삭제", danger: true, cancel: openEdit,
      action: () => leaveTrip().catch(failed),
    });
  } catch (error) {
    failed(error);
  }
}

function pushDay() {
  state.days.push({ stops: [] });
}

function saveTrip(data) {
  draft.name = data.get("name").trim();
  const { name, photo, tripCover, tripCoverY, start, days, picked, destination } = draft;
  const count = state.days.length;
  const gone = picked ? state.days.slice(days).flatMap((day) => day.stops) : [];
  const places = gone.filter(isVisit).length;
  const action = () => change(() => {
    Object.assign(state, { tripName: name, tripPhoto: photo, tripCover, tripCoverY, destination });
    closeStop();
    if (!picked) return;
    state.startDate = start;
    while (state.days.length > days) removeDay(state, state.days.length - 1);
    while (state.days.length < days) pushDay();
    state.activeDay = Math.min(state.activeDay, days - 1);
  }, "여행을 수정했어요");
  if (gone.every((stop) => stop.isFixed)) return action();
  ask({ title: `${days + 1}일차${count - days > 1 ? `부터 ${count}일차까지` : "를"} 삭제할까요?`, note: places ? `장소 ${places}곳은 모아 둔 곳에 남아요` : "", label: "삭제", danger: true, action, cancel: openEdit });
}

function squarePhoto(image, size, quality) {
  const edge = Math.min(image.width, image.height);
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  const paper = canvas.getContext("2d");
  paper.imageSmoothingQuality = "high";
  paper.fillStyle = "#fff";
  paper.fillRect(0, 0, size, size);
  paper.drawImage(image, (image.width - edge) / 2, (image.height - edge) / 2, edge, edge, 0, 0, size, size);
  return canvas.toDataURL("image/jpeg", quality);
}

document.addEventListener("change", async (event) => {
  const box = event.target.closest(".m-cover-field");
  const file = event.target.files?.[0];
  if (!box || !file) return;
  const target = draft;
  const save = box.closest("form").querySelector(".m-main");
  target.file = file;
  save.disabled = true;
  try {
    const image = await createImageBitmap(file);
    if (target.file !== file) return;
    Object.assign(target, { photo: squarePhoto(image, 168, .75), tripCover: squarePhoto(image, 640, .6), tripCoverY: 50 });
    box.outerHTML = coverField();
  } catch (error) {
    console.error(error);
    if (target.file === file) box.querySelector("b").textContent = "이 사진은 쓸 수 없어요";
  } finally {
    if (target.file === file) save.disabled = false;
  }
});

document.addEventListener("click", (event) => {
  const box = event.target.closest(".m-cover-off")?.closest(".m-cover-field");
  if (!box) return;
  Object.assign(draft, { file: null, photo: "", tripCover: "", tripCoverY: 50 });
  const form = box.closest("form");
  form.querySelector(".m-main").disabled = false;
  box.outerHTML = coverField();
  form.querySelector("[type=file]").focus();
});

function datesView({ first, start, end }) {
  const last = end || start;
  const limit = `${new Date().getFullYear() + 2}-01-01`;
  const months = [];
  for (let month = monthOf(first); month.first < limit; month = monthOf(addDays(month.first, month.days))) months.push(month);
  const day = (month, index) => {
    const date = addDays(month.first, index);
    const inside = Boolean(start) && date >= start && date <= last;
    return `<button class="m-day ${inside ? "in" : ""} ${date === start ? "first" : ""} ${date === last ? "last" : ""}" ${index ? "" : `style="grid-column-start: ${month.weekday + 1}"`} data-act="date" data-date="${date}" aria-label="${dateText(date, 1)}" aria-pressed="${inside}"><span>${index + 1}</span></button>`;
  };
  const label = start ? `${dateText(start, daysBetween(start, last) + 1)}로 정하기` : "첫날과 마지막 날을 골라 주세요";
  return `${backBar("날짜")}<div class="m-week">${[..."일월화수목금토"].map((name) => `<span>${name}</span>`).join("")}</div>
    ${months.map((month) => `<section class="m-month"><h3>${month.title}</h3><div>${Array.from({ length: month.days }, (_, index) => day(month, index)).join("")}</div></section>`).join("")}${foot(`<button class="m-main" data-act="setDates" ${start ? "" : "disabled"}>${label}</button>`)}`;
}

const field = (label, attributes) => `<label>${label}<input required autocomplete="off" ${attributes} /></label>`;
const PIN_INPUT = 'name="pin" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" placeholder="0000"';
const pinField = (hint, pin = "") => `${field("PIN 숫자 4자리", `${PIN_INPUT} value="${escapeHtml(pin)}"`)}<p class="m-hint">${hint}</p>`;
const formView = (title, name, fields, label) => `${backBar(title)}<form class="m-form" data-form="${name}">${fields}${foot(`<button class="m-main">${label}</button>`)}</form>`;

const VIEWS = {
  PLACES: placesView,
  CANDIDATES: placesView,
  COVER: coverView,
  PICKED: pickedView,
  PLAN: planView,
  DETAIL: detailView,
  SEARCH: searchView,
  TRIP: tripView,
  SHARED: sharedView,
  DATES: datesView,
  NEW: () => formView("새 여행 만들기", "new", `${coverField()}<label>여행지${townButton()}</label>${field("여행 이름", `name="name" maxlength="30" pattern=".*\\S.*" placeholder="교토 여행" value="${escapeHtml(draft.name)}"`)}<label>날짜${dateButton()}</label>${pinField("일행이 링크로 들어올 때 물어봐요", draft.pin)}`, "만들기"),
  JOIN: ({ link = "" }) => formView("링크로 참여하기", "join", field("받은 링크", `name="link" inputmode="url" placeholder="여행 링크 붙여넣기" value="${escapeHtml(link)}"`) + pinField("링크를 보낸 사람에게 물어보세요"), "참여하기"),
};

function openSearch(mode, day, query = "") {
  clearTimeout(searchTimer);
  Object.assign(search, { query, places: [], message: query && "찾는 중" });
  open("SEARCH", { mode, day });
  if (query) return;
  $("input").focus();
  if (mode === "destination" || !inKorea()) needMaps();
}

export function askTrip(place) {
  open("SHARED", { place });
  loadTrips();
}

export async function addShared(name) {
  openSearch("", undefined, name);
  const view = Object.assign(currentView(), { shared: true });
  const left = () => currentView() !== view || search.query !== name;
  if (!name) return toast("장소 이름을 읽지 못했어요. 이름으로 찾아 주세요");
  if (state.destination && !inKorea()) needMaps();
  await tripReady;
  if (left()) return;
  if (activeTripId && !cloudReady) {
    search.message = "";
    return drawResults();
  }
  await runSearch();
  const bare = (text) => text.replace(/\s/g, "");
  const same = search.places.filter((place) => bare(place.name) === bare(name));
  if (left() || same.length !== 1 || straightDistance(same[0].location, tripCenter()) > 200000) return;
  if (!savedPlace(placeKey(same[0]))) return chooseResult(same[0]);
  toast(`${josa(name, "은/는")} 이미 모아 둔 곳이에요`);
  back(stack.length);
}

function addStops(dayIndex, stops) {
  const day = state.days[dayIndex];
  const hotel = getHotelStop();
  if (hotel && !startOf(day)) day.stops.unshift(hotelStop(hotel));
  stops.forEach((stop) => day.stops.splice(moveInsertionBounds(dayIndex).maximum, 0, { ...stop, isHotel: false, isFixed: false }));
}

function putPlaces(places) {
  const done = change(() => {
    addStops(pickDay, places);
    picks = [];
    closeStop();
    tab = "PLAN";
    state.activeDay = pickDay;
  }, `${pickDay + 1}일차에 ${places.length}곳 넣었어요`);
  if (done) stack.length ? back(stack.length) : scrollTo(0, 0);
}

function applyFilter(next) {
  Object.assign(currentView().name === "SEARCH" ? search : filter, next);
  menuOpen = false;
  stopTurning();
  $(".m-pager")?.scrollTo(0, 0);
  draw();
}

const actions = {
  back: () => back(),
  tab(data) {
    if (tab === data.tab && !stack.length) return;
    tab = data.tab;
    if (tab !== "PLACES") picks = [];
    ordering = false;
    infoOpen = "";
    closeStop();
    if (tab === "TRIP") loadTrips();
    if (stack.length) return back(stack.length);
    draw();
    scrollTo(0, 0);
  },
  group: (data) => applyFilter({ group: data.group, kind: "전체" }),
  kind: (data) => applyFilter({ kind: data.kind }),
  sort: (data) => applyFilter({ sort: data.value }),
  card: (data) => applyFilter({ card: filter.card === data.value ? null : data.value }),
  page(data) {
    const pager = $(".m-pager");
    stopTurning();
    pager.scrollLeft = data.page * pager.clientWidth;
    syncDots();
  },
  menu() { menuOpen = !menuOpen; draw(); },
  pick(data) {
    if (!picks.length) pickDay = state.activeDay;
    picks = picks.includes(data.key) ? picks.filter((key) => key !== data.key) : [...picks, data.key];
    syncPicks();
  },
  pickDay(data) {
    pickDay = Number(data.day);
    if (currentView().name === "DETAIL") draw();
    else syncPicks();
  },
  picked: () => open("PICKED", { keys: [...picks] }),
  put() { putPlaces(currentView().name === "DETAIL" ? [savedPlace(currentView().key) || currentView().place] : picks.map(savedPlace)); },
  detail(data) { if (!picks.length) pickDay = state.activeDay; open("DETAIL", { key: data.key, place: savedPlace(data.key) }); },
  search: () => openSearch(),
  openCover: () => open("COVER", { y: state.tripCoverY }),
  saveCover() {
    const { y } = currentView();
    if (change(() => { state.tripCoverY = y; }, "사진 위치를 바꿨어요")) back();
  },
  day(data) { ordering = false; closeStop(); switchDay(Number(data.day)); },
  addDay() {
    const day = state.days.length + 1;
    const action = () => change(() => {
      pushDay();
      state.activeDay = state.days.length - 1;
      closeStop();
    }, `${day}일차를 추가했어요`);
    ask({ title: `${day}일차를 추가할까요?`, label: "추가", action });
  },
  removeDay() {
    const index = state.activeDay;
    const count = state.stops.filter(isVisit).length;
    const action = () => change(() => {
      removeDay(state, index);
      state.activeDay = Math.min(index, state.days.length - 1);
      closeStop();
    }, `${index + 1}일차를 삭제했어요`);
    ask({ title: `${index + 1}일차를 삭제할까요?`, note: count ? `장소 ${count}곳은 모아 둔 곳에 남아요` : "", label: "삭제", danger: true, action });
  },
  addFree() {
    const action = (data) => {
      const name = data.get("name").trim();
      const location = { ...(getHotelStop()?.location || tripCenter()) };
      change(() => { addStops(state.activeDay, [{ isCustom: true, name, placeId: null, address: "", location }]); closeStop(); }, `${josa(name, "을/를")} 추가했어요`);
    };
    ask({ title: "자유 일정 추가", label: "추가", action, fields: `<input class="m-text" name="name" required pattern=".*\\S.*" maxlength="30" autocomplete="off" enterkeyhint="done" placeholder="예) 자유시간" aria-label="자유 일정 이름" />` });
  },
  order() { ordering = !ordering; closeStop(); draw(); },
  stop(data) {
    const index = Number(data.index);
    const next = openStop === index ? -1 : index;
    closeStop();
    openStop = next;
    draw();
  },
  memo(data) {
    const index = Number(data.index);
    const stop = state.stops[index];
    const next = memo?.index === index ? null : { index, key: placeKey(stop), edit: !stop.note };
    closeStop();
    memo = next;
    draw();
    $("[name=note]")?.focus();
  },
  editMemo() { memo.edit = true; draw(); $("[name=note]").focus(); },
  stopDetail({ index, order }) { const stop = state.stops[index]; const place = order ? stop.alternatives[order] : stop; open("DETAIL", { key: placeKey(place), place, from: "PLAN" }); },
  moveTo(data) {
    const day = Number(data.day);
    if (day === state.activeDay) return;
    const { name } = state.stops[openStop];
    change(() => {
      const [stop] = state.stops.splice(openStop, 1);
      state.days[day].stops.splice(moveInsertionBounds(day).maximum, 0, stop);
      closeStop();
    }, `${josa(name, "을/를")} ${day + 1}일차로 옮겼어요`);
  },
  removeStop() {
    const { name } = state.stops[openStop];
    change(() => { state.stops.splice(openStop, 1); closeStop(); }, `${josa(name, "을/를")} 삭제했어요`);
  },
  addCandidate() {
    const stop = state.stops[openStop];
    const kept = picks;
    picks = [];
    open("CANDIDATES", { index: openStop, key: placeKey(stop), title: stop.name, kept });
  },
  putCandidates() {
    const stop = findStop(candidateView());
    if (!stop) return toast(MOVED);
    const places = picks.map((pick) => ({ ...savedPlace(pick), isHotel: false, isFixed: false }));
    if (change(() => { stop.alternatives = [...(stop.alternatives || []), ...places]; })) back(stack.length);
  },
  swap(data) {
    const { alternatives, ...current } = state.stops[openStop];
    const order = Number(data.order);
    const next = alternatives[order];
    change(() => {
      state.stops[openStop] = { ...next, isHotel: false, isFixed: false, alternatives: alternatives.map((place, index) => index === order ? current : place) };
      closeStop();
    }, `${josa(next.name, "으로/로")} 바꿨어요`);
  },
  editKind({ key }) {
    const place = savedPlace(key);
    const now = groupOf(place);
    const groups = GROUPS.slice(1).map((group) => `<label><input type="radio" name="group" value="${group}" ${group === now ? "checked" : ""} />${group}</label>`).join("");
    const action = (data) => {
      const target = savedPlace(key);
      if (!target) return toast(MOVED);
      const group = data.get("group");
      const category = data.get("kind").trim() || group;
      change(() => setCategory(target, category, groupOf({ category }) === group ? undefined : group), "분류를 바꿨어요");
    };
    ask({
      title: "분류 바꾸기", note: escapeHtml(place.name), label: "저장", action,
      fields: `<fieldset><legend>대분류</legend>${groups}</fieldset><label class="m-field">소분류<input name="kind" autocomplete="off" maxlength="12" enterkeyhint="done" placeholder="비우면 대분류로 저장" value="${escapeHtml(kindOf(place.category))}" /></label>`,
    });
  },
  removePlace() {
    const place = savedPlace(currentView().key);
    if (change(() => { state.wishlist = state.wishlist.filter((item) => item !== place); }, `${josa(place.name, "을/를")} 삭제했어요`)) back();
  },
  addDetail: () => chooseResult(currentView().place),
  addResult: (data) => chooseResult(search.places.find((place) => place.placeId === data.id)),
  async result(data) {
    const place = search.places.find((item) => item.placeId === data.id);
    if (currentView().mode) return chooseResult(place);
    if (!picks.length) pickDay = state.activeDay;
    open("DETAIL", { key: placeKey(place), place, from: "SEARCH" });
    if (place.placeDetailsChecked || savedPlace(placeKey(place))) return;
    try {
      await place.source.fetchFields({ fields: DETAIL_FIELDS });
      Object.assign(place, placeDetails(place.source), { placeDetailsChecked: true });
    } catch (error) {
      console.error(error);
    }
    if (currentView().place === place) draw();
  },
  trip() {
    actions.tab({ tab: "TRIP" });
    actions.info({ info: "hotel" });
  },
  openTrip: (data) => openTrip(data.id),
  shareTo({ id }) {
    const { place } = currentView();
    if (id) handOver(id, place);
    else addShared(place);
  },
  map() {
    const places = routeStops();
    const android = /Android/.test(navigator.userAgent);
    if (inKorea() && !android && !/iPhone|iPad/.test(navigator.userAgent)) return toast("네이버 지도 앱이 있는 폰에서 열 수 있어요");
    const { url, count } = routeLink(places, { korea: inKorea(), android, page: location.origin + location.pathname });
    if (count < places.length) toast(`지도에는 앞에서부터 ${count}곳만 열 수 있어요`);
    if (inKorea()) location.href = url;
    else window.open(url, "_blank", "noopener");
  },
  newTrip() { draft = { name: "", pin: "", photo: "", destination: null, start: null, days: 1 }; open("NEW"); },
  editTrip() { draft = { edit: true, name: state.tripName, photo: state.tripPhoto, tripCover: state.tripCover, tripCoverY: state.tripCoverY, destination: state.destination, start: state.startDate, days: state.days.length }; openEdit(); },
  destination: () => openSearch("destination"),
  town: (data) => chooseTown(search.places[Number(data.index)]),
  dates() {
    const { start, days } = draft;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
    open("DATES", { start, end: start && addDays(start, days - 1), first: start && start < today ? monthOf(start).first : today });
    $(".m-day.first")?.closest(".m-month").scrollIntoView();
  },
  date({ date }) {
    const view = currentView();
    if (!view.start || view.end || date < view.start) Object.assign(view, { start: date, end: null });
    else if (daysBetween(view.start, date) >= MAX_DAYS) return toast(`${MAX_DAYS}일까지 고를 수 있어요`);
    else view.end = date;
    draw();
  },
  setDates() {
    const { start, end } = currentView();
    Object.assign(draft, { start, days: end ? daysBetween(start, end) + 1 : 1, picked: true });
    back();
  },
  joinTrip: () => open("JOIN"),
  info(data) { infoOpen = infoOpen === data.info ? "" : data.info; draw(); },
  hotel: (data) => setHotel(hotels()[Number(data.index)]),
  findHotel: () => openSearch("hotel"),
  from() { const next = !fromOpen; closeStop(); fromOpen = next; draw(); },
  start(data) { if (data.kind === "same") actions.from(); else setStart(state.activeDay, data.kind === "hotel" ? hotelStop(getHotelStop()) : { ...airportStop() }); },
  findStart: () => openSearch("start", state.activeDay),
  share() {
    if (!supabase || (activeTripId && !cloudReady)) return toast("아직 공유에 연결되지 않았어요");
    if (activeTripId) return actions.copyLink();
    ask({
      title: "공유 시작하기", note: "일행이 링크로 들어올 때 물어봐요", label: "공유", action: async (data) => { if (await shareTrip(data.get("pin"))) actions.copyLink(); },
      fields: `<label class="m-field">PIN 숫자 4자리<input required autocomplete="off" ${PIN_INPUT} /></label>`,
    });
  },
  copyLink() {
    navigator.clipboard.writeText(location.href).then(() => toast("공유 링크를 복사했어요"), () => toast("링크를 복사하지 못했어요"));
  },
};

const forms = {
  memo(data) {
    const stop = findStop(memo);
    memo = null;
    if (!stop) toast(MOVED);
    else change(() => { stop.note = data.get("note").trim(); });
    draw();
  },
  async new(data) {
    if (!draft.destination) throw new Error("여행지를 골라 주세요");
    await createTrip(data.get("name").trim(), data.get("pin"), { days: draft.days, startDate: draft.start, tripPhoto: draft.photo, tripCover: draft.tripCover, tripCoverY: draft.tripCoverY, destination: draft.destination });
  },
  async join(data) {
    const tripId = tripIdOf(data.get("link").trim());
    if (!tripId) throw new Error("링크를 다시 확인해 주세요");
    if (!await joinTrip(tripId, data.get("pin"))) throw new Error("PIN이 맞지 않아요");
    openTrip(tripId);
  },
};

root.addEventListener("click", (event) => {
  if (!pulled || !event.detail) return;
  pulled = false;
  event.preventDefault();
  event.stopPropagation();
}, true);

root.addEventListener("click", (event) => {
  if (menuOpen && !event.target.closest(".m-sort")) return actions.menu();
  const target = event.target.closest("[data-act]");
  if (target) actions[target.dataset.act](target.dataset);
});

root.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  if (form.dataset.form === "memo") return forms.memo(data);
  if (!supabase) return toast("공유에 연결되지 않아 지금은 할 수 없어요");
  const button = form.querySelector(".m-main");
  button.disabled = true;
  try {
    await forms[form.dataset.form](data);
  } catch (error) {
    toast(error.message);
    button.disabled = false;
  }
});

root.addEventListener("input", (event) => {
  if (event.target.name && event.target.form?.dataset.form === "new") draft[event.target.name] = event.target.value;
  if (event.target.type !== "search") return;
  search.query = event.target.value.trim();
  clearTimeout(searchTimer);
  searchTimer = setTimeout(runSearch, 500);
});

root.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.type === "search") {
    clearTimeout(searchTimer);
    runSearch();
    event.target.blur();
  }
  const step = { ArrowUp: -1, ArrowDown: 1 }[event.key];
  if (!step || !event.target.matches(".m-grip, .m-veil")) return;
  event.preventDefault();
  if (event.target.matches(".m-veil")) return moveCover(currentView().y - step * 5);
  const index = Number(event.target.dataset.index);
  moveStop(index, index + step);
  $(`.m-grip[data-index="${index + step}"]`)?.focus();
});

root.addEventListener("focusout", () => setTimeout(() => { if (drawWaiting && !drag && !isTyping()) draw(); }));

root.addEventListener("scroll", (event) => { if (event.target.matches?.(".m-pager")) syncDots(); }, true);

root.addEventListener("error", (event) => {
  if (event.target.dataset?.icon) event.target.outerHTML = svg(event.target.dataset.icon);
}, true);

root.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary) return;
  const strip = event.button === 0 && event.target.closest(event.pointerType === "mouse" ? ".m-tabs, .m-days, .m-pills, .m-pager" : ".m-pager");
  pulled = false;
  pull = strip ? { strip, x: event.clientX, y: event.clientY, trail: [] } : null;
  if (pull && turning?.strip === strip && Math.abs(turningLeft() - turning.target) > 20) {
    pull.caught = turning.target;
    holdTurning();
  }
});

root.addEventListener("pointerdown", (event) => {
  const frame = event.isPrimary && !event.button && event.target.closest(".m-veil") && $(".m-frame");
  if (frame) slide = { y: event.clientY, from: currentView().y, room: frame.firstChild.offsetHeight - frame.offsetHeight };
});
addEventListener("pointermove", (event) => { if (slide && event.isPrimary) moveCover(slide.from - (event.clientY - slide.y) / slide.room * 100); });
for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (event) => {
    if (!slide || !event.isPrimary) return;
    slide = null;
    if (drawWaiting) render();
  });
}

root.addEventListener("dragstart", (event) => { if (pull) event.preventDefault(); });

addEventListener("pointermove", (event) => {
  if (!pull || !event.isPrimary) return;
  const moved = event.clientX - pull.x;
  pull.trail.push({ x: event.clientX, time: event.timeStamp });
  if (!pulled) {
    if (Math.abs(moved) < Math.max(5, Math.abs(event.clientY - pull.y))) return;
    const target = turning?.strip === pull.strip ? turning.target : null;
    if (turning) holdTurning();
    pull.left = pull.strip.scrollLeft;
    pull.from = pull.caught ?? target ?? pull.left;
    pull.strip.style.scrollSnapType = "none";
    pulled = true;
  }
  pull.strip.scrollLeft = pull.left - moved;
});

root.addEventListener("touchmove", (event) => { if (pull && pulled && event.cancelable) event.preventDefault(); }, { passive: false });

for (const type of ["pointerup", "pointercancel"]) {
  addEventListener(type, (event) => {
    if (!event.isPrimary) return;
    if (pulled && pull?.strip.matches(".m-pager")) turnPage(pull, type === "pointerup" ? event.clientX : pull.x, event.timeStamp);
    else if (pull?.caught !== undefined) {
      pulled = true;
      turnPage({ ...pull, from: pull.strip.scrollLeft }, pull.x, event.timeStamp);
    }
    pull = null;
    if (drawWaiting && !turning) render();
  });
}

const turningLeft = () => glideTo(turning.start, turning.target, turning.motion.currentTime ?? 0);

function holdTurning() {
  const { strip, motion } = turning;
  const left = turningLeft();
  motion.cancel();
  turning = null;
  strip.scrollLeft = left;
}

function stopTurning() {
  if (!turning) return;
  turning.motion.cancel();
  turning.strip.style.scrollSnapType = "";
  turning = null;
}

function turnPage({ strip, from, x, trail }, end, now) {
  if (strip !== $(".m-pager")) {
    strip.style.scrollSnapType = "";
    return;
  }
  const width = strip.clientWidth;
  const recent = trail.filter(({ time }) => now - time < 80);
  const speed = recent.length ? (end - recent[0].x) / Math.max(8, now - recent[0].time) : 0;
  const frame = recent.length > 1 ? Math.min(17, Math.max(8, (recent.at(-1).time - recent[0].time) / (recent.length - 1))) : 16;
  const target = Math.max(0, Math.min(strip.scrollWidth - width, (Math.round(from / width) + pagesTurned(end - x, speed, width, frame)) * width));
  const start = strip.scrollLeft;
  const places = [start];
  while (places.at(-1) !== target) {
    if (places.length > 300) throw new Error("RULE 넘기기 계산이 끝나지 않음");
    places.push(glideTo(start, target, places.length * 16));
  }
  fillPages(Math.floor(Math.min(start, target) / width), Math.ceil(Math.max(start, target) / width));
  strip.scrollLeft = target;
  const motion = strip.firstChild.animate(places.map((left) => ({ transform: `translateX(${target - left}px)` })), (places.length - 1) * 16);
  motion.startTime = document.timeline.currentTime;
  const turn = turning = { strip, target, start, motion };
  motion.onfinish = () => {
    if (turning !== turn) return;
    stopTurning();
    syncDots();
    if (drawWaiting) render();
  };
  places.forEach((left, index) => {
    if (index && Math.round(left / width) !== Math.round(places[index - 1] / width)) setTimeout(() => { if (turning === turn) syncDots(); }, index * 16);
  });
}

function moveStop(from, to) {
  const { minimum, maximum } = moveInsertionBounds(state.activeDay, state.activeDay, from);
  const target = Math.min(maximum, Math.max(minimum, to));
  if (target === from || !change(() => state.stops.splice(target, 0, ...state.stops.splice(from, 1)))) draw();
}

root.addEventListener("pointerdown", (event) => {
  const grip = event.target.closest(".m-grip");
  if (!grip || drag || event.button) return;
  event.preventDefault();
  root.classList.add("m-dragging");
  root.setPointerCapture(event.pointerId);
  box.parts = null;
  const from = Number(grip.dataset.index);
  const rows = [...box.querySelectorAll(".m-stop")];
  const row = grip.closest(".m-stop");
  row.classList.add("m-drag");
  drag = { pointerId: event.pointerId, from, to: from, row, rows, y: event.clientY, startY: event.clientY + scrollY, ...moveInsertionBounds(state.activeDay, state.activeDay, from) };
  requestAnimationFrame(followDrag);
});

function followDrag() {
  if (!drag) return;
  const { from, row, rows, minimum, maximum } = drag;
  const edge = drag.y < 120 ? -8 : drag.y > innerHeight - 140 ? 8 : 0;
  if (edge) scrollBy(0, edge);
  const moved = drag.y + scrollY - drag.startY;
  const to = Math.min(maximum, Math.max(minimum, from + Math.round(moved / ROW_STEP)));
  row.style.transform = `translateY(${moved}px)`;
  if (to !== drag.to) {
    drag.to = to;
    const first = startOf(state) ? 1 : 0;
    for (const item of rows) {
      const index = Number(item.dataset.index);
      const shift = index === from ? to - from : index > from && index <= to ? -1 : index < from && index >= to ? 1 : 0;
      if (item !== row) item.style.transform = shift ? `translateY(${shift * ROW_STEP}px)` : "";
      const number = item.querySelector(".m-number");
      if (number.textContent) number.textContent = index + shift - first + 1;
    }
  }
  requestAnimationFrame(followDrag);
}

root.addEventListener("pointermove", (event) => { if (drag?.pointerId === event.pointerId) drag.y = event.clientY; });
for (const type of ["pointerup", "pointercancel"]) {
  root.addEventListener(type, (event) => {
    if (drag?.pointerId !== event.pointerId) return;
    const { from, to } = drag;
    drag = null;
    root.classList.remove("m-dragging");
    closeStop();
    if (type === "pointerup") moveStop(from, to);
    else draw();
  });
}
