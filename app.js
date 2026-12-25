import { isFree, mergeTrip, tripLook, withoutCopies } from "./logic.js";

const DEFAULT_CENTER = { lat: 34.6654, lng: 135.5013 };
const STORAGE_KEY_PREFIX = "namba-walk-planner-v2";
const narrow = matchMedia("(max-width: 800px)");
let ui = null;
let activeTripId = new URLSearchParams(location.search).get("trip");

function storageKey() {
  return `${STORAGE_KEY_PREFIX}:${activeTripId || "draft"}`;
}

const state = loadState();
attachActiveDayAccessors(state);
const legCache = new Map(state.days.flatMap((day) => day.legs).filter((leg) => leg?.key).map((leg) => [leg.key, leg]));
let mapsReady = false;
let mapsFailed = false;
let mapsBoot = null;
let cloudSaveFailed = false;
let cloudStopsVersion = null;
let legCalculationVersion = 0;
let localSaveTimer = 0;
let photoSaveTimer = 0;
let cloudSaveTimer;
let realtimeRefreshTimer;
let realtimeChannel;
let realtimeVersionTimer;
let cloudSavePending = false;
let changeCount = 0;
let cloudSaveInFlight = false;
let realtimeLive = false;
let lastKnownCloudUpdate = "";
let lastKnownContentSignature = "";
let lastCloudSnapshot = "";
const walkCache = new Map();
const stationCache = new Map();
const searchCache = new Map();
state.days.forEach((day) => day.legs.forEach((leg, index) => {
  const [origin, next] = [legOrigin(day.stops, index + 1), day.stops[index + 1]];
  if (leg?.walking && !leg.walking.estimated && origin && next && leg.key === routeLegKey(origin, legDestination(next))) walkCache.set(walkKey(origin, legDestination(next)), Promise.resolve(leg.walking));
}));
let cloudReady = false;
let left = false;
let supabase = null;
const clientInstanceId = crypto.randomUUID();

const uiReady = startUi();
narrow.addEventListener("change", startUi);
window.addEventListener("pagehide", keepBeforeLeaving);
window.addEventListener("online", () => { if (cloudSaveFailed) saveToCloud(); });
const pcShell = document.querySelector(".app-shell");
pcShell.inert = Boolean(activeTripId);
const tripReady = bootSupabase().finally(() => { pcShell.inert = false; });
tripReady.then(() => activeTripId || fillMissingPlaces());

async function startUi() {
  const small = narrow.matches;
  const loaded = await (small ? import("./mobile.js") : import("./pc.js"));
  if (small !== narrow.matches) return startUi();
  ui = loaded;
  if (ui.initMap) needMaps().then(paintRoute);
  showRoute();
}

function paint() {
  ui?.render();
}

function paintRoute() {
  paint();
  ui?.drawMap?.();
}

function loadScript(src, integrity) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    if (integrity) Object.assign(script, { integrity, crossOrigin: "anonymous" });
    Object.assign(script, { src, onload: resolve, onerror: () => reject(new Error("인터넷 연결을 확인해 주세요.")) });
    document.head.append(script);
  });
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey()));
    if (saved?.days) {
      const days = normalizeDays(saved.days);
      return { tripName: saved.tripName || "오사카 여행", ...tripLook(saved), activeDay: Math.min(days.length - 1, Math.max(0, saved.activeDay || 0)), days, wishlist: normalizeWishlist(saved.wishlist), expenses: Array.isArray(saved.expenses) ? saved.expenses : [], participants: normalizeParticipants(saved.participants), selectedHotel: normalizeSelectedHotel(saved.selectedHotel), exchangeRate: saved.exchangeRate || null, budgets: normalizeBudgets(saved.budgets, days.length), mapHiddenKeys: Array.isArray(saved.mapHiddenKeys) ? saved.mapHiddenKeys : [], mapVisibilityInitialized: Boolean(saved.mapVisibilityInitialized), stopsVersion: saved.stopsVersion ?? null, unsavedBase: saved.unsavedBase ?? null };
    }
  } catch {}
  return { tripName: "오사카 여행", ...tripLook({}), activeDay: 0, days: normalizeDays([]), wishlist: [], expenses: [], participants: [], selectedHotel: null, exchangeRate: null, budgets: normalizeBudgets(), mapHiddenKeys: [], mapVisibilityInitialized: false, stopsVersion: null, unsavedBase: null };
}

function normalizeSelectedHotel(value) {
  if (!value?.name || !value?.location) return null;
  return { placeId: value.placeId || null, name: value.name, address: value.address || "", location: value.location, googleMapsURI: value.googleMapsURI || "", category: "숙소" };
}

function normalizeParticipants(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((name) => String(name || "").trim()).filter((name) => name && name !== "공통"))];
}

function normalizeBudgets(value = {}, dayCount = 1) {
  const days = Array.from({ length: dayCount + 1 }, (_, index) => Math.max(0, Number(value.days?.[index]) || 0));
  const savedCategories = value.categories && typeof value.categories === "object" ? value.categories : {};
  const categoryOrder = Array.isArray(value.categoryOrder)
    ? [...new Set(value.categoryOrder.map((category) => String(category || "").trim()).filter(Boolean))]
    : Object.keys(savedCategories);
  const budgets = {
    total: Math.max(0, Number(value.total) || 0),
    days,
    manualDays: days.map((amount, index) => Array.isArray(value.manualDays) ? Boolean(value.manualDays[index]) : amount > 0),
    categories: Object.fromEntries(categoryOrder.map((category) => [category, Math.max(0, Number(savedCategories[category]) || 0)])),
    categoryOrder,
  };
  distributeDayBudgets(budgets);
  return budgets;
}

function normalizeDays(days) {
  return Array.from({ length: Math.max(1, days.length) }, (_, index) => ({
    startTime: days[index]?.startTime || "10:00",
    stops: Array.isArray(days[index]?.stops) ? days[index].stops : [],
    legs: Array.isArray(days[index]?.legs) ? days[index].legs : [],
  }));
}

function attachActiveDayAccessors(target) {
  for (const key of ["startTime", "stops", "legs"]) {
    Object.defineProperty(target, key, {
      configurable: true,
      get: () => target.days[target.activeDay][key],
      set: (value) => { target.days[target.activeDay][key] = value; },
    });
  }
}

function saveState() {
  changeCount += 1;
  state.stopsVersion = null;
  saveLocalState();
  scheduleCloudSave();
}

function saveLocalState() {
  if (left) return;
  localSaveTimer ||= setTimeout(writeLocalState, 300);
  if (document.hidden) writeLocalState();
}

function markUnsaved() {
  state.unsavedBase = lastCloudSnapshot;
  saveLocalState();
}

function keepBeforeLeaving() {
  if (cloudSavePending || cloudSaveInFlight) markUnsaved();
  writeLocalState();
}

function writeLocalState() {
  if (!localSaveTimer) return;
  clearTimeout(localSaveTimer);
  localSaveTimer = 0;
  localStorage.setItem(storageKey(), JSON.stringify(state));
}

function sharedStateSignature() {
  const stopFields = (stop) => [
    stop.placeId || null, stop.name || "",
    Number(stop.stayMinutes) || 0, Boolean(stop.isHotel), Boolean(stop.isHotelReturn), Boolean(stop.isFixed), stop.fixedRole || null, stop.fixedTime || null,
    Boolean(stop.isCustom), stop.customStart || null, stop.customEnd || null, stop.startPlaceName || null, stop.endPlaceName || null,
    stop.note || "", [stop.category, stop.group].filter(Boolean).join(), Boolean(stop.isFavorite), Number(stop.manualTravelMinutes) || 0,
    (stop.alternatives || []).map((place) => [place.placeId || null, place.name || "", place.address || "", place.category || ""]),
  ];
  return JSON.stringify({
    trip: [state.tripName, state.startDate, state.tripPhoto],
    days: state.days.map((day) => [day.startTime, day.stops.map(stopFields)]),
    wishlist: state.wishlist.map(stopFields),
    expenses: state.expenses,
    participants: state.participants,
    selectedHotel: state.selectedHotel,
    exchangeRate: state.exchangeRate,
    budgets: state.budgets,
    mapHiddenKeys: state.mapHiddenKeys,
    mapVisibilityInitialized: state.mapVisibilityInitialized,
  });
}

async function switchDay(dayIndex) {
  if (dayIndex < 0 || dayIndex >= state.days.length || dayIndex === state.activeDay) return;
  state.activeDay = dayIndex;
  saveLocalState();
  await showRoute();
}

async function refreshRoute() {
  saveState();
  await showRoute();
}

async function showRoute() {
  const version = ++legCalculationVersion;
  state.legs = readyLegs(state.stops);
  paintRoute();
  if (!state.legs.some((leg) => leg?.isLoading)) return;
  await needMaps();
  if (version !== legCalculationVersion) return;
  if (!mapsReady) state.legs = readyLegs(state.stops);
  else if (!await calculateLegs()) return;
  saveLocalState();
  paintRoute();
}

function readyLegs(stops) {
  return stops.slice(1).map((stop, index) => {
    const origin = legOrigin(stops, index + 1);
    if (!origin || !legDestination(stop).location) return null;
    return legCache.get(routeLegKey(origin, legDestination(stop))) || (mapsFailed ? null : { isLoading: true });
  });
}

async function bootSupabase() {
  const config = window.NAMBA_SUPABASE_CONFIG;
  if (!config?.projectUrl || !config?.publishableKey || config.projectUrl.includes("YOUR_")) return;
  try {
    if (!window.supabase) await loadScript("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.55.0/dist/umd/supabase.js", "sha256-rLD/lNRSVNU4Z4l4rNpRfCHwrMyJWfmAMUi5iYr68bg=");
    supabase = window.supabase.createClient(config.projectUrl, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    });
    let { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      const result = await supabase.auth.signInAnonymously();
      if (result.error) throw result.error;
      session = result.data.session;
    }
    if (!session) throw new Error("익명 세션을 만들지 못했습니다.");

    if (activeTripId) {
      await openSharedTrip(activeTripId);
      if (cloudReady) subscribeToTripChanges();
    }
    else setCloudUi("이 기기에 저장 중", "공유 저장을 시작하면 일행과 함께 볼 수 있어요.", "공유 저장 시작");
  } catch (error) {
    console.error("Supabase initialization failed", error);
    supabase = null;
    setCloudUi("공유 저장 연결 실패", error.message || "Supabase 설정을 확인하세요.", "다시 연결", true);
  }
}

async function shareTrip(pin) {
  setCloudUi("공유 여행 생성 중", "잠시만 기다려 주세요.", "처리 중");
  const { data, error } = await supabase.rpc("namba_create_trip", {
    p_name: state.tripName,
    p_start_time: `${state.startTime}:00`,
    p_invite_code: pin,
  });
  if (error) {
    console.error(error);
    setCloudUi("공유 여행 생성 실패", error.message, "다시 시도", true);
    return false;
  }
  activeTripId = data;
  history.replaceState(history.state, "", `${location.pathname}?trip=${activeTripId}`);
  cloudReady = true;
  await saveToCloud();
  if (cloudSaveFailed) return false;
  localStorage.removeItem(`${STORAGE_KEY_PREFIX}:draft`);
  subscribeToTripChanges();
  setCloudUi("공유 저장됨", "변경 내용이 일행 화면에 실시간 반영됩니다.", "공유 링크 복사");
  return true;
}

async function listTrips() {
  const { data, error } = await supabase.from("namba_trips").select("id,name,updated_at,title:planner_data->>tripName,start:planner_data->>startDate,days:planner_data->dayCount,photo:planner_data->>tripPhoto").order("updated_at", { ascending: false });
  if (error) throw error;
  return (data || []).map(({ title, start, days, photo, ...trip }) => ({ ...trip, name: title || trip.name, days: Number(days) || 1, ...tripLook({ startDate: start, tripPhoto: photo }) }));
}

function openTrip(tripId) {
  location.assign(`${location.pathname}?trip=${encodeURIComponent(tripId)}`);
}

function tripIdOf(link) {
  try {
    const tripId = new URL(link, location.origin).searchParams.get("trip");
    return /^[0-9a-f-]{36}$/i.test(tripId) ? tripId : null;
  } catch {
    return null;
  }
}

async function joinTrip(tripId, pin) {
  const { data, error } = await supabase.rpc("namba_join_trip", { p_trip_id: tripId, p_invite_code: pin });
  if (error) throw error;
  return Boolean(data);
}

async function createTrip(name, pin, { days = 1, ...look } = {}) {
  const { data, error } = await supabase.rpc("namba_create_trip", { p_name: name, p_start_time: "10:00:00", p_invite_code: pin });
  if (error) throw new Error(error.message || "새 여행을 만들지 못했습니다.");
  const initialized = await supabase.rpc("namba_replace_trip_state", {
    p_trip_id: data,
    p_start_time: "10:00:00",
    p_planner_data: {
      expenses: [], participants: [], selectedHotel: null,
      budgets: { total: 0, days: Array(days + 1).fill(0), manualDays: Array(days + 1).fill(false), categories: {}, categoryOrder: [] },
      mapHiddenKeys: [], mapVisibilityInitialized: false, dayStartTimes: Array(days).fill("10:00"), dayCount: days, tripName: name, ...tripLook(look),
    },
    p_stops: [],
    p_updated_at: new Date().toISOString(),
  });
  if (initialized.error) throw new Error("여행은 생성됐지만 초기화하지 못했습니다. 여행 목록에서 다시 열어 주세요.");
  localStorage.removeItem(`${STORAGE_KEY_PREFIX}:${data}`);
  openTrip(data);
}

async function callOnTrip(name) {
  if (!activeTripId) return 1;
  if (!supabase) throw new Error("공유 저장에 연결되지 않아 여행을 삭제할 수 없음");
  const { data, error } = await supabase.rpc(name, { p_trip_id: activeTripId });
  if (error) throw error;
  return data;
}

const countTripMembers = () => callOnTrip("namba_trip_member_count");

async function leaveTrip() {
  await callOnTrip("namba_leave_trip");
  left = true;
  cloudReady = false;
  clearTimeout(localSaveTimer);
  localSaveTimer = 0;
  localStorage.removeItem(storageKey());
  window.addEventListener("pageshow", () => location.reload());
  const [next] = supabase ? await listTrips().catch(() => []) : [];
  location.replace(next ? `${location.pathname}?trip=${encodeURIComponent(next.id)}` : location.pathname);
}

async function openSharedTrip(tripId, silent = false) {
  if (!silent) setCloudUi("공유 여행 확인 중", "저장된 일정을 불러오고 있습니다.", "확인 중");
  const loadTrip = (version) => supabase.rpc("namba_load_trip", { p_trip_id: tripId, p_known_stops_version: version });
  const request = ++changeCount;
  const { unsavedBase } = state;
  const unsaved = unsavedBase != null;
  let loaded = await loadTrip(unsaved ? null : state.stopsVersion);
  if (loaded.error) throw loaded.error;
  if (cloudReady && request !== changeCount) {
    scheduleRealtimeRefresh();
    return false;
  }
  if (!loaded.data) {
    await uiReady;
    const pin = ui.askPin();
    if (!pin) {
      setCloudUi("참여 PIN 필요", "공유 링크를 보낸 사람에게 PIN을 확인하세요.", "PIN 입력");
      return;
    }
    if (!await joinTrip(tripId, pin.trim())) {
      setCloudUi("PIN이 맞지 않습니다", "다시 확인해 주세요.", "PIN 다시 입력");
      return;
    }
    loaded = await loadTrip(null);
    if (loaded.error) throw loaded.error;
    if (!loaded.data) throw new Error("여행을 찾을 수 없습니다.");
  }
  const cloudTrip = loaded.data;
  if (unsaved) {
    const { rows, plannerData: mine } = cloudPayload();
    loaded.data = mergeTrip(JSON.parse(unsavedBase || "[]"), [state.startTime, rows, mine], cloudTrip);
  }
  const stopsRows = loaded.data.stops;
  const keptDays = stopsRows ? [] : state.days.map((day) => day.stops);
  const plannerData = loaded.data.planner_data || {};
  Object.assign(state, tripLook(plannerData), { tripName: plannerData.tripName || loaded.data.name || state.tripName });
  const dayIndexOf = (stop) => Math.max(0, Number(stop.planner_meta?.dayIndex) || 0);
  const lastDay = stopsRows ? Math.max(0, ...stopsRows.filter((stop) => stop.planner_meta?.isWishlist !== true).map(dayIndexOf)) : keptDays.findLastIndex((stops) => stops.length);
  const storedDayCount = Math.max(1, Number(plannerData.dayCount) || 0, Array.isArray(plannerData.dayStartTimes) ? plannerData.dayStartTimes.length : 0, lastDay + 1);
  const defaultStart = String(loaded.data.start_time || "10:00").slice(0, 5);
  state.days = Array.from({ length: storedDayCount }, (_, index) => ({ startTime: String(plannerData.dayStartTimes?.[index] || defaultStart).slice(0, 5), stops: keptDays[index] || [], legs: [] }));
  state.activeDay = Math.min(state.activeDay, state.days.length - 1);
  if (stopsRows) state.wishlist = [];
  state.expenses = Array.isArray(plannerData.expenses) ? plannerData.expenses : [];
  state.participants = normalizeParticipants(plannerData.participants);
  state.selectedHotel = normalizeSelectedHotel(plannerData.selectedHotel);
  state.budgets = normalizeBudgets(plannerData.budgets, state.days.length);
  state.mapHiddenKeys = Array.isArray(plannerData.mapHiddenKeys) ? plannerData.mapHiddenKeys : [];
  state.mapVisibilityInitialized = Boolean(plannerData.mapVisibilityInitialized);
  if (plannerData.exchangeRate) state.exchangeRate = plannerData.exchangeRate;
  stopsRows?.forEach((stop) => {
    const place = {
      placeId: stop.place_id,
      name: stop.name,
      address: stop.address,
      location: { lat: stop.latitude, lng: stop.longitude },
      stayMinutes: stop.stay_minutes,
      isHotel: stop.is_hotel,
      isFixed: stop.is_fixed,
      fixedRole: stop.fixed_role,
      fixedTime: stop.fixed_time ? String(stop.fixed_time).slice(0, 5) : null,
      ...(stop.planner_meta || {}),
    };
    if (stop.planner_meta?.isWishlist === true) {
      state.wishlist.push(...normalizeWishlist([place]));
      return;
    }
    state.days[dayIndexOf(stop)].stops.push(place);
  });
  const savedPlaces = wishlistById();
  const sharedPlaceFields = Object.keys(placeMeta({})).filter((field) => field !== "category" && field !== "group");
  state.days.forEach((day) => day.stops.forEach((stop) => {
    if (stop.alternatives) stop.alternatives = stop.alternatives.map((place) => ({ ...savedPlaces.get(place.placeId), ...place }));
    const savedPlace = savedPlaces.get(stop.placeId);
    if (!savedPlace) return;
    if (!stop.isHotel && !stop.isHotelReturn) Object.assign(stop, { category: savedPlace.category, group: savedPlace.group });
    sharedPlaceFields.forEach((field) => {
      if (stop[field] === undefined || stop[field] === null || stop[field] === "") stop[field] = savedPlace[field];
    });
  }));
  if (!state.selectedHotel) state.selectedHotel = inferSelectedHotel();
  state.days.forEach((day) => { day.legs = readyLegs(day.stops); });
  if (!state.mapVisibilityInitialized) {
    state.mapHiddenKeys = state.days.flatMap((day, dayIndex) => day.stops.map((stop, index) => stop.fixedRole?.startsWith("airport") ? mapStopKey(stop, index, dayIndex) : null)).filter(Boolean);
    state.mapVisibilityInitialized = true;
  }
  const airportArrival = state.days[0].stops.find((stop) => stop.fixedRole === "airport_arrival");
  if (airportArrival?.fixedTime) state.days[0].startTime = airportArrival.fixedTime;
  cloudReady = true;
  lastKnownCloudUpdate = loaded.data.updated_at || "";
  lastKnownContentSignature = plannerData.contentSignature || contentHash();
  const loadedPayload = cloudPayload();
  lastCloudSnapshot = JSON.stringify(unsaved ? [cloudTrip.start_time?.slice(0, 5), cloudTrip.stops, cloudTrip.planner_data] : [state.startTime, loadedPayload.rows, loadedPayload.plannerData]);
  cloudSaveFailed = false;
  cloudStopsVersion = loaded.data.stops_version;
  if (unsaved) {
    saveState();
    markUnsaved();
  }
  settleStopsVersion();
  fillMissingPlaces();
  repairBrokenPhotos();
  const loadedCount = state.days.reduce((sum, day) => sum + day.stops.length, 0) + state.wishlist.length;
  setCloudUi(silent ? "실시간 동기화됨" : "공유 여행 연결됨", silent ? "일행의 변경 내용을 자동으로 반영했습니다." : `${loadedCount}개 장소를 불러왔습니다. 경로는 뒤에서 계산합니다.`, "공유 링크 복사");
  showRoute().catch((error) => {
    console.error("Route calculation failed after loading the trip", error);
    setMapStatus("장소 복원 완료 · 일부 경로 계산 실패");
  });
  return true;
}

function wishlistById() {
  return new Map(state.wishlist.filter((place) => place.placeId).map((place) => [place.placeId, place]));
}

function settleStopsVersion() {
  if (cloudSavePending || cloudSaveInFlight || cloudSaveFailed) return;
  state.unsavedBase = null;
  state.stopsVersion = cloudStopsVersion;
  saveLocalState();
}

function scheduleCloudSave() {
  if (!cloudReady || !activeTripId || !supabase) return;
  clearTimeout(cloudSaveTimer);
  cloudSavePending = true;
  cloudSaveTimer = setTimeout(() => {
    cloudSaveTimer = null;
    cloudSavePending = false;
    saveToCloud();
  }, 650);
}

async function saveToCloud() {
  if (!cloudReady || !activeTripId || !supabase) return;
  if (cloudSaveInFlight) {
    scheduleCloudSave();
    return;
  }
  if (cloudSaveFailed) return openSharedTrip(activeTripId, true).catch(failCloudSave);
  const { rows, plannerData } = cloudPayload();
  const snapshot = JSON.stringify([state.startTime, rows, plannerData]);
  if (snapshot === lastCloudSnapshot) return settleStopsVersion();
  cloudSaveInFlight = true;
  cloudStopsVersion = null;
  setCloudUi("저장 중…", "일정을 클라우드에 반영하고 있습니다.", "공유 링크 복사");
  const updatedAt = new Date().toISOString();
  lastKnownCloudUpdate = updatedAt;
  plannerData.contentSignature = contentHash();
  plannerData.writerId = clientInstanceId;
  lastKnownContentSignature = plannerData.contentSignature;
  const replaceResult = await supabase.rpc("namba_replace_trip_state", {
    p_trip_id: activeTripId,
    p_start_time: `${state.startTime}:00`,
    p_planner_data: plannerData,
    p_stops: rows,
    p_updated_at: updatedAt,
  });
  if (replaceResult.error) return failCloudSave(replaceResult.error);
  lastCloudSnapshot = snapshot;
  cloudSaveInFlight = false;
  cloudSaveFailed = false;
  settleStopsVersion();
  setCloudUi("공유 저장됨", "변경 내용이 일행 화면에 실시간 반영됩니다.", "공유 링크 복사");
}

function cloudPayload() {
  if (!state.selectedHotel) state.selectedHotel = inferSelectedHotel();
  const allStops = state.days.flatMap((day, dayIndex) => day.stops.map((stop, index) => ({ stop, index, dayIndex })));
  allStops.push(...state.wishlist.map((stop, index) => ({ stop, index: 1000000 + index, dayIndex: 0, isWishlist: true })));
  const savedPlaces = wishlistById();
  const rows = allStops.map(({ stop, index, dayIndex, isWishlist }) => ({
    trip_id: activeTripId,
    place_id: stop.placeId || null,
    name: stop.name,
    address: stop.address || "",
    latitude: stop.location.lat,
    longitude: stop.location.lng,
    stay_minutes: stop.stayMinutes || 0,
    sort_order: isWishlist ? index : (dayIndex * 1000) + index,
    is_hotel: isWishlist ? false : Boolean(stop.isHotel),
    is_fixed: isWishlist ? false : Boolean(stop.isFixed),
    fixed_role: isWishlist ? null : stop.fixedRole || null,
    fixed_time: isWishlist ? null : stop.fixedTime || null,
    planner_meta: isWishlist
      ? { ...withoutCopies(placeMeta(stop)), isWishlist: true, category: stop.category || "미분류", isFavorite: Boolean(stop.isFavorite) }
      : withoutCopies({
        ...placeMeta(stop),
        dayIndex,
        isCustom: stop.isCustom || null,
        isHotelReturn: stop.isHotelReturn || null,
        customStart: stop.customStart,
        customEnd: stop.customEnd,
        startPlaceName: stop.startPlaceName,
        startLocation: stop.startLocation,
        endPlaceName: stop.endPlaceName,
        note: stop.note,
        manualTravelMinutes: Number(stop.manualTravelMinutes) || null,
        alternatives: stop.alternatives?.length ? stop.alternatives.map((place) => withoutCopies(place, savedPlaces.get(place.placeId))) : null,
      }, savedPlaces.has(stop.placeId) ? placeMeta(savedPlaces.get(stop.placeId)) : {}),
  }));
  const plannerData = {
    tripName: state.tripName,
    startDate: state.startDate,
    tripPhoto: state.tripPhoto,
    expenses: state.expenses,
    participants: state.participants,
    selectedHotel: state.selectedHotel,
    exchangeRate: state.exchangeRate,
    budgets: state.budgets,
    mapHiddenKeys: state.mapHiddenKeys,
    mapVisibilityInitialized: state.mapVisibilityInitialized,
    dayStartTimes: state.days.map((day) => day.startTime),
    dayCount: state.days.length,
  };
  return { rows, plannerData };
}

function placeMeta(stop) {
  const flag = (value) => typeof value === "boolean" ? value : null;
  return {
    category: stop.category || "",
    group: stop.group,
    googleMapsURI: stop.googleMapsURI || "",
    photoUri: stop.photoUri || "",
    rating: Number(stop.rating) || null,
    tabelogRating: Number(stop.tabelogRating) || null,
    tabelogUrl: stop.tabelogUrl || "",
    isReservable: flag(stop.isReservable),
    acceptsCreditCards: flag(stop.acceptsCreditCards),
    acceptsCashOnly: flag(stop.acceptsCashOnly),
    openingHours: stop.openingHours || null,
    openingHoursChecked: stop.openingHoursChecked || null,
    placeDetailsChecked: stop.placeDetailsChecked || null,
    distanceInfo: stop.distanceInfo || null,
  };
}

function setCategory(place, category, group) {
  const copies = state.days.flatMap((day) => day.stops).filter((stop) => !stop.isHotel && !stop.isHotelReturn && isSamePlace(stop, place));
  [place, ...copies].forEach((item) => Object.assign(item, { category, group }));
}

function failCloudSave(error) {
  cloudSaveInFlight = false;
  cloudSaveFailed = true;
  markUnsaved();
  setCloudUi("저장 실패", error.message || "다시 시도해 주세요.", "다시 시도", true);
}

function subscribeToTripChanges() {
  if (!supabase || !activeTripId) return;
  if (realtimeChannel) supabase.removeChannel(realtimeChannel);
  realtimeChannel = supabase
    .channel(`namba-trip-${activeTripId}`)
    .on("postgres_changes", {
      event: "UPDATE",
      schema: "public",
      table: "namba_trips",
      filter: `id=eq.${activeTripId}`,
    }, (payload) => {
      if (payload.new?.planner_data?.writerId === clientInstanceId) {
        if (Date.parse(payload.new.updated_at) !== Date.parse(lastKnownCloudUpdate)) return;
        cloudStopsVersion = payload.new.stops_version ?? null;
        return settleStopsVersion();
      }
      const remoteSignature = payload.new?.planner_data?.contentSignature || "";
      if (remoteSignature && remoteSignature === lastKnownContentSignature) {
        lastKnownCloudUpdate = payload.new?.updated_at || lastKnownCloudUpdate;
        return;
      }
      if (!isNewCloudVersion(payload.new?.updated_at)) return;
      scheduleRealtimeRefresh();
    })
    .subscribe((status) => {
      realtimeLive = status === "SUBSCRIBED";
      if (realtimeLive) setCloudUi("실시간 동기화됨", "일행의 변경 내용이 새로고침 없이 반영됩니다.", "공유 링크 복사");
    });
  clearInterval(realtimeVersionTimer);
  realtimeVersionTimer = setInterval(() => { if (!realtimeLive) checkCloudVersion(); }, 15000);
}

function isNewCloudVersion(updatedAt) {
  return Boolean(updatedAt) && updatedAt !== lastKnownCloudUpdate;
}

async function checkCloudVersion() {
  if (!cloudReady || cloudSavePending || cloudSaveInFlight || document.hidden) return;
  const { data, error } = await supabase.from("namba_trips")
    .select("updated_at,writerId:planner_data->>writerId,contentSignature:planner_data->>contentSignature")
    .eq("id", activeTripId).maybeSingle();
  if (error || data?.writerId === clientInstanceId || !isNewCloudVersion(data?.updated_at)) return;
  if (data.contentSignature && data.contentSignature === lastKnownContentSignature) {
    lastKnownCloudUpdate = data.updated_at;
    return;
  }
  scheduleRealtimeRefresh();
}

function contentHash() {
  return hashText(sharedStateSignature());
}

function hashText(text) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return "h1:" + (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
}

let refreshWhenVisible = false;
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    keepBeforeLeaving();
    if (!cloudSavePending || cloudSaveInFlight) return;
    clearTimeout(cloudSaveTimer);
    cloudSavePending = false;
    saveToCloud();
    return;
  }
  if (cloudSaveFailed) {
    saveToCloud();
  } else if (refreshWhenVisible) {
    refreshWhenVisible = false;
    scheduleRealtimeRefresh();
  } else {
    checkCloudVersion();
  }
});

function scheduleRealtimeRefresh() {
  clearTimeout(realtimeRefreshTimer);
  realtimeRefreshTimer = setTimeout(async () => {
    if (document.hidden) {
      refreshWhenVisible = true;
      return;
    }
    if (cloudSavePending || cloudSaveInFlight) {
      scheduleRealtimeRefresh();
      return;
    }
    try {
      const beforeSignature = sharedStateSignature();
      if (await openSharedTrip(activeTripId, true) && sharedStateSignature() !== beforeSignature) ui?.showSyncToast();
    } catch (error) {
      console.error("Realtime refresh failed", error);
      setCloudUi("실시간 동기화 지연", "연결이 복구되면 최신 내용을 다시 불러옵니다.", "공유 링크 복사");
    }
  }, 700);
}

function setCloudUi(status, hint, button, failed = false) {
  document.querySelector("#cloudStatus").textContent = status;
  document.querySelector("#cloudHint").textContent = hint;
  document.querySelector("#cloudButton").textContent = button;
  if (failed) uiReady.then(() => ui.showProblem?.());
}

function setMapStatus(text) {
  document.querySelector("#mapStatus").textContent = text;
}

async function needMaps() {
  await (mapsBoot ||= bootGoogleMaps());
  return mapsReady;
}

async function bootGoogleMaps() {
  const apiKey = window.NAMBA_PLANNER_CONFIG?.googleMapsApiKey;
  if (!apiKey || apiKey === "YOUR_API_KEY_HERE") {
    mapsFailed = true;
    document.querySelector("#setupNotice").classList.remove("hidden");
    setMapStatus("API 키 연결 필요");
    return;
  }
  window.gm_authFailure = () => {
    mapsReady = false;
    mapsFailed = true;
    setMapStatus("API 키 확인 필요");
    showRoute();
  };
  try {
    await loadScript(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&libraries=places`);
    await ui?.initMap?.();
    mapsReady = !mapsFailed;
  } catch (error) {
    mapsFailed = true;
    console.error(error);
    setMapStatus("Google 지도 로드 실패");
  }
}

async function findPlaces(query, extraFields = []) {
  const center = state.stops[0]?.location || DEFAULT_CENTER;
  const key = `${query}@${center.lat},${center.lng},${extraFields}`;
  if (!searchCache.has(key)) {
    const { Place } = await google.maps.importLibrary("places");
    const { places } = await Place.searchByText({
      textQuery: query,
      fields: ["id", "displayName", "formattedAddress", "location", "primaryType", ...extraFields],
      locationBias: { center, radius: 3000 },
      language: "ko",
      region: "JP",
      maxResultCount: 8,
    });
    searchCache.set(key, places || []);
  }
  return searchCache.get(key);
}

const DETAIL_FIELDS = ["formattedAddress", "location", "googleMapsURI", "photos", "rating", "isReservable", "paymentOptions", "regularOpeningHours"];
const photoOf = (place) => place.photos?.[0]?.getURI?.({ maxWidth: 320, maxHeight: 220 }) || "";

function placeDetails(place) {
  const bool = (value) => typeof value === "boolean" ? value : null;
  return {
    placeId: place.id,
    address: place.formattedAddress || "",
    location: place.location ? { lat: place.location.lat(), lng: place.location.lng() } : null,
    googleMapsURI: place.googleMapsURI || "",
    photoUri: photoOf(place),
    rating: Number(place.rating) || null,
    isReservable: bool(place.isReservable),
    acceptsCreditCards: bool(place.paymentOptions?.acceptsCreditCards),
    acceptsCashOnly: bool(place.paymentOptions?.acceptsCashOnly),
    openingHours: serializeOpeningHours(place.regularOpeningHours),
    openingHoursChecked: true,
  };
}

function inferCategory(text = "", primaryType = "") {
  const value = `${text} ${primaryType}`.toLowerCase();
  const categories = [
    ["라멘", ["라멘", "ramen", "ラーメン"]],
    ["쿠시카츠", ["쿠시카츠", "kushikatsu", "串カツ", "串かつ"]],
    ["스시", ["스시", "초밥", "sushi", "寿司"]],
    ["야키니쿠", ["야키니쿠", "yakiniku", "焼肉"]],
    ["우동", ["우동", "udon", "うどん"]],
    ["오코노미야키", ["오코노미야키", "okonomiyaki", "お好み焼き"]],
    ["타코야키", ["타코야키", "takoyaki", "たこ焼"]],
    ["카페", ["카페", "coffee", "cafe", "café", "喫茶"]],
    ["음식점", ["restaurant", "izakaya", "이자카야"]],
    ["숙소", ["lodging", "hotel", "hostel"]],
    ["관광", ["tourist_attraction", "museum", "shrine", "temple", "castle", "aquarium", "amusement_park"]],
    ["쇼핑", ["store", "shopping_mall", "market"]],
  ];
  return categories.find(([, words]) => words.some((word) => value.includes(word.toLowerCase())))?.[0] || "미분류";
}

function placeRegion(place) {
  const address = place.address || "";
  const { lat, lng } = place.location;
  if (/京都|교토|kyoto/i.test(address) || (lat > 34.84 && lat < 35.16 && lng > 135.64 && lng < 135.92)) return "KYOTO";
  if (/神戸|고베|kobe/i.test(address) || (lat > 34.53 && lat < 34.82 && lng > 134.95 && lng < 135.32)) return "KOBE";
  return "OSAKA";
}

async function buildDistanceInfo(place) {
  const region = placeRegion(place);
  if (region !== "OSAKA") {
    const station = region === "KYOTO"
      ? { name: "교토역", location: { lat: 34.985849, lng: 135.758766 } }
      : { name: "고베역", location: { lat: 34.679476, lng: 135.178103 } };
    const route = await computeRoute(station, place);
    return { region, stationName: station.name, stationMinutes: Math.max(1, Math.ceil((route?.seconds || 0) / 60)) };
  }

  const cell = [place.location.lat, place.location.lng].map((value) => Math.round(value * 200)).join(",");
  if (!stationCache.has(cell)) {
    stationCache.set(cell, google.maps.importLibrary("places")
      .then(({ Place }) => Place.searchByText({
        textQuery: "駅",
        fields: ["displayName", "location"],
        locationBias: { center: place.location, radius: 1200 },
        language: "ko",
        region: "JP",
        maxResultCount: 5,
      }))
      .then(({ places }) => (places || []).filter((item) => item.location).map((item) => ({
        name: item.displayName || "가까운 역",
        location: { lat: item.location.lat(), lng: item.location.lng() },
      })))
      .catch((error) => { stationCache.delete(cell); throw error; }));
  }
  const stations = [...await stationCache.get(cell)].sort((a, b) => straightDistance(a.location, place.location) - straightDistance(b.location, place.location));
  const station = stations[0];
  const stationRoute = station ? await computeRoute(station, place) : null;
  return {
    region,
    stationName: station?.name || "가까운 역",
    stationMinutes: stationRoute ? Math.max(1, Math.ceil(stationRoute.seconds / 60)) : null,
    stationMeters: stationRoute?.meters || null,
    hotelMinutes: null,
    hotelMeters: null,
  };
}

async function fillHotelDistances(places) {
  const hotel = getHotelStop();
  const near = places.filter((place) => place.distanceInfo?.region === "OSAKA");
  if (!hotel || !near.length) return;
  const { RouteMatrix } = await google.maps.importLibrary("routes");
  const { matrix } = await RouteMatrix.computeRouteMatrix({
    origins: [hotel.location],
    destinations: near.map((place) => place.location),
    travelMode: "WALKING",
    fields: ["distanceMeters", "durationMillis"],
  });
  if (!isSamePlace(hotel, getHotelStop())) return;
  matrix.rows[0].items.forEach(({ distanceMeters, durationMillis }, index) => {
    if (distanceMeters) Object.assign(near[index].distanceInfo, { hotelMinutes: Math.max(1, Math.ceil(durationMillis / 60000)), hotelMeters: distanceMeters });
  });
}

async function refreshHotelDistances() {
  const places = state.wishlist.filter((place) => place.distanceInfo?.region === "OSAKA");
  if (!places.length) return;
  places.forEach((place) => Object.assign(place.distanceInfo, { hotelMinutes: null, hotelMeters: null }));
  paint();
  if (await needMaps()) await fillHotelDistances(places).catch((error) => console.error(error));
  else places.forEach((place) => { place.distanceInfo = null; });
  saveState();
  paint();
}

const requested = new Set();

async function fillMissingPlaces() {
  const keyOf = (place) => place.placeId || place.name;
  const places = state.wishlist.filter((place) => (!place.placeDetailsChecked || !place.distanceInfo) && !requested.has(keyOf(place)));
  if (!places.length) return;
  const keys = places.map(keyOf);
  keys.forEach((key) => requested.add(key));
  if (!await needMaps()) return;
  await Promise.all([...places.filter((place) => !place.placeDetailsChecked).map(fillDetails), fillDistances(places.filter((place) => !place.distanceInfo))]);
  places.forEach((place, index) => {
    if (place.placeDetailsChecked && place.distanceInfo || !state.wishlist.includes(place)) requested.delete(keys[index]);
  });
  saveState();
  paint();
}

async function fillDistances(places) {
  await Promise.all(places.map(async (place) => { place.distanceInfo = await buildDistanceInfo(place).catch(() => null); }));
  await fillHotelDistances(places).catch((error) => console.error(error));
}

async function fillDetails(savedPlace) {
  try {
    const { Place } = await google.maps.importLibrary("places");
    let place;
    if (savedPlace.placeId) {
      place = new Place({ id: savedPlace.placeId });
      await place.fetchFields({ fields: DETAIL_FIELDS });
    } else {
      const result = await Place.searchByText({
        textQuery: [savedPlace.name, savedPlace.address].filter(Boolean).join(" "),
        fields: ["id", "displayName", ...DETAIL_FIELDS],
        locationBias: savedPlace.location ? { center: savedPlace.location, radius: 500 } : undefined,
        language: "ko",
        region: "JP",
        maxResultCount: 1,
      });
      place = result.places?.[0];
    }
    savedPlace.placeDetailsChecked = true;
    if (!place) return;
    const copies = state.days.flatMap((day) => day.stops).filter((stop) => isSamePlace(stop, savedPlace));
    const { photoUri, rating, openingHours, ...rest } = placeDetails(place);
    Object.assign(savedPlace, Object.fromEntries(Object.entries(rest).filter(([, value]) => value != null && value !== "")), { openingHours });
    savedPlace.photoUri ||= photoUri;
    savedPlace.rating ||= rating;
    const { placeId, googleMapsURI, address, location, openingHoursChecked } = savedPlace;
    copies.forEach((stop) => Object.assign(stop, { placeId, googleMapsURI, address, location: { ...location }, openingHours, openingHoursChecked }));
  } catch (error) {
    console.info("장소 사진 조회 실패", savedPlace.name, error?.message || "");
  }
}

const brokenPhotoUris = new Set();
const newPhotos = new Map();
document.addEventListener("error", (event) => {
  const uri = event.target instanceof HTMLImageElement ? event.target.getAttribute("src") || "" : "";
  if (!uri.includes("places.googleapis.com")) return;
  brokenPhotoUris.add(uri);
  repairBrokenPhotos();
}, true);

async function repairBrokenPhotos() {
  const broken = () => [...state.wishlist, ...state.days.flatMap((day) => day.stops)].filter((place) => place.placeId && brokenPhotoUris.has(place.photoUri));
  if (!broken().length || !await needMaps()) return;
  await Promise.all([...new Set(broken().map((place) => place.placeId))].map(async (id) => {
    if (!newPhotos.has(id)) newPhotos.set(id, findPhoto(id).catch(() => null));
    const uri = await newPhotos.get(id);
    const places = broken().filter((place) => place.placeId === id);
    if (uri === null || brokenPhotoUris.has(uri) || !places.length) return;
    places.forEach((place) => { place.photoUri = uri; });
    photoSaveTimer ||= setTimeout(() => {
      photoSaveTimer = 0;
      saveState();
      paint();
    }, 150);
  }));
}

async function findPhoto(id) {
  const { Place } = await google.maps.importLibrary("places");
  const place = new Place({ id });
  await place.fetchFields({ fields: ["photos"] });
  return photoOf(place);
}

async function calculateLegs() {
  const calculationVersion = ++legCalculationVersion;
  const dayIndex = state.activeDay;
  const stops = [...state.days[dayIndex].stops];
  const legs = await Promise.all(stops.slice(1).map((stop, index) => computeLeg(legOrigin(stops, index + 1), stop)));
  if (calculationVersion !== legCalculationVersion) return false;
  state.days[dayIndex].legs = legs;
  return true;
}

function legOrigin(stops, index) {
  return stops.slice(0, index).findLast((stop) => !isFree(stop));
}

function legDestination(stop) {
  return stop.isCustom ? { name: stop.startPlaceName, location: stop.startLocation } : stop;
}

async function computeLeg(origin, destinationStop) {
  if (!origin || (destinationStop.isCustom && !destinationStop.startLocation)) return null;
  const destination = legDestination(destinationStop);
  const key = routeLegKey(origin, destination);
  if (legCache.has(key)) return legCache.get(key);
  if (!mapsReady) return null;
  const estimatedWalking = estimateWalkingRoute(origin, destination);
  const tooFarToWalk = estimatedWalking.seconds > 3600;
  const walkingResult = tooFarToWalk ? null : await computeRoute(origin, destination).catch((error) => { console.error(error); return null; });
  const walking = walkingResult || (tooFarToWalk || estimatedWalking.seconds <= 20 * 60 ? estimatedWalking : null);
  const transit = walking && walking.seconds <= 20 * 60
    ? null
    : await computeTransitRoute(origin, destination).catch((error) => { console.warn("Transit route unavailable", error); return null; });
  const sameAsWalking = walking && transit &&
    Math.abs(walking.seconds - transit.seconds) <= 60 &&
    Math.abs((walking.meters || 0) - (transit.meters || 0)) <= 100;
  const leg = { key, walking, transit: sameAsWalking ? null : transit };
  if (walkingResult || transit || tooFarToWalk) legCache.set(key, leg);
  return leg;
}

function toLatLngPath(path) {
  return (path || []).map((p) => ({ lat: typeof p.lat === "function" ? p.lat() : p.lat, lng: typeof p.lng === "function" ? p.lng() : p.lng }));
}

function routeSummary(route) {
  return { meters: route.distanceMeters || 0, seconds: Math.round((route.durationMillis || 0) / 1000), path: toLatLngPath(route.path) };
}

function walkKey(origin, destination) {
  return `${origin.location.lat},${origin.location.lng}>${destination.location.lat},${destination.location.lng}`;
}

function computeRoute(origin, destination) {
  const key = walkKey(origin, destination);
  if (!walkCache.has(key)) {
    walkCache.set(key, google.maps.importLibrary("routes")
      .then(({ Route }) => Route.computeRoutes({
        origin: origin.location,
        destination: destination.location,
        travelMode: "WALKING",
        fields: ["path", "distanceMeters", "durationMillis"],
      }))
      .then(({ routes }) => routes?.[0] ? routeSummary(routes[0]) : null)
      .catch((error) => { walkCache.delete(key); throw error; }));
  }
  return walkCache.get(key);
}

async function computeTransitRoute(origin, destination) {
  if (straightDistance(origin.location, destination.location) < 80) return null;
  const { Route } = await google.maps.importLibrary("routes");
  const { routes } = await Route.computeRoutes({
    origin: origin.location,
    destination: destination.location,
    travelMode: "TRANSIT",
    ...getTransitTiming(origin, destination),
    computeAlternativeRoutes: true,
    transitPreference: {
      allowedTransitModes: ["BUS", "SUBWAY", "TRAIN", "LIGHT_RAIL", "RAIL"],
      routingPreference: "FEWER_TRANSFERS",
    },
    fields: ["path", "distanceMeters", "durationMillis", "localizedValues", "travelAdvisory", "legs"],
  });
  const transitCount = (steps) => steps.filter((step) => step.type === "TRANSIT").length;
  const route = (routes || []).find((candidate) => transitCount(extractJourneySteps(candidate)) > 0);
  if (!route) return null;
  const journeySteps = extractJourneySteps(route);
  return {
    ...routeSummary(route),
    fareText: normalizeFare(route.localizedValues?.transitFare || route.travelAdvisory?.transitFare),
    journeySteps,
    transfers: Math.max(0, transitCount(journeySteps) - 1),
  };
}

function estimateWalkingRoute(origin, destination) {
  const meters = Math.max(1, Math.round(straightDistance(origin.location, destination.location) * 1.18));
  return {
    meters,
    seconds: Math.max(60, Math.round(meters / 1.25)),
    path: [origin.location, destination.location],
    estimated: true,
  };
}

function normalizeWishlist(items) {
  return Array.isArray(items) ? items.map((place) => ({
    ...place,
    category: place.category || inferCategory(place.name),
    isFavorite: place.isFavorite !== false,
  })) : [];
}

function getTransitTiming(origin, destination) {
  const now = new Date();
  const makeNextTime = (time) => {
    const [hours, minutes] = String(time).split(":").map(Number);
    const result = new Date(now);
    result.setHours(hours, minutes, 0, 0);
    if (result <= now) result.setDate(result.getDate() + 1);
    return result;
  };
  if (destination.fixedRole === "airport_departure" && destination.fixedTime) return { arrivalTime: makeNextTime(destination.fixedTime) };
  if (origin.fixedRole === "airport_arrival" && origin.fixedTime) return { departureTime: makeNextTime(origin.fixedTime) };
  return { departureTime: now };
}

function extractJourneySteps(route) {
  return (route.legs || []).flatMap((leg) => leg.steps || []).map((step) => {
    const detail = step.transitDetails;
    const seconds = Math.round((step.durationMillis || step.staticDurationMillis || 0) / 1000);
    if (!detail) return {
      type: "WALK",
      seconds,
      meters: step.distanceMeters || 0,
      instruction: step.navigationInstruction?.instructions || "",
    };
    return {
      type: "TRANSIT",
      seconds,
      meters: step.distanceMeters || 0,
      line: detail.transitLine?.shortName || detail.transitLine?.name || detail.transitLine?.vehicle?.name || "대중교통",
      vehicle: detail.transitLine?.vehicle?.type || "TRANSIT",
      color: detail.transitLine?.color || "",
      headsign: detail.headsign || "",
      from: detail.departureStop?.name || "",
      to: detail.arrivalStop?.name || "",
      departure: formatTransitTime(detail.departureTime),
      arrival: formatTransitTime(detail.arrivalTime),
      stops: detail.stopCount || 0,
    };
  }).filter((step) => step.seconds || step.meters);
}

function formatTransitTime(value) {
  if (!value) return "";
  if (value instanceof Date) return value.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false });
  return String(value);
}

function normalizeFare(value) {
  if (!value) return null;
  if (typeof value === "string") return value;
  return value.text || value.localizedText || null;
}

function getHotelStop() {
  return state.selectedHotel || state.days.flatMap((day) => day.stops).find((stop) => stop.isHotel) || null;
}

function inferSelectedHotel() {
  const candidates = state.days.flatMap((day) => day.stops).filter((stop) => !stop.isCustom && !stop.isHotelReturn && (stop.isHotel || stop.category === "숙소"));
  if (!candidates.length) return null;
  const counts = new Map();
  candidates.forEach((stop) => counts.set(placeKey(stop), (counts.get(placeKey(stop)) || 0) + 1));
  candidates.sort((first, second) => counts.get(placeKey(second)) - counts.get(placeKey(first)));
  return normalizeSelectedHotel(candidates[0]);
}

function placeKey(place) {
  return place?.placeId || `${place?.name}:${place?.location?.lat || ""}:${place?.location?.lng || ""}`;
}

function isSamePlace(first, second) {
  if (!first || !second) return false;
  if (first.placeId && second.placeId) return first.placeId === second.placeId;
  return first.name === second.name && first.location?.lat === second.location?.lat && first.location?.lng === second.location?.lng;
}

function routeLegKey(origin, destination) {
  return `${placeKey(origin)}@${origin.fixedTime || ""}>${placeKey(destination)}@${destination.fixedTime || ""}`;
}

function chooseRecommendedRoute(leg) {
  const walking = leg?.walking;
  const transit = leg?.transit;
  if (!walking) return transit;
  if (!transit) return walking.seconds <= 3600 ? walking : null;
  const walkMinutes = walking.seconds / 60;
  const transitMinutes = transit.seconds / 60;
  if (walkMinutes <= 25 && walking.meters <= 2200) return walking;
  if (walkMinutes <= 40 && transitMinutes >= walkMinutes - 8) return walking;
  return transit;
}

function mapStopKey(stop, index = state.stops.indexOf(stop), dayIndex = state.activeDay) {
  return stop ? `${dayIndex}:${index}:${placeKey(stop)}` : "";
}

function distributeDayBudgets(budgets) {
  const fixedTotal = budgets.days.reduce((sum, value, index) => sum + (budgets.manualDays[index] ? value : 0), 0);
  const autoIndexes = budgets.manualDays.map((manual, index) => manual ? -1 : index).filter((index) => index >= 0);
  const remaining = Math.max(0, budgets.total - fixedTotal);
  const base = autoIndexes.length ? Math.floor(remaining / autoIndexes.length) : 0;
  const extra = remaining - base * autoIndexes.length;
  autoIndexes.forEach((index, position) => { budgets.days[index] = base + (position < extra ? 1 : 0); });
}

function serializeOpeningHours(hours) {
  if (!hours) return null;
  return {
    weekdayDescriptions: Array.isArray(hours.weekdayDescriptions) ? [...hours.weekdayDescriptions] : [],
    periods: Array.isArray(hours.periods) ? hours.periods.map((period) => ({
      open: period.open ? { day: period.open.day, hour: period.open.hour, minute: period.open.minute } : null,
      close: period.close ? { day: period.close.day, hour: period.close.hour, minute: period.close.minute } : null,
    })) : [],
  };
}

function moveInsertionBounds(dayIndex, sourceDayIndex = -1, sourceIndex = -1) {
  const stops = state.days[dayIndex].stops.filter((_, index) => dayIndex !== sourceDayIndex || index !== sourceIndex);
  let minimum = 0;
  while (stops[minimum]?.isFixed && stops[minimum]?.fixedRole !== "airport_departure") minimum += 1;
  const hotel = stops.find((stop) => stop.isHotel) || getHotelStop();
  const fixedAirportIndex = stops.findIndex((stop) => stop.fixedRole === "airport_departure");
  const hasHotelReturn = hotel && stops.length > 1 && stops.at(-1).placeId === hotel.placeId && !stops.at(-1).isHotel;
  const maximum = Math.max(minimum, fixedAirportIndex >= 0 ? fixedAirportIndex : hasHotelReturn ? stops.length - 1 : stops.length);
  return { minimum, maximum };
}

function googlePlaceUrl(place) {
  if (place?.googleMapsURI) return place.googleMapsURI;
  const query = [place?.name, place?.address].filter(Boolean).join(" ");
  const params = new URLSearchParams({ api: "1", query });
  if (place?.placeId) params.set("query_place_id", place.placeId);
  return `https://www.google.com/maps/search/?${params}`;
}

function formatDistance(meters) { return meters < 1000 ? `${Math.round(meters)}m` : `${(meters / 1000).toFixed(1)}km`; }
function straightDistance(a, b) { const x = (a.lat - b.lat) * 111000; const y = (a.lng - b.lng) * 91000; return Math.hypot(x, y); }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

export {
  state, activeTripId, supabase, mapsReady, cloudReady, cloudSaveFailed, brokenPhotoUris, tripReady,
  saveState, saveToCloud, switchDay, needMaps, setCategory, refreshRoute, bootSupabase, shareTrip, listTrips, openTrip, tripIdOf, joinTrip, createTrip, countTripMembers, leaveTrip, setCloudUi, setMapStatus,
  findPlaces, DETAIL_FIELDS, placeDetails, placeMeta, inferCategory, refreshHotelDistances, fillMissingPlaces,
  legOrigin, legDestination, chooseRecommendedRoute, estimateWalkingRoute, mapStopKey, moveInsertionBounds, normalizeSelectedHotel, distributeDayBudgets,
  getHotelStop, placeKey, isSamePlace, googlePlaceUrl, formatDistance, straightDistance, escapeHtml, DEFAULT_CENTER,
};
