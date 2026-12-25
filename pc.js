import {
  state, activeTripId, supabase, mapsReady, cloudReady, cloudSaveFailed, tripReady, saveState, saveToCloud, switchDay, refreshRoute,
  bootSupabase, shareTrip, listTrips, openTrip, tripIdOf, createTrip, setCloudUi, setMapStatus, findPlaces, DETAIL_FIELDS, placeDetails, placeMeta,
  inferCategory, setCategory, fillMissingPlaces, refreshHotelDistances, legOrigin, chooseRecommendedRoute, mapStopKey, moveInsertionBounds,
  normalizeSelectedHotel, distributeDayBudgets, getHotelStop, placeKey, isSamePlace, googlePlaceUrl, formatDistance, straightDistance, escapeHtml,
  DEFAULT_CENTER,
} from "./app.js";
import { isFree } from "./logic.js";

document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700&display=swap" }));

let map2d;
let map2dOverlays = [];
let mapDrawVersion = 0;
let selectedCandidate = null;
let movingStop = null;
let activeMainTab = "LIST";
let activeCategory = "전체";
let activeRouteCategory = "전체";
let alternativeTargetStopIndex = null;
let replacementTargetStopIndex = null;
let candidateViewMode = "DEFAULT";
let wishlistViewMode = "DEFAULT";
let wishlistPage = 1;
let lastSearchQuery = "";
let editingExpenseId = null;
let activeRankingPerson = null;
let activeExpenseDayFilter = null;
let activeExpenseCategoryFilter = null;
let ledgerPerPersonMode = false;
let customScheduleFormOpen = false;
let searchTimer;
let syncToastTimer;
let shownDays = "";
const els = Object.fromEntries([...document.querySelectorAll("[id]")].map((element) => [element.id, element]));
els.plannerPanel = document.querySelector(".planner-panel");
els.mapPanel = document.querySelector(".map-panel");
els.appShell = document.querySelector(".app-shell");

bindEvents();
tripReady.then(refreshExchangeRate);

function bindEvents() {
  els.startTime.addEventListener("change", () => {
    state.startTime = els.startTime.value;
    saveState();
    render();
  });
  els.placeSearch.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchPlaces(els.placeSearch.value.trim()), 280);
  });
  els.closeDialog.addEventListener("click", () => els.placeDialog.close());
  els.closeCandidateDialog.addEventListener("click", () => els.candidateDialog.close());
  els.favoriteCandidateButton.addEventListener("click", () => openCandidateDialog());
  els.addPlaceButton.addEventListener("click", addSelectedPlace);
  els.saveCandidateButton.addEventListener("click", saveSelectedCandidate);
  els.closeMoveStopDialog.addEventListener("click", () => els.moveStopDialog.close());
  els.cancelMoveStop.addEventListener("click", () => els.moveStopDialog.close());
  els.moveStopDay.addEventListener("change", () => updateMoveStopOrderOptions());
  els.moveStopForm.addEventListener("submit", moveStopToSchedule);
  els.stopEditTabs.querySelector('[data-stop-edit-tab="MOVE"]').addEventListener("click", () => {
    if (!movingStop) return;
    els.candidateDialog.close();
    openMoveStopDialog(movingStop.index);
  });
  els.moveStopEditTabs.querySelector('[data-move-stop-edit-tab="PLACE"]').addEventListener("click", () => {
    if (!movingStop) return;
    const index = movingStop.index;
    els.moveStopDialog.close();
    openStopEditDialog(index);
  });
  els.customScheduleButton.addEventListener("click", showCustomScheduleForm);
  els.returnHotelButton.addEventListener("click", openHotelDialog);
  els.closeHotelDialog.addEventListener("click", () => els.hotelDialog.close());
  els.cancelHotelDialog.addEventListener("click", () => els.hotelDialog.close());
  els.hotelForm.addEventListener("submit", saveHotelAndAddReturn);
  els.openGoogleRouteButton.addEventListener("click", openFullGoogleRoute);
  els.cloudButton.addEventListener("click", handleCloudButton);
  els.tripSwitchButton.addEventListener("click", openTripDialog);
  els.closeTripDialog.addEventListener("click", () => els.tripDialog.close());
  els.newTripForm.addEventListener("submit", createBlankTrip);
  els.joinTripForm.addEventListener("submit", openSharedTripLink);
  els.dayTabs.addEventListener("click", (event) => {
    const tab = event.target.closest("[data-day]");
    if (tab) switchDay(Number(tab.dataset.day));
  });
  els.addDayButton.addEventListener("click", addTravelDay);
  els.previousDay.addEventListener("click", () => switchDay(state.activeDay - 1));
  els.nextDay.addEventListener("click", () => switchDay(state.activeDay + 1));
  els.listTabButton.addEventListener("click", () => setMainTab("LIST"));
  els.routeTabButton.addEventListener("click", () => setMainTab("ROUTE"));
  els.ledgerTabButton.addEventListener("click", () => setMainTab("LEDGER"));
  els.expenseAddButton.addEventListener("click", () => openExpenseForm());
  for (const box of [els.expenseList, els.rankingDetails]) {
    box.addEventListener("click", (event) => {
      const edit = event.target.closest("[data-expense-edit]");
      if (edit) return editExpense(edit.dataset.expenseEdit);
      const remove = event.target.closest("[data-expense-remove]");
      if (!remove) return;
      state.expenses = state.expenses.filter((expense) => String(expense.id) !== remove.dataset.expenseRemove);
      saveState();
      renderLedger();
    });
  }
  for (const type of ["click", "keydown"]) {
    document.addEventListener(type, (event) => {
      const link = event.target.closest?.("[data-open-url]");
      const control = event.target.closest?.("button, select, input");
      if (!link || (control && control !== link && link.contains(control)) || (type === "keydown" && event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      event.stopPropagation();
      window.open(link.dataset.openUrl, "_blank", "noopener");
    }, true);
  }
  els.expenseCancelButton.addEventListener("click", closeExpenseForm);
  els.expenseForm.addEventListener("submit", saveExpense);
  els.participantAddButton.addEventListener("click", addParticipant);
  els.expenseCurrency.addEventListener("change", () => {
    els.expenseCurrencyUnit.textContent = els.expenseCurrency.value === "KRW" ? "원" : "엔";
  });
  document.addEventListener("input", (event) => {
    if (event.target.matches("[data-formatted-number]")) formatNumberInput(event.target);
  });
  els.ledgerAmountToggle.addEventListener("click", () => {
    ledgerPerPersonMode = !ledgerPerPersonMode;
    renderLedger();
  });
  els.totalBudgetInput.addEventListener("input", () => updateBudget("total", null, els.totalBudgetInput.value));
  els.dayBudgetInputs.addEventListener("change", (event) => {
    if (event.target.dataset.budgetDay !== undefined) updateBudget("day", Number(event.target.dataset.budgetDay), event.target.value);
  });
  els.categoryBudgetInputs.addEventListener("change", (event) => {
    if (event.target.dataset.budgetCategory) updateBudget("category", event.target.dataset.budgetCategory, event.target.value);
  });
  els.dailyExpenseSummary.addEventListener("click", (event) => {
    if (event.target.closest("[data-budget-category-add]")) addBudgetCategory();
  });
  els.categoryBudgetInputs.addEventListener("click", (event) => {
    const button = event.target.closest("[data-budget-category-remove]");
    if (button) removeBudgetCategory(button.dataset.budgetCategoryRemove);
  });
  els.routeCandidateFilters.addEventListener("wheel", scrollCandidateFiltersWithWheel, { passive: false });
  bindItineraryEvents();
  window.addEventListener("resize", () => { arrangeLedgerLayout(); if (activeMainTab === "LIST") renderWishlist(); });
}

function scrollCandidateFiltersWithWheel(event) {
  if (!window.matchMedia("(min-width: 801px) and (hover: hover) and (pointer: fine)").matches) return;
  if (els.routeCandidateFilters.scrollWidth <= els.routeCandidateFilters.clientWidth) return;
  if (Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
  event.preventDefault();
  els.routeCandidateFilters.scrollLeft += event.deltaY;
}

function setMainTab(tab) {
  activeMainTab = ["ROUTE", "LEDGER"].includes(tab) ? tab : "LIST";
  for (const [name, button, panel] of [["LIST", els.listTabButton, els.listPanel], ["ROUTE", els.routeTabButton, els.routePanel], ["LEDGER", els.ledgerTabButton, els.ledgerPanel]]) {
    button.classList.toggle("active", activeMainTab === name);
    button.setAttribute("aria-selected", String(activeMainTab === name));
    panel.classList.toggle("hidden", activeMainTab !== name);
  }
  const ledgerActive = activeMainTab === "LEDGER";
  els.mapPanel.classList.toggle("ledger-mode", ledgerActive);
  els.appShell.classList.toggle("list-mode", activeMainTab === "LIST");
  els.rankingPanel.classList.toggle("hidden", !ledgerActive);
  arrangeLedgerLayout();
  render();
  drawMap();
}

function arrangeLedgerLayout() {
  const desktopLedger = activeMainTab === "LEDGER" && window.innerWidth > 800;
  els.appShell.classList.toggle("ledger-desktop", desktopLedger);
  if (desktopLedger) {
    if (els.rankingPanel.parentElement !== els.plannerPanel) els.plannerPanel.appendChild(els.rankingPanel);
    if (els.ledgerPanel.parentElement !== els.mapPanel) els.mapPanel.appendChild(els.ledgerPanel);
    return;
  }
  if (els.ledgerPanel.previousElementSibling !== els.ledgerAnchor) els.ledgerAnchor.after(els.ledgerPanel);
  if (els.rankingPanel.previousElementSibling !== els.rankingAnchor) els.rankingAnchor.after(els.rankingPanel);
}

function updateDayUi() {
  shownDays = `${state.activeDay}/${state.days.length}`;
  els.dayTabs.innerHTML = state.days.map((_, index) => `<button class="day-tab ${index === state.activeDay ? "active" : ""}" data-day="${index}" role="tab" aria-selected="${index === state.activeDay}">${index + 1}일차</button>`).join("");
  els.dayTabs.querySelector(".day-tab.active")?.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
  els.previousDay.disabled = state.activeDay === 0;
  els.nextDay.disabled = state.activeDay === state.days.length - 1;
}

function addTravelDay() {
  const requested = prompt("추가할 일차 수를 입력하세요.", "1");
  if (requested === null) return;
  const count = Number(requested.trim());
  if (!Number.isInteger(count) || count < 1 || count > 30) return alert("1~30 사이의 숫자로 입력해 주세요.");
  for (let index = 0; index < count; index += 1) {
    state.days.push({ startTime: "10:00", stops: [], legs: [] });
    state.budgets.days.push(0);
    state.budgets.manualDays.push(false);
  }
  activeExpenseDayFilter = state.days.length - 1;
  saveState();
  switchDay(state.days.length - 1);
}

async function handleCloudButton() {
  if (!supabase || (activeTripId && !cloudReady)) return bootSupabase();
  if (cloudSaveFailed) return saveToCloud();
  if (activeTripId) {
    await navigator.clipboard.writeText(location.href);
    setCloudUi("공유 링크 복사 완료", "일행에게 링크와 참여 PIN을 함께 보내세요.", "링크 다시 복사");
    return;
  }
  const pin = prompt("일행과 공유할 숫자 4자리 PIN을 입력하세요.")?.trim();
  if (!pin) return;
  if (!/^\d{4}$/.test(pin)) return alert("PIN은 숫자 4자리로 입력해 주세요.");
  await shareTrip(pin);
}

export const askPin = () => prompt("이 여행의 참여 PIN을 입력하세요.");

async function openTripDialog() {
  if (!supabase) return alert("공유 서비스 연결이 완료된 뒤 다시 눌러 주세요.");
  els.tripDialog.showModal();
  await loadMyTrips();
}

async function loadMyTrips() {
  els.tripList.innerHTML = "<span>여행 목록을 불러오는 중…</span>";
  let trips;
  try {
    trips = await listTrips();
  } catch {
    els.tripList.innerHTML = `<span>여행 목록을 불러오지 못했습니다.</span>`;
    return;
  }
  if (!trips.length) {
    els.tripList.innerHTML = "<span>참여 중인 여행이 없습니다.</span>";
    return;
  }
  els.tripList.innerHTML = trips.map((trip) => {
    const updated = trip.updated_at ? new Intl.DateTimeFormat("ko-KR", { month: "numeric", day: "numeric" }).format(new Date(trip.updated_at)) : "";
    return `<button type="button" class="${trip.id === activeTripId ? "active" : ""}" data-trip-switch="${trip.id}"><strong>${escapeHtml(trip.name || "이름 없는 여행")}</strong><small>${trip.id === activeTripId ? "현재 여행" : `${updated} 수정`}</small></button>`;
  }).join("");
  els.tripList.querySelectorAll("[data-trip-switch]").forEach((button) => button.addEventListener("click", () => {
    if (button.dataset.tripSwitch === activeTripId) return els.tripDialog.close();
    openTrip(button.dataset.tripSwitch);
  }));
}

async function createBlankTrip(event) {
  event.preventDefault();
  const name = els.newTripName.value.trim();
  const pin = els.newTripPin.value.trim();
  if (!name) return;
  if (!/^\d{4}$/.test(pin)) return alert("PIN은 숫자 4자리로 입력해 주세요.");
  const submitButton = els.newTripForm.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  submitButton.textContent = "만드는 중…";
  try {
    await createTrip(name, pin);
  } catch (error) {
    submitButton.disabled = false;
    submitButton.textContent = "백지 여행 만들기";
    alert(error.message);
  }
}

function openSharedTripLink(event) {
  event.preventDefault();
  const tripId = tripIdOf(els.joinTripLink.value.trim());
  if (tripId) openTrip(tripId);
  else alert("올바른 여행 공유 링크를 입력해 주세요.");
}

export function showSyncToast() {
  clearTimeout(syncToastTimer);
  els.syncToast.classList.add("visible");
  syncToastTimer = setTimeout(() => els.syncToast.classList.remove("visible"), 2400);
}

async function searchPlaces(query) {
  lastSearchQuery = query;
  if (!query || !window.google) {
    els.searchResults.classList.add("hidden");
    return;
  }
  try {
    const places = await findPlaces(query);
    if (query === lastSearchQuery) showSearchResults(places);
  } catch (error) {
    console.error(error);
    els.searchResults.innerHTML = `<div class="search-result">검색하지 못했습니다. 정확한 장소명을 입력해 주세요.</div>`;
    els.searchResults.classList.remove("hidden");
  }
}

function showSearchResults(places) {
  els.searchResults.innerHTML = "";
  if (!places.length) {
    els.searchResults.innerHTML = `<div class="search-result">검색 결과가 없습니다.</div>`;
  }
  places.forEach((place) => {
    const button = document.createElement("button");
    button.className = "search-result";
    button.innerHTML = `<strong>${escapeHtml(place.displayName || "이름 없음")}</strong><span>${escapeHtml(place.formattedAddress || "")}</span>`;
    button.addEventListener("click", () => openCandidate(place));
    els.searchResults.append(button);
  });
  els.searchResults.classList.remove("hidden");
}

async function openCandidate(place) {
  const known = [...state.wishlist, ...state.days.flatMap((day) => day.stops)].find((item) => item.placeId === place.id && item.placeDetailsChecked);
  const detailsLoaded = known ? true : await place.fetchFields({ fields: DETAIL_FIELDS }).then(() => true, () => false);
  selectedCandidate = {
    ...placeDetails(place),
    ...(known ? placeMeta(known) : {}),
    name: place.displayName || "장소",
    placeDetailsChecked: detailsLoaded,
    category: known?.category || inferCategory(`${lastSearchQuery} ${place.displayName || ""}`, place.primaryType),
  };
  els.dialogName.textContent = selectedCandidate.name;
  els.dialogAddress.textContent = selectedCandidate.address;
  els.googleSearchLink.href = googlePlaceUrl(selectedCandidate);
  els.searchResults.classList.add("hidden");
  els.placeDialog.showModal();
}

async function addSelectedPlace() {
  if (!selectedCandidate) return;
  const fixedEnd = state.stops.findIndex((stop) => stop.fixedRole === "airport_departure");
  const candidate = { ...selectedCandidate, stayMinutes: 60, isHotel: false, isFixed: false };
  if (fixedEnd >= 0) state.stops.splice(fixedEnd, 0, candidate);
  else state.stops.push(candidate);
  els.placeDialog.close();
  els.placeSearch.value = "";
  await refreshRoute();
}

function saveSelectedCandidate() {
  if (!selectedCandidate) return;
  if (state.wishlist.some((place) => place.placeId === selectedCandidate.placeId)) {
    alert("이미 갈 곳 리스트에 있는 장소입니다.");
    return;
  }
  state.wishlist.push({ ...selectedCandidate, stayMinutes: 60, isHotel: false, isFavorite: false });
  els.placeDialog.close();
  els.placeSearch.value = "";
  saveState();
  render();
  fillMissingPlaces();
}

async function addWishlistToDay(wishlistIndex, dayIndex, visitOrder) {
  const candidate = state.wishlist[wishlistIndex];
  if (!candidate) return;
  const day = state.days[dayIndex];
  let hotel = day.stops.find((stop) => stop.isHotel) || null;
  if (!hotel) {
    hotel = getHotelStop();
    if (!hotel) {
      alert("먼저 숙소를 검색해 현재 일차에 바로 추가해 주세요.");
      return;
    }
    if (dayIndex !== 0) day.stops.unshift({ ...hotel, stayMinutes: 0, isHotel: true, isFixed: true, fixedRole: "hotel" });
  }
  const fixedPrefix = day.stops.findIndex((stop) => !stop.isFixed);
  const prefixLength = fixedPrefix < 0 ? day.stops.length : fixedPrefix;
  const fixedAirportIndex = day.stops.findIndex((stop) => stop.fixedRole === "airport_departure");
  const returnIndex = fixedAirportIndex >= 0 ? fixedAirportIndex : (day.stops.length > 1 && day.stops.at(-1).placeId === hotel.placeId ? day.stops.length - 1 : day.stops.length);
  const insertIndex = Math.min(Math.max(prefixLength, prefixLength + visitOrder - 1), returnIndex);
  day.stops.splice(insertIndex, 0, { ...candidate, stayMinutes: candidate.stayMinutes || 60, isHotel: false });
  day.legs = [];
  state.activeDay = dayIndex;
  await refreshRoute();
}

function addWishlistAlternative(wishlistIndex, stopIndex) {
  const candidate = state.wishlist[wishlistIndex];
  const stop = state.stops[stopIndex];
  if (!candidate || !stop || stop.isFixed || stop.isCustom || stop.isHotel) return;
  const alternatives = Array.isArray(stop.alternatives) ? stop.alternatives : [];
  if (stop.placeId === candidate.placeId || alternatives.some((place) => place.placeId === candidate.placeId || place.name === candidate.name)) return;
  stop.alternatives = [...alternatives, { ...candidate, isHotel: false, isFixed: false }];
  saveState();
  render();
}

async function addHotelReturn() {
  const hotel = getHotelStop();
  if (!hotel) return alert("먼저 숙소를 지정해 주세요.");
  const returnStop = { ...hotel, category: "숙소", stayMinutes: 60, isHotel: false, isHotelReturn: true, isFixed: false, fixedRole: null, fixedTime: null, manualTravelMinutes: 0 };
  const airportIndex = state.stops.findIndex((stop) => stop.fixedRole === "airport_departure");
  if (airportIndex >= 0) state.stops.splice(airportIndex, 0, returnStop);
  else state.stops.push(returnStop);
  await refreshRoute();
}

function transitVehicleLabel(type) {
  const labels = {
    SUBWAY: "지하철", METRO_RAIL: "지하철", HEAVY_RAIL: "전철", COMMUTER_TRAIN: "전철",
    TRAIN: "열차", RAIL: "열차", HIGH_SPEED_TRAIN: "고속열차", BUS: "버스", INTERCITY_BUS: "버스",
    TRAM: "트램", LIGHT_RAIL: "경전철", FERRY: "페리",
  };
  return labels[type] || "대중교통";
}

function renderTransitJourney(route, mapUrl) {
  if (!route?.journeySteps?.some((step) => step.type === "TRANSIT")) return "";
  const rows = route.journeySteps.map((step, index) => {
    if (step.type === "WALK") {
      const label = index === 0 ? "출발지에서 역까지" : index === route.journeySteps.length - 1 ? "역에서 목적지까지" : "환승 도보";
      return `<div class="journey-step walk"><span class="journey-icon">걷기</span><div><strong>${label} · ${formatMinutes(Math.max(1, Math.ceil(step.seconds / 60)))}</strong><small>${step.meters ? formatDistance(step.meters) : ""}</small></div></div>`;
    }
    const vehicle = transitVehicleLabel(step.vehicle);
    const time = [step.departure, step.arrival].filter(Boolean).join(" → ");
    const stations = [step.from, step.to].filter(Boolean).join(" → ");
    return `<div class="journey-step transit"><span class="journey-icon"${step.color ? ` style="background:${escapeHtml(step.color)}"` : ""}>${escapeHtml(vehicle)}</span><div><strong>${escapeHtml(step.line || vehicle)}${step.headsign ? ` · ${escapeHtml(step.headsign)} 방면` : ""}</strong><small>${escapeHtml(stations)}${step.stops ? ` · ${step.stops}개 역` : ""}${time ? ` · ${escapeHtml(time)}` : ""}</small></div></div>`;
  }).join("");
  const transferText = route.transfers > 0 ? `환승 ${route.transfers}회` : "환승 없음";
  return `<div class="transit-journey"><div class="journey-summary"><strong>총 ${formatMinutes(Math.ceil(route.seconds / 60))}</strong><span>${transferText}${route.fareText ? ` · 예상 ${escapeHtml(route.fareText)}` : ""}</span></div>${rows}<a class="journey-map-link" href="${mapUrl}" target="_blank" rel="noopener">Google 지도에서 실시간 운행 확인 ↗</a><small class="google-attribution">Powered by Google</small></div>`;
}

function isSelectedHotel(stop) {
  return isSamePlace(stop, state.selectedHotel) && !stop.isHotelReturn;
}

function googleDirectionsUrl(origin, destination, mode) {
  const params = new URLSearchParams({ api: "1", origin: `${origin.location.lat},${origin.location.lng}`, destination: `${destination.location.lat},${destination.location.lng}`, travelmode: mode === "TRANSIT" ? "transit" : "walking" });
  if (origin.placeId) params.set("origin_place_id", origin.placeId);
  if (destination.placeId) params.set("destination_place_id", destination.placeId);
  return `https://www.google.com/maps/dir/?${params}`;
}

function visibleMapStops() {
  return state.stops.filter((stop, index) => !stop.isCustom && stop.location && !state.mapHiddenKeys.includes(mapStopKey(stop, index)));
}

function openFullGoogleRoute() {
  const routeStops = visibleMapStops();
  if (routeStops.length < 2) {
    alert("전체 경로를 열려면 실제 장소가 2곳 이상 필요합니다.");
    return;
  }

  const routePath = routeStops
    .map((stop) => encodeURIComponent([stop.name, stop.address].filter(Boolean).join(" ")))
    .join("/");
  window.open(`https://www.google.com/maps/dir/${routePath}/data=!4m2!4m1!3e2`, "_blank", "noopener");
}

function getRecommendedMode(leg) {
  if (!leg?.transit && leg?.walking?.seconds > 3600) return "TRANSIT";
  return chooseRecommendedRoute(leg) === leg?.transit ? "TRANSIT" : "WALKING";
}

export function render() {
  if (els.candidateDialog.open) renderRouteCandidates();
  if (activeMainTab === "LIST") renderWishlist();
  if (activeMainTab === "LEDGER") renderLedger();
  if (activeMainTab === "ROUTE") renderRoute();
}

function renderRoute() {
  if (shownDays !== `${state.activeDay}/${state.days.length}`) updateDayUi();
  els.startTime.value = state.startTime;
  if (!customScheduleFormOpen) els.customScheduleSection.innerHTML = "";
  renderMapVisibilityControls();
  if (!state.stops.length) {
    els.itinerary.innerHTML = `<div class="empty-state">먼저 숙소를 검색해 추가하세요.<br />그다음 가고 싶은 장소를 차례로 넣으면 됩니다.</div>`;
    els.totalSummary.textContent = `총 0m · 이동 0분`;
    els.openGoogleRouteButton.disabled = true;
    return;
  }

  els.openGoogleRouteButton.disabled = visibleMapStops().length < 2;

  let clock = timeToMinutes(state.startTime);
  let clockKnown = true;
  let html = "";
  state.stops.forEach((stop, index) => {
    const isReturn = Boolean(stop.isHotelReturn);
    const isRouteHotel = isSelectedHotel(stop);
    if (stop.isCustom) {
      if (index > 0 && stop.startLocation) {
        const route = chooseRecommendedRoute(state.legs[index - 1]);
        const routeMode = getRecommendedMode(state.legs[index - 1]);
        html += `<div class="leg-row"><div class="leg-metrics walking-only"><div><span>${routeMode === "TRANSIT" ? "대중교통" : "도보"}</span><strong>${route ? formatMinutes(Math.ceil(route.seconds / 60)) : "확인 필요"}</strong></div><div><span>시작 위치까지</span><strong>${route ? formatDistance(route.meters || 0) : "확인 필요"}</strong></div></div></div>`;
      }
      if (stop.customStart) {
        clock = manualTimeToTimeline(stop.customStart, clock);
        clockKnown = true;
      }
      html += `<article class="stop-card custom-stop" data-index="${index}">
        <div class="stop-order"><span class="stop-number">${index}</span><button class="stop-move-button" data-action="move" data-index="${index}">수정</button></div>
        <div class="stop-copy"><strong>${escapeHtml(stop.name || "커스텀 일정")}</strong>${isFree(stop) ? "" : `<small>${escapeHtml(stop.customStart || "--:--")}–${escapeHtml(stop.customEnd || "--:--")} · 시작: ${escapeHtml(stop.startPlaceName || "이전 일정 장소")}</small><small>종료: ${escapeHtml(stop.endPlaceName || "설정 필요")}</small>`}${stop.note ? `<small>${escapeHtml(stop.note)}</small>` : ""}</div>
        <div class="stop-actions"><button class="custom-edit-button" data-action="custom-edit" data-index="${index}">수정</button><button class="remove-button" data-action="remove" data-index="${index}" aria-label="삭제">×</button></div>
      </article>`;
      if (stop.customStart) clock = manualTimeToTimeline(stop.customEnd || stop.customStart, clock);
      return;
    }
    if (index > 0) {
      const leg = state.legs[index - 1];
      if (leg?.isLoading) {
        html += `<div class="leg-row"><div class="leg-loading">경로 계산 중…</div></div>`;
        clockKnown = false;
      } else {
      const walking = leg?.walking;
      const transit = leg?.transit;
      const selected = chooseRecommendedRoute(leg);
      const selectedMinutes = selected ? Math.ceil(selected.seconds / 60) : 0;
      const origin = legOrigin(state.stops, index) || state.stops[index - 1];
      const transitMapUrl = googleDirectionsUrl(origin, stop, "TRANSIT");
      const routeDistance = selected?.meters || transit?.meters || walking?.meters || 0;
      const directDistance = straightDistance(origin.location, stop.location);
      const selectedDistance = routeDistance || directDistance;
      const walkingIsPractical = walking && walking.seconds <= 20 * 60;
      const needsManualArrival = !transit && !walkingIsPractical;
      if (needsManualArrival) {
        if (stop.manualTravelMinutes && clockKnown) {
          clock += Number(stop.manualTravelMinutes);
        } else {
          clockKnown = false;
        }
      } else if (clockKnown) {
        clock += selectedMinutes;
      }
      html += walkingIsPractical
        ? `<div class="leg-row"><span class="leg-dot"></span><div class="leg-metrics walking-only">
          <div><span>${walking.estimated ? "도보 약" : "도보"}</span><strong>${formatMinutes(Math.ceil(walking.seconds / 60))}</strong></div>
          <div><span>거리</span><strong>${formatDistance(walking.meters)}</strong></div>
        </div></div>`
        : `<div class="leg-row"><span class="leg-dot"></span><div class="leg-metrics">
          <div><span>${walking?.estimated ? "도보 약" : "도보"}</span><strong>${walking ? formatMinutes(Math.ceil(walking.seconds / 60)) : "확인 필요"}</strong></div>
          <div><span>대중교통</span><strong>${transit ? formatMinutes(Math.ceil(transit.seconds / 60)) : `<a href="${transitMapUrl}" target="_blank" rel="noopener">확인 필요</a>`}</strong></div>
          <div><span>${routeDistance ? "거리" : "직선거리"}</span><strong>${selectedDistance ? formatDistance(selectedDistance) : "확인 필요"}</strong></div>
          <div><span>환승·요금</span><strong>${transit ? `${transit.transfers ? `환승 ${transit.transfers}회` : "환승 없음"}${transit.fareText ? ` · ${escapeHtml(transit.fareText)}` : ""}` : "확인 필요"}</strong></div>
        </div>${needsManualArrival ? `<label class="manual-arrival"><span>이동시간 직접 입력</span><span class="manual-duration-field"><input type="number" min="1" step="1" inputmode="numeric" placeholder="예: 35" data-action="manual-duration" data-index="${index}" value="${stop.manualTravelMinutes || ""}" aria-label="${escapeHtml(stop.name)}까지 걸리는 시간 입력" /><b>분</b></span><small>걸리는 시간을 분 단위로 입력하면 도착시간과 이후 일정이 자동 계산됩니다.</small></label>` : renderTransitJourney(transit, transitMapUrl)}</div>`;
      }
    }
    const fixedLabel = stop.fixedRole === "airport_arrival" ? `${stop.fixedTime || "12:10"} 간사이공항 도착 · 고정` : stop.fixedRole === "airport_departure" ? `${stop.fixedTime || "15:00"}까지 간사이공항 도착 · 고정` : stop.isFixed && !stop.isHotel ? "고정 일정" : "";
    const arrivalLabel = `${clockKnown ? formatClock(clock) : "시간 입력 필요"}${isRouteHotel ? " · 숙소" : isReturn ? " · 복귀" : " · 도착"}`;
    const stopMeta = fixedLabel
      ? `<span>${escapeHtml(fixedLabel)}</span>`
      : `<span>${escapeHtml(arrivalLabel)}</span>${!isRouteHotel && !isReturn ? `<span class="google-map-label">Google 지도 ↗</span>` : ""}`;
    const showPlaceDetails = isRouteHotel || isReturn || stop.photoUri || stop.rating || stop.tabelogRating || typeof stop.isReservable === "boolean";
    const stopRatings = placeRatingsMarkup(stop);
    const stopReservation = reservationStatusMarkup(isReturn ? { ...stop, category: "숙소" } : stop);
    const alternatives = Array.isArray(stop.alternatives) ? stop.alternatives : [];
    const alternativeMarkup = !stop.isFixed && !isRouteHotel && !isReturn ? `<div class="stop-alternatives">
      ${alternatives.map((place, alternativeIndex) => {
        const alternativeDistance = stop.location && place.location ? straightDistance(stop.location, place.location) : 0;
        return `<div class="stop-alternative"><span>${index}-${alternativeIndex + 2}</span><button data-open-url="${escapeHtml(googlePlaceUrl(place))}"><b>${escapeHtml(place.name)}</b>${alternativeDistance ? `<small>1순위에서 ${formatDistance(alternativeDistance)}</small>` : ""}</button><button data-action="alternative-remove" data-index="${index}" data-alternative-index="${alternativeIndex}" aria-label="대체 장소 삭제">×</button></div>`;
      }).join("")}
      <button class="alternative-add-button" data-action="alternative-add" data-index="${index}">+ 후보 추가</button>
    </div>` : "";
    html += `<article class="stop-card ${showPlaceDetails ? "enriched" : ""} ${isRouteHotel ? "hotel" : ""} ${stop.isFixed ? "fixed" : ""}" data-index="${index}">
      <div class="stop-order"><span class="stop-number">${stop.fixedRole?.startsWith("airport") ? "✈" : isRouteHotel ? "⌂" : alternatives.length ? `${index}-1` : index}</span>${stop.isFixed || isReturn ? "" : `<button class="stop-move-button" data-action="edit-stop" data-index="${index}">수정</button>`}</div>
      ${showPlaceDetails ? (stop.photoUri ? `<img class="stop-photo" src="${escapeHtml(stop.photoUri)}" alt="" loading="lazy" />` : `<div class="stop-photo placeholder ${isRouteHotel || isReturn ? "hotel-fallback" : ""}" aria-label="${isRouteHotel || isReturn ? "숙소" : "장소"}">${isRouteHotel || isReturn ? "🏠" : escapeHtml((stop.category || "장소").slice(0, 1))}</div>`) : ""}
      <div class="stop-copy">
        <div class="stop-title-row"><button class="stop-place-link" data-open-url="${escapeHtml(googlePlaceUrl(stop))}"><strong>${escapeHtml(isRouteHotel ? `숙소 · ${stop.name}` : isReturn ? `숙소 복귀 · ${stop.name}` : stop.name)}</strong></button>${stopRatings}</div>
        <small class="stop-meta">${stopMeta}</small>
        ${showPlaceDetails ? stopReservation : ""}
      </div>
      <div class="stop-actions">
        <input class="stay-input" data-action="stay" data-index="${index}" type="number" min="0" step="10" value="${stop.stayMinutes || 0}" title="체류시간(분)" aria-label="${escapeHtml(isReturn ? "숙소 복귀" : stop.name)} 체류시간(분)" />
        ${stop.isFixed ? `<span class="lock-badge">🔒</span>` : `<button class="remove-button" data-action="remove" data-index="${index}" aria-label="삭제">×</button>`}
      </div>
      ${alternativeMarkup}
    </article>`;
    if (clockKnown) clock += stop.stayMinutes || 0;
  });
  els.itinerary.innerHTML = html;
  const selectedLegs = state.legs.map(chooseRecommendedRoute).filter(Boolean);
  const totalMeters = selectedLegs.reduce((sum, leg) => sum + (leg.meters || 0), 0);
  const totalSeconds = selectedLegs.reduce((sum, leg) => sum + (leg.seconds || 0), 0);
  els.totalSummary.textContent = `총 ${formatDistance(totalMeters)} · 자동 추천 ${formatMinutes(Math.ceil(totalSeconds / 60))}`;
}

function shortMapStopLabel(stop) {
  if (stop.fixedRole?.startsWith("airport")) return "공항";
  if (isSelectedHotel(stop)) return "숙소";
  if (stop.isHotelReturn) return "숙소복귀";
  return stop.category || stop.name || "장소";
}

function renderMapVisibilityControls() {
  const places = state.stops.map((stop, index) => ({ stop, index })).filter(({ stop }) => !stop.isCustom);
  if (!places.length) {
    els.mapVisibilityControls.innerHTML = `<span class="map-visibility-empty">표시할 장소가 없습니다.</span>`;
    return;
  }
  els.mapVisibilityControls.innerHTML = places.map(({ stop, index }) => {
    const hidden = state.mapHiddenKeys.includes(mapStopKey(stop, index));
    return `<button type="button" class="${hidden ? "hidden-on-map" : ""}" data-map-stop="${index}" aria-pressed="${hidden}" title="${escapeHtml(stop.name)}">${hidden ? "○" : "✓"} ${escapeHtml(shortMapStopLabel(stop))}</button>`;
  }).join("");
  els.mapVisibilityControls.querySelectorAll("[data-map-stop]").forEach((button) => button.addEventListener("click", () => {
    const stop = state.stops[Number(button.dataset.mapStop)];
    const key = mapStopKey(stop, Number(button.dataset.mapStop));
    state.mapHiddenKeys = state.mapHiddenKeys.includes(key) ? state.mapHiddenKeys.filter((item) => item !== key) : [...state.mapHiddenKeys, key];
    saveState();
    renderMapVisibilityControls();
    drawMap();
  }));
}

function availableEndPlaces() {
  const places = [...state.days.flatMap((day) => day.stops), ...state.wishlist].filter((place) => place.location && !place.isCustom);
  return places.filter((place, index) => places.findIndex((item) => item.placeId ? item.placeId === place.placeId : item.name === place.name) === index);
}

function showCustomScheduleForm(editIndex = null) {
  customScheduleFormOpen = true;
  const editing = Number.isInteger(editIndex) ? state.stops[editIndex] : null;
  const endPlaces = availableEndPlaces();
  els.customScheduleSection.innerHTML = `
    <form id="customScheduleForm" class="custom-schedule-form">
      <select name="day" aria-label="추가할 일차">${state.days.map((_, day) => `<option value="${day}" ${day === state.activeDay ? "selected" : ""}>${day + 1}일차</option>`).join("")}</select>
      <select name="order" aria-label="추가할 순서">${Array.from({ length: 12 }, (_, order) => `<option value="${order + 1}" ${editing && order + 1 === editIndex ? "selected" : ""}>${order + 1}번째</option>`).join("")}</select>
      <label><span>시작</span><input name="start" type="time" required value="${escapeHtml(editing?.customStart || "12:00")}" /></label>
      <label><span>종료</span><input name="end" type="time" required value="${escapeHtml(editing?.customEnd || "13:00")}" /></label>
      <input name="title" required placeholder="자유시간, 쇼핑 등" aria-label="일정 내용" value="${escapeHtml(editing?.name || "")}" />
      <select name="startPlace" aria-label="일정 시작 위치"><option value="">시작 위치: 이전 일정 장소</option>${endPlaces.map((place, index) => `<option value="${index}" ${editing?.startPlaceName === place.name ? "selected" : ""}>시작: ${escapeHtml(place.name)}</option>`).join("")}</select>
      <select name="endPlace" required aria-label="일정 종료 위치"><option value="">끝나는 위치 선택</option>${endPlaces.map((place, index) => `<option value="${index}" ${editing?.endPlaceName === place.name ? "selected" : ""}>${escapeHtml(place.name)}</option>`).join("")}</select>
      <input name="note" placeholder="비고 (선택)" aria-label="일정 비고" value="${escapeHtml(editing?.note || "")}" />
      <button type="button" class="secondary-button" data-custom-cancel>취소</button>
      <button class="primary-button">${editing ? "저장" : "동선에 추가"}</button>
    </form>`;
  const form = document.querySelector("#customScheduleForm");
  form.querySelector("[name=title]").focus();
  form.querySelector("[data-custom-cancel]").addEventListener("click", () => {
    customScheduleFormOpen = false;
    els.customScheduleSection.innerHTML = "";
  });
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = new FormData(form);
    const start = String(data.get("start"));
    const end = String(data.get("end"));
    if (timeToMinutes(end) <= timeToMinutes(start)) return alert("종료시간은 시작시간보다 뒤로 설정해 주세요.");
    const dayIndex = Number(data.get("day"));
    const visitOrder = Number(data.get("order"));
    const startPlaceValue = String(data.get("startPlace") || "");
    const startPlace = startPlaceValue === "" ? null : endPlaces[Number(startPlaceValue)];
    const endPlace = endPlaces[Number(data.get("endPlace"))];
    if (!endPlace) return alert("일정이 끝나는 위치를 선택해 주세요.");
    if (editing) state.stops.splice(editIndex, 1);
    const day = state.days[dayIndex];
    const fixedPrefix = day.stops.findIndex((stop) => !stop.isFixed);
    const prefixLength = fixedPrefix < 0 ? day.stops.length : fixedPrefix;
    const fixedAirportIndex = day.stops.findIndex((stop) => stop.fixedRole === "airport_departure");
    const insertLimit = fixedAirportIndex >= 0 ? fixedAirportIndex : day.stops.length;
    const insertIndex = Math.min(Math.max(prefixLength, prefixLength + visitOrder - 1), insertLimit);
    day.stops.splice(insertIndex, 0, {
      isCustom: true, name: String(data.get("title") || "").trim(), note: String(data.get("note") || "").trim(),
      customStart: start, customEnd: end, endPlaceName: endPlace.name,
      startPlaceName: startPlace?.name || "", startLocation: startPlace?.location ? { ...startPlace.location } : null,
      location: { ...endPlace.location }, placeId: endPlace.placeId || null, googleMapsURI: endPlace.googleMapsURI || "",
      stayMinutes: 0, isHotel: false, isFixed: false,
    });
    state.activeDay = dayIndex;
    customScheduleFormOpen = false;
    await refreshRoute();
  });
}

function populateExpensePlaces() {
  const places = [...state.wishlist, ...state.days.flatMap((day) => day.stops)];
  const names = [...new Set(places.map((place) => place.name).filter(Boolean))];
  els.expensePlace.innerHTML = `<option value="">장소 선택 안 함</option>${names.map((name) => `<option>${escapeHtml(name)}</option>`).join("")}`;
}

function saveExpense(event) {
  event.preventDefault();
  const amount = parseFormattedNumber(els.expenseAmount.value);
  if (!amount || !els.expenseTitle.value.trim()) return;
  const record = {
    id: editingExpenseId || Date.now(), dayIndex: Number(els.expenseDay.value), category: els.expenseCategory.value,
    owner: els.expenseOwner.value, title: els.expenseTitle.value.trim(), place: els.expensePlace.value,
    amount, currency: els.expenseCurrency.value, perPerson: els.expensePerPerson.checked, note: els.expenseNote.value.trim(),
  };
  const editIndex = state.expenses.findIndex((expense) => String(expense.id) === String(editingExpenseId));
  if (editIndex >= 0) state.expenses[editIndex] = record;
  else state.expenses.push(record);
  saveState(); closeExpenseForm(); renderLedger();
}

function closeExpenseForm() {
  editingExpenseId = null;
  els.expenseForm.reset();
  els.expenseCurrencyUnit.textContent = "엔";
  els.expenseForm.classList.add("hidden");
}

function editExpense(id) {
  const expense = state.expenses.find((item) => String(item.id) === String(id));
  if (!expense) return;
  editingExpenseId = expense.id;
  populateExpensePlaces();
  renderExpenseOwners(expense.owner || "공통");
  els.expenseDay.value = String(expense.dayIndex ?? 0);
  els.expenseCategory.value = expense.category || "기타";
  els.expenseOwner.value = expense.owner || "공통";
  els.expenseTitle.value = expense.title || "";
  els.expensePlace.value = expense.place || "";
  els.expenseCurrency.value = expenseCurrency(expense);
  els.expenseCurrencyUnit.textContent = expenseCurrency(expense) === "KRW" ? "원" : "엔";
  els.expenseAmount.value = formattedNumber(expense.amount);
  els.expensePerPerson.checked = Boolean(expense.perPerson);
  els.expenseNote.value = expense.note || "";
  els.expenseForm.classList.remove("hidden");
  els.expenseTitle.focus();
}

function participantCount() { return Math.max(1, state.participants.length); }

function renderExpenseOwners(selected = els.expenseOwner.value || "공통") {
  const owners = ["공통", ...state.participants];
  if (selected && !owners.includes(selected)) owners.push(selected);
  els.expenseOwner.innerHTML = owners.map((owner) => `<option value="${escapeHtml(owner)}">${escapeHtml(owner)}</option>`).join("");
  els.expenseOwner.value = owners.includes(selected) ? selected : "공통";
  els.expensePerPersonLabel.textContent = `인당 금액 × ${participantCount()}명`;
}

function expenseTotal(expense) { return expense.perPerson ? expense.amount * participantCount() : expense.amount; }
function expenseCurrency(expense) { return expense.currency === "KRW" ? "KRW" : "JPY"; }
function expenseTotalYen(expense) {
  const total = expenseTotal(expense);
  return expenseCurrency(expense) === "KRW" ? total / (state.exchangeRate?.rate || 9) : total;
}
function expenseTotalWon(expense) {
  const total = expenseTotal(expense);
  return expenseCurrency(expense) === "KRW" ? total : total * (state.exchangeRate?.rate || 9);
}
function formatYen(value) { return `¥${Math.round(value).toLocaleString("ko-KR")}`; }
function formatWon(value) { return `₩${Math.round(value).toLocaleString("ko-KR")}`; }
function dualCurrency(yen) {
  const rate = state.exchangeRate?.rate;
  return `${formatYen(yen)}${rate ? ` · 약 ${formatWon(yen * rate)}` : ""}`;
}
function dualExpenseCurrency(amount, currency) {
  const rate = state.exchangeRate?.rate;
  if (currency === "KRW") return `${formatWon(amount)}${rate ? ` · 약 ${formatYen(amount / rate)}` : ""}`;
  return dualCurrency(amount);
}

function ledgerExpenseDisplay(expense) {
  const total = expenseTotal(expense);
  const amount = ledgerPerPersonMode ? total / participantCount() : total;
  return `<strong>${ledgerPerPersonMode ? "1인당 " : "총 "}${dualExpenseCurrency(amount, expenseCurrency(expense))}</strong>`;
}

function budgetPercent(spent, budget) {
  if (!budget) return "0%";
  return `${Math.round(spent / budget * 100)}%`;
}

function parseFormattedNumber(value) {
  return Math.max(0, Number(String(value ?? "").replace(/[^0-9]/g, "")) || 0);
}

function formattedNumber(value) {
  const amount = parseFormattedNumber(value);
  return amount ? amount.toLocaleString("ko-KR") : "";
}

function formatNumberInput(input) {
  input.value = formattedNumber(input.value);
}

function updateBudget(type, key, value) {
  const amount = parseFormattedNumber(value);
  if (type === "total") {
    state.budgets.total = amount;
    distributeDayBudgets(state.budgets);
  }
  if (type === "day") {
    state.budgets.days[key] = amount;
    state.budgets.manualDays[key] = amount > 0;
    distributeDayBudgets(state.budgets);
  }
  if (type === "category") state.budgets.categories[key] = amount;
  saveState();
  renderLedger();
}

function expenseCategories() {
  return state.budgets.categoryOrder?.length ? state.budgets.categoryOrder : Object.keys(state.budgets.categories);
}

function addBudgetCategory() {
  const name = prompt("추가할 예산 항목 이름을 입력하세요.")?.trim();
  if (!name) return;
  if (expenseCategories().includes(name)) return alert("이미 있는 항목입니다.");
  state.budgets.categoryOrder.push(name);
  state.budgets.categories[name] = 0;
  saveState();
  renderLedger();
}

function removeBudgetCategory(name) {
  const categories = expenseCategories();
  const usedCount = state.expenses.filter((expense) => expense.category === name).length;
  const fallback = categories.find((category) => category !== name);
  if (usedCount && !fallback) return alert("이 항목의 지출 내역이 있어 마지막 항목으로는 삭제할 수 없습니다. 다른 항목을 먼저 추가해 주세요.");
  const message = usedCount ? `${name} 항목을 삭제하면 기존 지출 ${usedCount}건은 ${fallback} 항목으로 이동합니다. 삭제할까요?` : `${name} 항목을 삭제할까요?`;
  if (!confirm(message)) return;
  state.expenses.forEach((expense) => { if (expense.category === name && fallback) expense.category = fallback; });
  state.budgets.categoryOrder = categories.filter((category) => category !== name);
  delete state.budgets.categories[name];
  if (activeExpenseCategoryFilter === name) activeExpenseCategoryFilter = null;
  saveState();
  renderLedger();
}

function renderBudgetInputs() {
  els.totalBudgetInput.value = formattedNumber(state.budgets.total);
  els.dayBudgetInputs.innerHTML = ["0일차", ...state.days.map((_, index) => `${index + 1}일차`)].map((label, index) => `<label><span>${label} 예산${state.budgets.manualDays[index] ? " · 직접" : " · 자동"}</span><span class="budget-input"><input data-budget-day="${index}" data-formatted-number type="text" inputmode="numeric" value="${formattedNumber(state.budgets.days[index])}" placeholder="미설정" /><b>원</b></span></label>`).join("");
  els.categoryBudgetInputs.innerHTML = expenseCategories().map((category) => `<div class="budget-category-item"><label><span>${escapeHtml(category)} 예산</span><span class="budget-input"><input data-budget-category="${escapeHtml(category)}" data-formatted-number type="text" inputmode="numeric" value="${formattedNumber(state.budgets.categories[category])}" placeholder="미설정" /><b>원</b></span></label><button type="button" data-budget-category-remove="${escapeHtml(category)}" aria-label="${escapeHtml(category)} 항목 삭제">×</button></div>`).join("");
  const assigned = state.budgets.days.reduce((sum, value) => sum + value, 0);
  els.unallocatedBudget.textContent = state.budgets.total ? `미배정 ${formatWon(Math.max(0, state.budgets.total - assigned))}` : "";
}

function renderLedger() {
  const selectedExpenseDay = els.expenseDay.value;
  const selectedExpenseCategory = els.expenseCategory.value;
  els.expenseDay.innerHTML = `<option value="-1">0일차</option>${state.days.map((_, index) => `<option value="${index}">${index + 1}일차</option>`).join("")}`;
  els.expenseDay.value = [...els.expenseDay.options].some((option) => option.value === selectedExpenseDay) ? selectedExpenseDay : String(state.activeDay);
  els.expenseCategory.innerHTML = expenseCategories().map((category) => `<option value="${escapeHtml(category)}">${escapeHtml(category)}</option>`).join("");
  els.expenseCategory.value = expenseCategories().includes(selectedExpenseCategory) ? selectedExpenseCategory : (expenseCategories()[0] || "");
  renderExpenseOwners();
  const commonExpenses = state.expenses.filter((expense) => !expense.owner || expense.owner === "공통");
  const summaryExpenses = activeExpenseDayFilter === null
    ? commonExpenses
    : commonExpenses.filter((expense) => expense.dayIndex === activeExpenseDayFilter);
  const total = summaryExpenses.reduce((sum, expense) => sum + expenseTotalYen(expense), 0);
  const displayTotal = ledgerPerPersonMode ? total / participantCount() : total;
  const selectedDayLabel = activeExpenseDayFilter === null ? "" : `${activeExpenseDayFilter < 0 ? 0 : activeExpenseDayFilter + 1}일차 `;
  els.ledgerTotalLabel.textContent = ledgerPerPersonMode ? `${selectedDayLabel}1인당 공통 경비` : `${selectedDayLabel}공통 총경비`;
  els.ledgerTotal.textContent = dualCurrency(displayTotal);
  els.ledgerAmountToggle.textContent = ledgerPerPersonMode ? "총액 보기" : "1인당 보기";
  const spentWon = summaryExpenses.reduce((sum, expense) => sum + expenseTotalWon(expense), 0);
  const totalBudget = activeExpenseDayFilter === null
    ? state.budgets.total
    : state.budgets.days[activeExpenseDayFilter + 1] || 0;
  els.ledgerBudgetStatus.textContent = totalBudget ? `예산 ${formatWon(totalBudget)} · 잔액 ${formatWon(Math.max(0, totalBudget - spentWon))} · ${budgetPercent(spentWon, totalBudget)} 사용` : "예산을 입력하면 잔액과 사용률이 표시됩니다.";
  els.exchangeRateText.textContent = state.exchangeRate?.rate
    ? `100엔 ≈ ${formatWon(state.exchangeRate.rate * 100)} · ${state.exchangeRate.date || "최근"} 기준`
    : "환율을 불러오지 못해 엔화만 표시합니다.";
  renderRanking();
  renderBudgetInputs();
  els.dailyExpenseSummary.innerHTML = [-1, ...state.days.map((_, index) => index)].map((dayIndex) => {
    const dayTotal = commonExpenses.filter((item) => item.dayIndex === dayIndex).reduce((sum, item) => sum + expenseTotalYen(item), 0);
    const daySpentWon = commonExpenses.filter((item) => item.dayIndex === dayIndex).reduce((sum, item) => sum + expenseTotalWon(item), 0);
    const dayBudget = state.budgets.days[dayIndex + 1] || 0;
    const active = activeExpenseDayFilter === dayIndex;
    return `<button type="button" class="daily-expense-filter ${active ? "active" : ""}" data-expense-day-filter="${dayIndex}" aria-pressed="${active}"><span>${dayIndex < 0 ? "0일차" : `${dayIndex + 1}일차`}</span><strong>${dualCurrency(dayTotal)}</strong>${dayBudget ? `<small>잔액 ${formatWon(Math.max(0, dayBudget - daySpentWon))} · ${budgetPercent(daySpentWon, dayBudget)}</small>` : ""}</button>`;
  }).join("") + `<button type="button" class="day-add-button ledger-category-add" data-budget-category-add>+ 항목</button>`;
  els.dailyExpenseSummary.querySelectorAll("[data-expense-day-filter]").forEach((button) => button.addEventListener("click", () => {
    const dayIndex = Number(button.dataset.expenseDayFilter);
    activeExpenseDayFilter = activeExpenseDayFilter === dayIndex ? null : dayIndex;
    renderLedger();
  }));
  const visibleExpenses = activeExpenseCategoryFilter ? summaryExpenses.filter((expense) => expense.category === activeExpenseCategoryFilter) : summaryExpenses;
  els.categoryExpenseSummary.innerHTML = expenseCategories().map((category) => {
    const categoryExpenses = summaryExpenses.filter((item) => item.category === category);
    const categoryTotal = categoryExpenses.reduce((sum, item) => sum + expenseTotalYen(item), 0);
    const categoryWon = categoryExpenses.reduce((sum, item) => sum + expenseTotalWon(item), 0);
    const categoryBudget = state.budgets.categories[category] || 0;
    const active = activeExpenseCategoryFilter === category;
    return `<button type="button" class="${active ? "active" : ""}" data-expense-category-filter="${escapeHtml(category)}"><span>${escapeHtml(category)}</span><strong>${dualCurrency(categoryTotal)}</strong>${categoryBudget ? `<small>잔액 ${formatWon(Math.max(0, categoryBudget - categoryWon))} · ${budgetPercent(categoryWon, categoryBudget)}</small>` : ""}</button>`;
  }).join("");
  els.categoryExpenseSummary.querySelectorAll("[data-expense-category-filter]").forEach((button) => button.addEventListener("click", () => {
    activeExpenseCategoryFilter = activeExpenseCategoryFilter === button.dataset.expenseCategoryFilter ? null : button.dataset.expenseCategoryFilter;
    renderLedger();
  }));
  if (!visibleExpenses.length) {
    els.expenseList.innerHTML = `<div class="wishlist-empty">${activeExpenseDayFilter === null ? "아직 기록된 공통 지출이 없습니다." : "이 일차에 기록된 공통 지출이 없습니다."}</div>`;
    return;
  }
  els.expenseList.innerHTML = [...visibleExpenses].sort((a, b) => a.dayIndex - b.dayIndex).map((expense) => `
    <article class="expense-card">
      <div class="expense-card-head"><span>${expense.dayIndex < 0 ? "0일차" : `${expense.dayIndex + 1}일차`} · ${escapeHtml(expense.category)} · ${escapeHtml(expense.owner || "공통")}</span><div><button data-expense-edit="${escapeHtml(expense.id)}">수정</button><button data-expense-remove="${escapeHtml(expense.id)}" aria-label="지출 삭제">×</button></div></div>
      <strong>${escapeHtml(expense.place || expense.title)}</strong>
      ${expense.place ? `<small>${escapeHtml(expense.title)}</small>` : ""}
      <div class="expense-amount">${ledgerExpenseDisplay(expense)}</div>
      ${expense.note ? `<p>${escapeHtml(expense.note)}</p>` : ""}
    </article>`).join("");
}

function renderRanking() {
  if (activeRankingPerson && !state.participants.includes(activeRankingPerson)) activeRankingPerson = null;
  const ranking = state.participants.map((name, participantIndex) => ({
    name,
    participantIndex,
    total: state.expenses.filter((expense) => expense.owner === name).reduce((sum, expense) => sum + expenseTotalWon(expense), 0),
  })).sort((a, b) => b.total - a.total);
  const max = Math.max(1, ...ranking.map((item) => item.total));
  els.rankingList.innerHTML = ranking.length ? ranking.map((item, index) => `
    <div class="ranking-row ${activeRankingPerson === item.name ? "active" : ""}">
      <button type="button" class="ranking-person-main" data-ranking-person="${escapeHtml(item.name)}"><span class="ranking-number">${index + 1}</span><div><strong>${escapeHtml(item.name)}</strong><span class="ranking-bar"><i style="width:${Math.round(item.total / max * 100)}%"></i></span></div><b>${formatWon(item.total)}</b></button>
      <div class="ranking-person-actions"><button type="button" data-participant-edit="${item.participantIndex}" aria-label="${escapeHtml(item.name)} 이름 수정">수정</button><button type="button" data-participant-remove="${item.participantIndex}" aria-label="${escapeHtml(item.name)} 삭제">×</button></div>
    </div>`).join("") : `<div class="ranking-empty">여행자를 추가해 주세요.</div>`;
  els.rankingList.querySelectorAll("[data-ranking-person]").forEach((button) => button.addEventListener("click", () => {
    activeRankingPerson = button.dataset.rankingPerson;
    renderRanking();
    openExpenseForm(activeRankingPerson);
  }));
  els.rankingList.querySelectorAll("[data-participant-edit]").forEach((button) => button.addEventListener("click", () => renameParticipant(Number(button.dataset.participantEdit))));
  els.rankingList.querySelectorAll("[data-participant-remove]").forEach((button) => button.addEventListener("click", () => removeParticipant(Number(button.dataset.participantRemove))));
  if (!activeRankingPerson) {
    els.rankingDetails.classList.add("hidden");
    els.rankingDetails.innerHTML = "";
    return;
  }
  const details = state.expenses.filter((expense) => expense.owner === activeRankingPerson).sort((a, b) => a.dayIndex - b.dayIndex);
  els.rankingDetails.classList.remove("hidden");
  els.rankingDetails.innerHTML = `<div class="ranking-detail-head"><strong>${escapeHtml(activeRankingPerson)} 지출 내역</strong><span>${details.length}건</span></div>${details.length ? details.map((expense) => `
    <article class="ranking-expense"><div><span>${expense.dayIndex < 0 ? "0일차" : `${expense.dayIndex + 1}일차`} · ${escapeHtml(expense.category)}</span><strong>${escapeHtml(expense.place || expense.title)}</strong>${expense.place ? `<small>${escapeHtml(expense.title)}</small>` : ""}</div><b>${dualExpenseCurrency(expenseTotal(expense), expenseCurrency(expense))}</b><div><button data-expense-edit="${escapeHtml(expense.id)}">수정</button><button data-expense-remove="${escapeHtml(expense.id)}">×</button></div></article>`).join("") : `<div class="ranking-empty">아직 개인 지출이 없습니다.</div>`}`;
}

function openExpenseForm(owner = "공통") {
  if (!expenseCategories().length) return alert("먼저 + 항목 버튼으로 지출 항목을 추가해 주세요.");
  editingExpenseId = null;
  els.expenseForm.reset();
  renderExpenseOwners(owner);
  populateExpensePlaces();
  els.expenseDay.value = String(state.activeDay);
  els.expenseCurrencyUnit.textContent = "엔";
  els.expenseForm.classList.remove("hidden");
  els.expenseForm.scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => els.expenseTitle.focus(), 350);
}

function addParticipant() {
  const name = prompt("추가할 여행자 이름을 입력하세요.")?.trim();
  if (!name) return;
  if (name === "공통" || state.participants.includes(name)) return alert("이미 사용 중인 이름입니다.");
  state.participants.push(name);
  saveState();
  renderLedger();
}

function renameParticipant(index) {
  const oldName = state.participants[index];
  if (!oldName) return;
  const name = prompt("새 이름을 입력하세요.", oldName)?.trim();
  if (!name || name === oldName) return;
  if (name === "공통" || state.participants.some((participant, participantIndex) => participantIndex !== index && participant === name)) return alert("이미 사용 중인 이름입니다.");
  state.participants[index] = name;
  state.expenses.forEach((expense) => { if (expense.owner === oldName) expense.owner = name; });
  if (activeRankingPerson === oldName) activeRankingPerson = name;
  saveState();
  renderLedger();
}

function removeParticipant(index) {
  const name = state.participants[index];
  if (!name) return;
  const expenseCount = state.expenses.filter((expense) => expense.owner === name).length;
  const message = expenseCount
    ? `${name}님을 삭제하면 기존 지출 ${expenseCount}건은 공통 지출로 변경됩니다. 삭제할까요?`
    : `${name}님을 삭제할까요?`;
  if (!confirm(message)) return;
  state.participants.splice(index, 1);
  state.expenses.forEach((expense) => { if (expense.owner === name) expense.owner = "공통"; });
  if (activeRankingPerson === name) activeRankingPerson = null;
  saveState();
  renderLedger();
}

function placeRatingsMarkup(place) {
  const googleRating = place.rating ? `<span class="place-rating" title="Google 평점">★ ${Number(place.rating).toFixed(1)}</span>` : "";
  const tabelogRating = place.tabelogRating ? `<span class="tabelog-rating" ${place.tabelogUrl ? `data-open-url="${escapeHtml(place.tabelogUrl)}" role="link" tabindex="0" title="타베로그에서 보기" aria-label="타베로그 평점 ${Number(place.tabelogRating).toFixed(1)}, 상세 페이지 열기"` : ""}>${Number(place.tabelogRating).toFixed(1)}</span>` : "";
  return googleRating || tabelogRating ? `<span class="place-ratings">${googleRating}${tabelogRating}</span>` : "";
}

function openingHoursTags(place) {
  if (!place.openingHoursChecked) return "";
  const descriptions = place.openingHours?.weekdayDescriptions || [];
  if (!descriptions.length) return `<span class="place-detail-tag hours unknown">영업시간 미등록</span>`;
  const japanWeekday = new Intl.DateTimeFormat("ko-KR", { weekday: "long", timeZone: "Asia/Tokyo" }).format(new Date());
  const today = descriptions.find((description) => description.startsWith(japanWeekday)) || "";
  const todayHours = today.replace(/^[^:：]+[:：]\s*/, "").trim();
  const closedDays = descriptions.filter((description) => /휴무|closed/i.test(description)).map((description) => description.split(/[:：]/)[0].replace("요일", ""));
  const todayIndex = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Tokyo" }).format(new Date()),
  );
  const todayPeriods = (place.openingHours?.periods || []).filter((period) => period.open?.day === todayIndex);
  const closing = todayPeriods.map((period) => period.close).filter(Boolean).at(-1);
  const compactClosing = closing
    ? `${closing.hour < 12 ? "AM" : "PM"} ${closing.hour % 12 || 12}시${closing.minute ? ` ${closing.minute}분` : ""} 마감`
    : todayPeriods.some((period) => period.open && !period.close)
      ? "24시간 영업"
      : "";
  const fallbackTimes = [...todayHours.matchAll(/(오전|오후)\s*(\d{1,2})(?::(\d{2}))?/g)];
  const fallbackClosing = fallbackTimes.length
    ? `${fallbackTimes.at(-1)[1] === "오전" ? "AM" : "PM"} ${Number(fallbackTimes.at(-1)[2])}시${Number(fallbackTimes.at(-1)[3] || 0) ? ` ${Number(fallbackTimes.at(-1)[3])}분` : ""} 마감`
    : "";
  const hoursText = /휴무|closed/i.test(todayHours) ? "오늘 휴일" : compactClosing || fallbackClosing || (todayHours ? "영업시간 확인" : "영업시간 미등록");
  const hoursTag = `<span class="place-detail-tag hours">${escapeHtml(hoursText)}</span>`;
  const closedTag = closedDays.length ? `<span class="place-detail-tag closed">${escapeHtml(closedDays.join("·"))} 휴일</span>` : "";
  return hoursTag + closedTag;
}

function reservationStatusMarkup(place, includeCategory = true) {
  const category = includeCategory ? `<span class="place-detail-tag category">${escapeHtml(place.category || (place.isHotel ? "숙소" : "미분류"))}</span>` : "";
  const reservation = typeof place.isReservable === "boolean"
    ? `<span class="place-detail-tag ${place.isReservable ? "positive" : "negative"}">${place.isReservable ? "예약가능" : "예약불가"}</span>`
    : "";
  const cardKnown = typeof place.acceptsCreditCards === "boolean" || place.acceptsCashOnly === true;
  const acceptsCard = place.acceptsCreditCards === true && place.acceptsCashOnly !== true;
  const payment = cardKnown ? `<span class="place-detail-tag ${acceptsCard ? "positive" : "negative"}">${acceptsCard ? "카드O" : "카드X"}</span>` : "";
  const hours = openingHoursTags(place);
  return `<div class="place-detail-tags" aria-label="장소 종류, 예약, 결제 및 영업 정보">${category}${reservation}${payment}${hours}</div>`;
}

function renderWishlist() {
  els.wishlistCount.textContent = `${state.wishlist.length}곳`;
  const categories = ["전체", ...new Set(state.wishlist.map((place) => place.category || "미분류"))];
  if (!categories.includes(activeCategory)) activeCategory = "전체";
  els.categoryFilters.innerHTML = categories.map((category) => `<button class="category-filter ${category === activeCategory ? "active" : ""}" data-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
  els.categoryFilters.querySelectorAll("[data-category]").forEach((button) => button.addEventListener("click", () => {
    activeCategory = button.dataset.category;
    wishlistPage = 1;
    renderWishlist();
  }));
  els.wishlistViewFilters.querySelectorAll("[data-wishlist-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.wishlistView === wishlistViewMode);
    button.onclick = () => {
      wishlistViewMode = button.dataset.wishlistView;
      wishlistPage = 1;
      renderWishlist();
    };
  });
  if (!state.wishlist.length) {
    els.wishlist.innerHTML = `<div class="wishlist-empty">장소를 검색한 뒤 ‘갈 곳 리스트에 저장’을 눌러보세요.</div>`;
    els.wishlistPagination.classList.add("hidden");
    return;
  }
  let visiblePlaces = state.wishlist.map((place, index) => ({ place, index })).filter(({ place }) => activeCategory === "전체" || place.category === activeCategory);
  if (wishlistViewMode === "FAVORITES") visiblePlaces = visiblePlaces.filter(({ place }) => place.isFavorite);
  sortPlaces(visiblePlaces, wishlistViewMode);
  if (!visiblePlaces.length) {
    const emptyMessage = wishlistViewMode === "FAVORITES" ? "이 종류에는 즐겨찾기한 장소가 없습니다." : "이 조건에 맞는 장소가 없습니다.";
    els.wishlist.innerHTML = `<div class="wishlist-empty">${emptyMessage}</div>`;
    els.wishlistPagination.classList.add("hidden");
    return;
  }
  const pageSize = window.matchMedia("(min-width: 1100px)").matches ? 8 : 7;
  const pageCount = Math.ceil(visiblePlaces.length / pageSize);
  wishlistPage = Math.min(pageCount, Math.max(1, wishlistPage));
  const pagePlaces = visiblePlaces.slice((wishlistPage - 1) * pageSize, wishlistPage * pageSize);
  els.wishlist.innerHTML = pagePlaces.map(({ place, index }) => {
    return `
    <article class="wishlist-card">
      ${place.photoUri ? `<img class="wishlist-photo" src="${escapeHtml(place.photoUri)}" alt="" loading="lazy" />` : `<div class="wishlist-photo placeholder">${escapeHtml((place.category || "장소").slice(0, 2))}</div>`}
      <div class="wishlist-copy">
        <button data-open-url="${escapeHtml(googlePlaceUrl(place))}" class="place-link"><strong><span class="place-name">${escapeHtml(place.name)}</span>${placeRatingsMarkup(place)}</strong></button>
        <div class="category-line"><span>${escapeHtml(place.category || "미분류")}</span><button data-category-edit="${index}">수정</button></div>
        <small>${distanceSummary(place)}</small>
        <small class="address-line">${escapeHtml(place.address || "주소 정보 없음")}</small>
        ${reservationStatusMarkup(place, false)}
      </div>
      <button class="favorite-button ${place.isFavorite ? "active" : ""}" data-favorite="${index}" aria-label="${place.isFavorite ? "즐겨찾기 해제" : "즐겨찾기"}">${place.isFavorite ? "♥" : "♡"}</button>
      <button class="wishlist-remove" data-wishlist-remove="${index}" aria-label="장소 삭제">×</button>
    </article>`;
  }).join("");
  els.wishlistPagination.classList.toggle("hidden", pageCount <= 1);
  els.wishlistPagination.innerHTML = pageCount > 1 ? Array.from({ length: pageCount }, (_, index) => {
    const page = index + 1;
    return `<button class="${page === wishlistPage ? "active" : ""}" data-wishlist-page="${page}" aria-label="${page}페이지" aria-current="${page === wishlistPage ? "page" : "false"}">${page}</button>`;
  }).join("") : "";
  els.wishlistPagination.querySelectorAll("[data-wishlist-page]").forEach((button) => button.addEventListener("click", () => {
    wishlistPage = Number(button.dataset.wishlistPage);
    renderWishlist();
    els.categoryFilters.scrollIntoView({ behavior: "smooth", block: "start" });
  }));
  els.wishlist.querySelectorAll("[data-wishlist-remove]").forEach((button) => button.addEventListener("click", () => {
    state.wishlist.splice(Number(button.dataset.wishlistRemove), 1);
    saveState();
    render();
  }));
  els.wishlist.querySelectorAll("[data-favorite]").forEach((button) => button.addEventListener("click", () => {
    const place = state.wishlist[Number(button.dataset.favorite)];
    place.isFavorite = !place.isFavorite;
    saveState();
    render();
    drawMap();
  }));
  els.wishlist.querySelectorAll("[data-category-edit]").forEach((button) => button.addEventListener("click", () => {
    const place = state.wishlist[Number(button.dataset.categoryEdit)];
    const value = prompt("음식 종류를 입력하세요. (예: 라멘, 쿠시카츠)", place.category || "");
    if (!value?.trim()) return;
    setCategory(place, value.trim());
    activeCategory = place.category;
    saveState();
    render();
  }));
}

function sortPlaces(items, mode) {
  const rating = (key) => (a, b) => (Number(b.place[key]) || -1) - (Number(a.place[key]) || -1);
  if (mode === "RATING") items.sort(rating("rating"));
  if (mode === "TABELOG") items.sort(rating("tabelogRating"));
  if (mode === "HOTEL_DISTANCE") items.sort((a, b) => wishlistHotelMinutes(a.place) - wishlistHotelMinutes(b.place));
}

function wishlistHotelMinutes(place) {
  const minutes = Number(place.distanceInfo?.hotelMinutes);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : Number.POSITIVE_INFINITY;
}

function distanceSummary(place) {
  const info = place.distanceInfo;
  if (!info) return `<span class="distance-loading">거리 확인 중…</span>`;
  const parts = [];
  if (info.stationMinutes) parts.push(`<span class="distance-line">${escapeHtml(info.stationName)}에서 도보 ${info.stationMinutes}분${info.stationMeters ? ` · ${formatDistance(info.stationMeters)}` : ""}</span>`);
  if (info.region === "OSAKA" && info.hotelMinutes) parts.push(`<span class="distance-line">숙소에서 도보 ${info.hotelMinutes}분${info.hotelMeters ? ` · ${formatDistance(info.hotelMeters)}` : ""}</span>`);
  return parts.length ? parts.join("") : "도보 거리 확인 필요";
}

function openCandidateDialog(stopIndex = null) {
  replacementTargetStopIndex = null;
  els.stopEditTabs.classList.add("hidden");
  alternativeTargetStopIndex = Number.isInteger(stopIndex) ? stopIndex : null;
  if (alternativeTargetStopIndex !== null) {
    activeRouteCategory = state.stops[alternativeTargetStopIndex]?.category || "전체";
  }
  els.candidateDialogTitle.textContent = alternativeTargetStopIndex === null ? "즐겨찾기 후보" : `${state.stops[alternativeTargetStopIndex]?.name || "일정"} 후보 추가`;
  els.candidateDialogHint.textContent = alternativeTargetStopIndex === null
    ? `${state.activeDay + 1}일차에 넣을 순서만 선택하세요.`
    : "선택한 장소가 2순위, 3순위 후보로 이어서 추가됩니다.";
  renderRouteCandidates();
  els.candidateDialog.showModal();
}

function openStopEditDialog(index) {
  const stop = state.stops[index];
  if (!stop || stop.isFixed || stop.isHotel || stop.isHotelReturn) return;
  movingStop = { dayIndex: state.activeDay, index };
  replacementTargetStopIndex = index;
  alternativeTargetStopIndex = null;
  activeRouteCategory = stop.category || "전체";
  els.stopEditTabs.classList.remove("hidden");
  els.candidateDialogTitle.textContent = `${stop.name} 수정`;
  els.candidateDialogHint.textContent = "즐겨찾기 후보에서 바꿀 장소를 선택하세요.";
  renderRouteCandidates();
  els.candidateDialog.showModal();
}

function compactCandidateTags(place) {
  const tags = [`<span class="candidate-tag category">${escapeHtml(place.category || "미분류")}</span>`];
  if (place.isReservable === true) tags.push(`<span class="candidate-tag">예약 가능</span>`);
  if (place.acceptsCreditCards === true) tags.push(`<span class="candidate-tag">카드 O</span>`);
  else if (place.acceptsCashOnly === true) tags.push(`<span class="candidate-tag">현금만</span>`);
  const periods = place.openingHours?.periods || [];
  const closing = periods.map((period) => period.close).filter(Boolean).at(-1);
  if (closing) tags.push(`<span class="candidate-tag">${String(closing.hour).padStart(2, "0")}:${String(closing.minute || 0).padStart(2, "0")} 마감</span>`);
  return tags.join("");
}

function renderRouteCandidates() {
  const favorites = state.wishlist.map((place, index) => ({ place, index })).filter(({ place }) => place.isFavorite);
  els.favoriteCount.textContent = `${favorites.length}곳`;
  const categories = ["전체", ...new Set(favorites.map(({ place }) => place.category || "미분류"))];
  if (!categories.includes(activeRouteCategory)) activeRouteCategory = "전체";
  els.routeCandidateFilters.innerHTML = categories.map((category) => `<button type="button" class="${category === activeRouteCategory ? "active" : ""}" data-route-category="${escapeHtml(category)}">${escapeHtml(category)}</button>`).join("");
  els.routeCandidateFilters.querySelectorAll("[data-route-category]").forEach((button) => button.addEventListener("click", () => {
    activeRouteCategory = button.dataset.routeCategory;
    renderRouteCandidates();
  }));
  els.candidateViewFilters.querySelectorAll("[data-candidate-view]").forEach((button) => {
    button.classList.toggle("active", button.dataset.candidateView === candidateViewMode);
    button.onclick = () => {
      candidateViewMode = button.dataset.candidateView;
      renderRouteCandidates();
    };
  });
  if (!favorites.length) {
    els.routeCandidates.innerHTML = `<div class="wishlist-empty">리스트 탭에서 ♥를 누르면 여기에 나타납니다.</div>`;
    return;
  }
  let visibleFavorites = activeRouteCategory === "전체" ? [...favorites] : favorites.filter(({ place }) => (place.category || "미분류") === activeRouteCategory);
  if (replacementTargetStopIndex !== null) {
    const currentPlaceId = state.stops[replacementTargetStopIndex]?.placeId;
    visibleFavorites = visibleFavorites.filter(({ place }) => !currentPlaceId || place.placeId !== currentPlaceId);
  }
  sortPlaces(visibleFavorites, candidateViewMode);
  const movableCount = state.stops.filter((stop) => !stop.isFixed).length;
  els.routeCandidates.innerHTML = visibleFavorites.map(({ place, index }) => `
    <article class="route-candidate" data-open-url="${escapeHtml(googlePlaceUrl(place))}" role="link" tabindex="0" aria-label="${escapeHtml(place.name)} Google 지도에서 보기">
      ${place.photoUri ? `<img src="${escapeHtml(place.photoUri)}" alt="" loading="lazy" />` : `<div class="route-thumb-placeholder">${escapeHtml((place.category || "장소").slice(0, 1))}</div>`}
      <div class="route-candidate-copy"><strong><span class="place-name">${escapeHtml(place.name)}</span>${placeRatingsMarkup(place)}</strong><small>${place.distanceInfo?.hotelMinutes ? `숙소에서 도보 ${place.distanceInfo.hotelMinutes}분${place.distanceInfo.hotelMeters ? ` · ${formatDistance(place.distanceInfo.hotelMeters)}` : ""}` : "숙소 거리 확인 필요"}</small><div class="candidate-tags">${compactCandidateTags(place)}</div></div>
      ${alternativeTargetStopIndex === null && replacementTargetStopIndex === null ? `<select data-wishlist-order="${index}" aria-label="${escapeHtml(place.name)} 방문 순서">${Array.from({ length: Math.max(1, movableCount + 1) }, (_, order) => `<option value="${order + 1}">${order + 1}번째</option>`).join("")}</select>` : ""}
      <button class="wishlist-add ${replacementTargetStopIndex !== null ? "replace-button" : ""}" data-wishlist-add="${index}">${replacementTargetStopIndex !== null ? "장소 변경" : alternativeTargetStopIndex === null ? "추가" : "후보 선택"}</button>
    </article>`).join("");
  els.routeCandidates.querySelectorAll("[data-wishlist-add]").forEach((button) => button.addEventListener("click", async () => {
    const index = Number(button.dataset.wishlistAdd);
    if (replacementTargetStopIndex !== null) {
      const targetStopIndex = replacementTargetStopIndex;
      els.candidateDialog.close();
      return replaceStopFromWishlist(index, targetStopIndex);
    }
    if (alternativeTargetStopIndex !== null) addWishlistAlternative(index, alternativeTargetStopIndex);
    else await addWishlistToDay(index, state.activeDay, Number(els.routeCandidates.querySelector(`[data-wishlist-order="${index}"]`)?.value || 1));
    els.candidateDialog.close();
  }));
}

async function replaceStopFromWishlist(wishlistIndex, stopIndex) {
  const candidate = state.wishlist[wishlistIndex];
  const current = state.stops[stopIndex];
  if (!candidate || !current || current.isFixed || current.isHotel || current.isHotelReturn) return;
  const alternatives = (Array.isArray(current.alternatives) ? current.alternatives : []).filter((place) => place.placeId !== candidate.placeId);
  state.stops[stopIndex] = {
    ...candidate,
    stayMinutes: current.stayMinutes || candidate.stayMinutes || 60,
    alternatives,
    isFixed: false,
    isHotel: false,
    isHotelReturn: false,
  };
  state.legs = [];
  replacementTargetStopIndex = null;
  movingStop = null;
  await refreshRoute();
}

function hotelCandidates() {
  const seen = new Set();
  return [...state.days.flatMap((day) => day.stops), ...state.wishlist].filter((place) => {
    if (!place?.name || !place?.location || place.isCustom || seen.has(placeKey(place))) return false;
    seen.add(placeKey(place));
    return true;
  });
}

function openHotelDialog() {
  const candidates = hotelCandidates();
  if (!candidates.length) return alert("먼저 일정이나 갈 곳 리스트에 숙소 장소를 추가해 주세요.");
  els.hotelSelect.innerHTML = candidates.map((place, index) => `<option value="${index}">${escapeHtml(place.name)}</option>`).join("");
  const selectedIndex = candidates.findIndex((place) => isSamePlace(place, state.selectedHotel));
  els.hotelSelect.value = String(selectedIndex >= 0 ? selectedIndex : 0);
  els.hotelDialog.showModal();
}

async function saveHotelAndAddReturn(event) {
  event.preventDefault();
  const candidates = hotelCandidates();
  const hotel = candidates[Number(els.hotelSelect.value)];
  if (!hotel) return;
  state.selectedHotel = normalizeSelectedHotel(hotel);
  els.hotelDialog.close();
  await addHotelReturn();
  await refreshHotelDistances();
}

function bindItineraryEvents() {
  const actionOf = (event) => {
    const element = event.target.closest("[data-action]");
    return element ? { action: element.dataset.action, index: Number(element.dataset.index), element } : {};
  };
  els.itinerary.addEventListener("click", async (event) => {
    const { action, index, element } = actionOf(event);
    const stop = state.stops[index];
    if (action === "alternative-add") openCandidateDialog(index);
    else if (action === "alternative-remove") { stop?.alternatives?.splice(Number(element.dataset.alternativeIndex), 1); saveState(); render(); }
    else if (action === "move") openMoveStopDialog(index);
    else if (action === "edit-stop") openStopEditDialog(index);
    else if (action === "custom-edit") showCustomScheduleForm(index);
    else if (action === "remove" && !stop?.isFixed) { state.stops.splice(index, 1); await refreshRoute(); }
  });
  els.itinerary.addEventListener("change", (event) => {
    const { action, index, element } = actionOf(event);
    if (action === "stay") state.stops[index].stayMinutes = Math.max(0, Number(element.value) || 0);
    else if (action === "manual-duration") {
      const minutes = Math.max(0, Math.round(Number(element.value) || 0));
      if (element.value && !minutes) {
        alert("걸리는 시간을 분 단위 숫자로 입력해 주세요.");
        return element.focus();
      }
      state.stops[index].manualTravelMinutes = minutes;
    } else return;
    saveState();
    render();
  });
}

function updateMoveStopOrderOptions(preferredOrder = null) {
  if (!movingStop) return;
  const dayIndex = Number(els.moveStopDay.value);
  const { minimum, maximum } = moveInsertionBounds(dayIndex, movingStop.dayIndex, movingStop.index);
  const selected = Math.min(maximum, Math.max(minimum, preferredOrder ?? (dayIndex === movingStop.dayIndex ? movingStop.index : minimum)));
  els.moveStopOrder.innerHTML = Array.from({ length: Math.max(1, maximum - minimum + 1) }, (_, offset) => {
    const order = minimum + offset;
    return `<option value="${order}" ${order === selected ? "selected" : ""}>${order}번째</option>`;
  }).join("");
}

function openMoveStopDialog(index) {
  const stop = state.stops[index];
  if (!stop || stop.isFixed || stop.isHotel) return;
  movingStop = { dayIndex: state.activeDay, index };
  els.moveStopName.textContent = stop.name;
  els.moveStopDay.innerHTML = state.days.map((_, dayIndex) => `<option value="${dayIndex}" ${dayIndex === state.activeDay ? "selected" : ""}>${dayIndex + 1}일차</option>`).join("");
  updateMoveStopOrderOptions(index);
  els.moveStopDialog.showModal();
}

async function moveStopToSchedule(event) {
  event.preventDefault();
  if (!movingStop) return;
  const sourceDayIndex = movingStop.dayIndex;
  const destinationDayIndex = Number(els.moveStopDay.value);
  const destinationOrder = Number(els.moveStopOrder.value);
  const sourceDay = state.days[sourceDayIndex];
  const [stop] = sourceDay.stops.splice(movingStop.index, 1);
  if (!stop) return;
  const destinationDay = state.days[destinationDayIndex];
  const { minimum, maximum } = moveInsertionBounds(destinationDayIndex);
  destinationDay.stops.splice(Math.min(maximum, Math.max(minimum, destinationOrder)), 0, stop);
  sourceDay.legs = [];
  destinationDay.legs = [];
  movingStop = null;
  els.moveStopDialog.close();
  state.activeDay = destinationDayIndex;
  await refreshRoute();
}

function manualTimeToTimeline(value, currentClock) {
  const minutes = timeToMinutes(value);
  if (currentClock >= 18 * 60 && minutes < 6 * 60) return minutes + 24 * 60;
  return minutes;
}

export async function initMap() {
  const { Map } = await google.maps.importLibrary("maps");
  map2d = new Map(els.map, {
    center: DEFAULT_CENTER,
    zoom: 15,
    mapId: "DEMO_MAP_ID",
    mapTypeControl: false,
    streetViewControl: false,
    fullscreenControl: false,
    clickableIcons: true,
  });
  els.mapPlaceholder.classList.add("hidden");
  setMapStatus("Google Maps · 난바");
}

export async function drawMap() {
  if (!mapsReady || activeMainTab !== "ROUTE") return;
  if (!map2d) await initMap();
  const drawVersion = ++mapDrawVersion;
  const { AdvancedMarkerElement } = await google.maps.importLibrary("marker");
  if (drawVersion !== mapDrawVersion) return;
  map2dOverlays.forEach((overlay) => {
    if (typeof overlay.setMap === "function") overlay.setMap(null);
    else overlay.map = null;
  });
  map2dOverlays = [];
  const bounds = new google.maps.LatLngBounds();
  state.stops.forEach((stop, index) => {
    if (stop.isCustom || state.mapHiddenKeys.includes(mapStopKey(stop, index))) return;
    const markerContent = document.createElement("div");
    markerContent.className = `route-marker ${stop.isHotel ? "hotel" : ""} ${stop.isFixed ? "fixed" : ""}`;
    markerContent.textContent = stop.fixedRole?.startsWith("airport") ? "A" : stop.isHotel ? "H" : String(index);
    const marker = new AdvancedMarkerElement({
      map: map2d,
      position: stop.location,
      title: stop.name,
      content: markerContent,
      gmpClickable: true,
    });
    marker.addEventListener("gmp-click", () => window.open(googlePlaceUrl(stop), "_blank", "noopener"));
    map2dOverlays.push(marker);
    bounds.extend(stop.location);
  });
  state.legs.forEach((leg, index) => {
    if (state.mapHiddenKeys.includes(mapStopKey(state.stops[index], index)) || state.mapHiddenKeys.includes(mapStopKey(state.stops[index + 1], index + 1))) return;
    const route = chooseRecommendedRoute(leg);
    const legMode = getRecommendedMode(leg);
    if (!route?.path?.length) return;
    const line = new google.maps.Polyline({
      map: map2d,
      path: route.path,
      geodesic: true,
      strokeColor: legMode === "TRANSIT" ? "#356fd2" : "#5b35d5",
      strokeOpacity: .95,
      strokeWeight: 6,
      icons: legMode === "WALKING" ? [{ icon: { path: google.maps.SymbolPath.CIRCLE, scale: 2.3, fillColor: "#fff", fillOpacity: 1, strokeWeight: 0 }, offset: "0", repeat: "18px" }] : undefined,
    });
    map2dOverlays.push(line);
    route.path.forEach((point) => bounds.extend(point));
  });
  const mapStops = visibleMapStops();
  if (mapStops.length === 1) {
    map2d.setCenter(mapStops[0].location);
    map2d.setZoom(16);
  } else if (mapStops.length > 1) {
    map2d.fitBounds(bounds, { top: 90, right: 70, bottom: 70, left: 70 });
  }
}

function formatMinutes(minutes) { return minutes < 60 ? `${minutes}분` : `${Math.floor(minutes / 60)}시간 ${minutes % 60}분`; }
function timeToMinutes(time) { const [h, m] = time.split(":").map(Number); return h * 60 + m; }
function formatClock(minutes) { return `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`; }

async function refreshExchangeRate() {
  if (state.exchangeRate?.updatedAt && Date.now() - new Date(state.exchangeRate.updatedAt).getTime() < 3 * 24 * 60 * 60 * 1000) {
    renderLedger();
    return;
  }
  try {
    const response = await fetch("https://api.frankfurter.dev/v2/rate/JPY/KRW");
    if (!response.ok) throw new Error("환율 조회 실패");
    const data = await response.json();
    if (!data.rate) throw new Error("환율 정보 없음");
    state.exchangeRate = { rate: Number(data.rate), date: data.date || "", updatedAt: new Date().toISOString() };
    saveState();
  } catch (error) {
    console.info(error.message);
  }
  renderLedger();
}
