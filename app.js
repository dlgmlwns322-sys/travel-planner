import { isFree, mergeTrip, naverKind, naverQueries, sharedName, tripLook, withoutCopies } from "./logic.js";

const DEFAULT_CENTER = { lat: 34.6654, lng: 135.5013 };
const SAME_AREA = 200000;
const NAVER_AREA = 150000;
const LEDGER_KEYS = ["expenses", "participants", "exchangeRate", "budgets"];
const STORAGE_KEY_PREFIX = "namba-walk-planner-v2";
const REQUIRED_START_TIME = "10:00:00";
let ui = null;
let activeTripId = new URLSearchParams(location.search).get("trip");
const SHARED_KEY = "tap-shared-place";
const [handedTrip, handed] = JSON.parse(sessionStorage.getItem(SHARED_KEY) || "[]");
sessionStorage.removeItem(SHARED_KEY);
const shared = activeTripId ? null : sharedName(location.search);
if (shared !== null) history.replaceState(null, "", location.pathname);

function storageKey() {
  return `${STORAGE_KEY_PREFIX}:${activeTripId || "draft"}`;
}

const LAST_TRIP_KEY = `${STORAGE_KEY_PREFIX}:last`;
const opened = loadState();
const resumed = !activeTripId && isBlank(opened) && localStorage.getItem(LAST_TRIP_KEY);
if (resumed) enterTrip(resumed);
const state = resumed ? loadState() : opened;
Object.defineProperty(state, "stops", { get: () => state.days[state.activeDay].stops });
let mapsReady = false;
let mapsBoot = null;
let cloudSaveFailed = false;
let cloudStopsVersion = null;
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
const searchCache = new Map();
let cloudReady = false;
let left = false;
let supabase = null;
const clientInstanceId = crypto.randomUUID();

navigator.serviceWorker?.register("sw.js").catch(console.error);
const uiReady = startUi();
window.addEventListener("pagehide", keepBeforeLeaving);
window.addEventListener("online", () => { if (cloudSaveFailed) saveToCloud(); });
const tripReady = bootSupabase();

async function startUi() {
  ui = await import("./mobile.js");
  paint();
  if (shared !== null) ui.askTrip(shared);
  else if (handedTrip === activeTripId) ui.addShared(handed);
  tripReady.then(() => { if (!activeTripId || cloudReady) fillMissingPlaces(); });
}

function paint() {
  ui?.render();
}

function showProblem() {
  uiReady.then(() => ui.showProblem());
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
      return { tripName: saved.tripName || "오사카 여행", ...tripLook(saved), activeDay: Math.min(days.length - 1, Math.max(0, saved.activeDay || 0)), days, wishlist: normalizeWishlist(saved.wishlist), ledger: saved.ledger || ledgerOf(saved), selectedHotel: normalizeSelectedHotel(saved.selectedHotel), stopsVersion: saved.stopsVersion ?? null, unsavedBase: saved.unsavedBase ?? null };
    }
  } catch {}
  return { tripName: "오사카 여행", ...tripLook({}), activeDay: 0, days: normalizeDays([]), wishlist: [], ledger: {}, selectedHotel: null, stopsVersion: null, unsavedBase: null };
}

function isBlank(trip) {
  return trip.tripName === "오사카 여행" && !trip.wishlist.length && !trip.selectedHotel && trip.days.every((day) => !day.stops.length);
}

function enterTrip(tripId) {
  activeTripId = tripId;
  history.replaceState(history.state, "", `${location.pathname}?trip=${encodeURIComponent(tripId)}`);
}

function normalizeSelectedHotel(value) {
  if (!value?.name || !value?.location) return null;
  return { placeId: value.placeId || null, name: value.name, address: value.address || "", location: value.location, googleMapsURI: value.googleMapsURI || "", category: "숙소" };
}

function ledgerOf(data) {
  return Object.fromEntries(LEDGER_KEYS.filter((key) => data[key] != null).map((key) => [key, data[key]]));
}

function normalizeDays(days) {
  return Array.from({ length: Math.max(1, days.length) }, (_, index) => ({
    stops: Array.isArray(days[index]?.stops) ? days[index].stops : [],
  }));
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
    Boolean(stop.isHotel), Boolean(stop.isHotelReturn), Boolean(stop.isFixed), stop.fixedRole || null, stop.fixedTime || null,
    Boolean(stop.isCustom), stop.customStart || null, stop.customEnd || null, stop.startPlaceName || null, stop.endPlaceName || null,
    stop.note || "", [stop.category, stop.group].filter(Boolean).join(),
    (stop.alternatives || []).map((place) => [place.placeId || null, place.name || "", place.address || "", place.category || ""]),
  ];
  return JSON.stringify({
    trip: [state.tripName, state.startDate, state.tripPhoto, state.tripCover, state.tripCoverY, state.destination],
    days: state.days.map((day) => day.stops.map(stopFields)),
    wishlist: state.wishlist.map(stopFields),
    selectedHotel: state.selectedHotel,
  });
}

function switchDay(dayIndex) {
  if (dayIndex < 0 || dayIndex >= state.days.length || dayIndex === state.activeDay) return;
  state.activeDay = dayIndex;
  saveLocalState();
  paint();
}

function saveAndPaint() {
  saveState();
  paint();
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

    if (!activeTripId && isBlank(state)) {
      const [recent] = await listTrips();
      if (recent && isBlank(state)) enterTrip(recent.id);
    }
    if (activeTripId) {
      await openSharedTrip(activeTripId);
      if (cloudReady) {
        localStorage.setItem(LAST_TRIP_KEY, activeTripId);
        subscribeToTripChanges();
      }
    }
  } catch (error) {
    console.error("Supabase initialization failed", error);
    supabase = null;
    showProblem();
  }
}

async function shareTrip(pin) {
  const { data, error } = await supabase.rpc("namba_create_trip", {
    p_name: state.tripName,
    p_start_time: REQUIRED_START_TIME,
    p_invite_code: pin,
  });
  if (error) {
    console.error(error);
    showProblem();
    return false;
  }
  enterTrip(data);
  cloudReady = true;
  await saveToCloud();
  if (cloudSaveFailed) return false;
  localStorage.setItem(LAST_TRIP_KEY, data);
  localStorage.removeItem(`${STORAGE_KEY_PREFIX}:draft`);
  subscribeToTripChanges();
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

function handOver(tripId, name) {
  sessionStorage.setItem(SHARED_KEY, JSON.stringify([tripId, name]));
  openTrip(tripId);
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
  const { data, error } = await supabase.rpc("namba_create_trip", { p_name: name, p_start_time: REQUIRED_START_TIME, p_invite_code: pin });
  if (error) throw new Error(error.message || "새 여행을 만들지 못했습니다.");
  const initialized = await supabase.rpc("namba_replace_trip_state", {
    p_trip_id: data,
    p_start_time: REQUIRED_START_TIME,
    p_planner_data: { selectedHotel: null, dayCount: days, tripName: name, ...tripLook(look) },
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
  localStorage.removeItem(LAST_TRIP_KEY);
  window.addEventListener("pageshow", () => location.reload());
  const [next] = supabase ? await listTrips().catch(() => []) : [];
  location.replace(next ? `${location.pathname}?trip=${encodeURIComponent(next.id)}` : location.pathname);
}

async function openSharedTrip(tripId) {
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
    if (resumed === tripId) {
      localStorage.removeItem(LAST_TRIP_KEY);
      return location.replace(location.pathname);
    }
    await uiReady;
    const pin = ui.askPin();
    if (!pin || !await joinTrip(tripId, pin.trim())) return;
    loaded = await loadTrip(null);
    if (loaded.error) throw loaded.error;
    if (!loaded.data) throw new Error("여행을 찾을 수 없습니다.");
  }
  const cloudTrip = loaded.data;
  if (unsaved) {
    const { rows, plannerData: mine } = cloudPayload();
    loaded.data = mergeTrip(JSON.parse(unsavedBase || "[]").slice(-2), [rows, mine], cloudTrip);
  }
  const stopsRows = loaded.data.stops;
  const keptDays = stopsRows ? [] : state.days.map((day) => day.stops);
  const plannerData = loaded.data.planner_data || {};
  Object.assign(state, tripLook(plannerData), { tripName: plannerData.tripName || loaded.data.name || state.tripName });
  const dayIndexOf = (stop) => Math.max(0, Number(stop.planner_meta?.dayIndex) || 0);
  const lastDay = stopsRows ? Math.max(0, ...stopsRows.filter((stop) => stop.planner_meta?.isWishlist !== true).map(dayIndexOf)) : keptDays.findLastIndex((stops) => stops.length);
  const storedDayCount = Math.max(1, Number(plannerData.dayCount) || 0, Array.isArray(plannerData.dayStartTimes) ? plannerData.dayStartTimes.length : 0, lastDay + 1);
  state.days = Array.from({ length: storedDayCount }, (_, index) => ({ stops: keptDays[index] || [] }));
  state.activeDay = Math.min(state.activeDay, state.days.length - 1);
  if (stopsRows) state.wishlist = [];
  state.ledger = ledgerOf(plannerData);
  state.selectedHotel = normalizeSelectedHotel(plannerData.selectedHotel);
  stopsRows?.forEach((stop) => {
    const place = {
      placeId: stop.place_id,
      name: stop.name,
      address: stop.address,
      location: { lat: stop.latitude, lng: stop.longitude },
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
  cloudReady = true;
  lastKnownCloudUpdate = loaded.data.updated_at || "";
  lastKnownContentSignature = plannerData.contentSignature || contentHash();
  const loadedPayload = cloudPayload();
  lastCloudSnapshot = JSON.stringify(unsaved ? [cloudTrip.stops, cloudTrip.planner_data] : [loadedPayload.rows, loadedPayload.plannerData]);
  cloudSaveFailed = false;
  cloudStopsVersion = loaded.data.stops_version;
  if (unsaved) {
    saveState();
    markUnsaved();
  }
  settleStopsVersion();
  fillMissingPlaces();
  repairBrokenPhotos();
  paint();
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
  if (cloudSaveFailed) return openSharedTrip(activeTripId).catch(failCloudSave);
  const { rows, plannerData } = cloudPayload();
  const snapshot = JSON.stringify([rows, plannerData]);
  if (snapshot === lastCloudSnapshot) return settleStopsVersion();
  cloudSaveInFlight = true;
  cloudStopsVersion = null;
  const updatedAt = new Date().toISOString();
  lastKnownCloudUpdate = updatedAt;
  plannerData.contentSignature = contentHash();
  plannerData.writerId = clientInstanceId;
  lastKnownContentSignature = plannerData.contentSignature;
  const replaceResult = await supabase.rpc("namba_replace_trip_state", {
    p_trip_id: activeTripId,
    p_start_time: REQUIRED_START_TIME,
    p_planner_data: plannerData,
    p_stops: rows,
    p_updated_at: updatedAt,
  });
  if (replaceResult.error) return failCloudSave(replaceResult.error);
  lastCloudSnapshot = snapshot;
  cloudSaveInFlight = false;
  cloudSaveFailed = false;
  settleStopsVersion();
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
    sort_order: isWishlist ? index : (dayIndex * 1000) + index,
    is_hotel: isWishlist ? false : Boolean(stop.isHotel),
    is_fixed: isWishlist ? false : Boolean(stop.isFixed),
    fixed_role: isWishlist ? null : stop.fixedRole || null,
    fixed_time: isWishlist ? null : stop.fixedTime || null,
    planner_meta: isWishlist
      ? { ...withoutCopies(placeMeta(stop)), isWishlist: true, category: stop.category || "미분류" }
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
        alternatives: stop.alternatives?.length ? stop.alternatives.map((place) => withoutCopies(place, savedPlaces.get(place.placeId))) : null,
      }, savedPlaces.has(stop.placeId) ? placeMeta(savedPlaces.get(stop.placeId)) : {}),
  }));
  const plannerData = {
    tripName: state.tripName,
    startDate: state.startDate,
    tripPhoto: state.tripPhoto,
    tripCover: state.tripCover,
    tripCoverY: state.tripCoverY,
    destination: state.destination,
    ...state.ledger,
    selectedHotel: state.selectedHotel,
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
    isReservable: flag(stop.isReservable),
    acceptsCreditCards: flag(stop.acceptsCreditCards),
    acceptsCashOnly: flag(stop.acceptsCashOnly),
    openingHours: stop.openingHours ? { periods: stop.openingHours.periods || [] } : null,
    placeDetailsChecked: stop.placeDetailsChecked || null,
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
  console.error("Cloud save failed", error);
  showProblem();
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
    .subscribe((status) => { realtimeLive = status === "SUBSCRIBED"; });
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
      if (await openSharedTrip(activeTripId) && sharedStateSignature() !== beforeSignature) ui?.showSyncToast();
    } catch (error) {
      console.error("Realtime refresh failed", error);
    }
  }, 700);
}

async function needMaps() {
  await (mapsBoot ||= bootGoogleMaps());
  return mapsReady;
}

async function bootGoogleMaps() {
  const apiKey = window.NAMBA_PLANNER_CONFIG?.googleMapsApiKey;
  if (!apiKey || apiKey === "YOUR_API_KEY_HERE") return;
  let refused = false;
  window.gm_authFailure = () => {
    refused = true;
    mapsReady = false;
  };
  try {
    await loadScript(`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&v=weekly&libraries=places`);
    mapsReady = !refused;
  } catch (error) {
    console.error(error);
  }
}

const tripCenter = () => state.destination?.location || DEFAULT_CENTER;
const tripCountry = () => state.destination ? state.destination.country || undefined : "JP";

function searchArea() {
  const center = state.stops.find((stop) => !stop.isCustom)?.location;
  if (center && (!state.destination || straightDistance(center, tripCenter()) < SAME_AREA)) return { center, radius: 3000 };
  return { center: tripCenter(), radius: state.destination ? 20000 : 3000 };
}

async function findDestinations(input) {
  const { AutocompleteSuggestion } = await google.maps.importLibrary("places");
  const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
    input, language: "ko", includedPrimaryTypes: ["locality", "administrative_area_level_1", "administrative_area_level_2", "island", "country"],
  });
  return suggestions.map(({ placePrediction }) => ({ name: placePrediction.mainText.text, area: placePrediction.secondaryText?.text || "", source: placePrediction }));
}

async function destinationOf({ name, source }) {
  const place = source.toPlace();
  await place.fetchFields({ fields: ["location", "addressComponents"] });
  return { name, country: place.addressComponents?.find((part) => part.types.includes("country"))?.shortText || "", location: place.location.toJSON() };
}

async function findPlaces(query, extraFields = []) {
  const locationBias = searchArea();
  const { center } = locationBias;
  const key = `${query}@${center.lat},${center.lng},${extraFields}`;
  if (!searchCache.has(key)) {
    const { Place } = await google.maps.importLibrary("places");
    const { places } = await Place.searchByText({
      textQuery: query,
      fields: ["id", "displayName", "formattedAddress", "location", "primaryType", ...extraFields],
      locationBias,
      language: "ko",
      region: tripCountry(),
      maxResultCount: 8,
    });
    searchCache.set(key, places || []);
  }
  return searchCache.get(key);
}

const inKorea = () => state.destination?.country === "KR";

async function askNaver(query) {
  const key = `naver:${query}`;
  if (!searchCache.has(key)) {
    const { data, error } = await supabase.functions.invoke("namba-naver-places", { body: { query } });
    if (error) throw error;
    searchCache.set(key, data.places.map(({ name, kind, address, location }) => ({
      placeId: `naver:${name}:${location.lat},${location.lng}`, name, address, location, ...naverKind(kind),
      googleMapsURI: `https://map.naver.com/p/search/${encodeURIComponent(`${name} ${address}`)}`, placeDetailsChecked: true,
    })));
  }
  return searchCache.get(key);
}

async function findNaverPlaces(query, anywhere) {
  await tripReady;
  anywhere ||= state.destination.name === "대한민국";
  const lists = await Promise.all((anywhere ? [query] : naverQueries(query, state.destination.name)).map(askNaver));
  const places = [...new Map(lists.flat().map((place) => [place.placeId, { ...place }])).values()];
  const near = places.filter((place) => straightDistance(place.location, tripCenter()) < NAVER_AREA);
  return anywhere || !near.length ? places : near;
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

const requested = new Set();

async function fillMissingPlaces() {
  const keyOf = (place) => place.placeId || place.name;
  const places = state.wishlist.filter((place) => !place.placeDetailsChecked && !requested.has(keyOf(place)));
  if (!places.length) return;
  const keys = places.map(keyOf);
  keys.forEach((key) => requested.add(key));
  if (!await needMaps()) return;
  await Promise.all(places.map(fillDetails));
  places.forEach((place, index) => {
    if (place.placeDetailsChecked || !state.wishlist.includes(place)) requested.delete(keys[index]);
  });
  saveState();
  paint();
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
        region: tripCountry(),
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
    const { placeId, googleMapsURI, address, location } = savedPlace;
    copies.forEach((stop) => Object.assign(stop, { placeId, googleMapsURI, address, location: { ...location }, openingHours }));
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
  if (!broken().length || await window.caches?.match("photo-limit") || !await needMaps()) return;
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

function legOrigin(stops, index) {
  return stops.slice(0, index).findLast((stop) => !isFree(stop));
}

function legDestination(stop) {
  return stop.isCustom ? { name: stop.startPlaceName, location: stop.startLocation } : stop;
}

function normalizeWishlist(items) {
  return Array.isArray(items) ? items.map((place) => ({
    ...place,
    category: place.category || inferCategory(place.name),
  })) : [];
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

function serializeOpeningHours(hours) {
  if (!hours) return null;
  return {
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
function straightDistance(a, b) { const x = (a.lat - b.lat) * 111000; const y = (a.lng - b.lng) * 111000 * Math.cos(a.lat * Math.PI / 180); return Math.hypot(x, y); }
function escapeHtml(value) { return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]); }

export {
  state, activeTripId, supabase, cloudReady, cloudSaveFailed, brokenPhotoUris, tripReady,
  saveAndPaint, saveToCloud, switchDay, needMaps, setCategory, bootSupabase, shareTrip, listTrips, openTrip, handOver, tripIdOf, joinTrip, createTrip, countTripMembers, leaveTrip,
  inKorea, findNaverPlaces, findPlaces, findDestinations, destinationOf, tripCenter, DETAIL_FIELDS, placeDetails, inferCategory, fillMissingPlaces,
  legOrigin, legDestination, moveInsertionBounds, normalizeSelectedHotel,
  getHotelStop, placeKey, isSamePlace, googlePlaceUrl, formatDistance, straightDistance, escapeHtml,
};
