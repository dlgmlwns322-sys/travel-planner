const GROUP_WORDS = [
  ["기타", /^$|미분류|기타|숙소|호텔|공항/],
  ["카페", /카페|커피|디저트|베이커리|빵/],
  ["관광", /관광|온천|신사|사원|공원|전망|박물관|미술관|수족관|유니버설|테마파크|체험|명소|성$/],
  ["쇼핑", /쇼핑|상점|상가|백화점|마트|돈키|드럭|편의점|시장|잡화|의류/],
];
const WEEKDAYS = [..."일월화수목금토"];

export const GROUPS = ["전체", "맛집", "카페", "관광", "쇼핑", "기타"];

export const kindOf = (category) => !category || category === "미분류" ? "기타" : category;

export const groupOf = ({ group, category }) => group || GROUP_WORDS.find(([, words]) => words.test(category || ""))?.[0] || "맛집";

const AIRPORT_NAME = /(공항|空港|airport)(\s*\([^)]*\))?([\s제\d여객국내선]*(터미널|terminal)\s*\d*)?$/i;

export const isAirport = (place) => place.fixedRole?.startsWith("airport") || /공항$/.test(place.category) || (groupOf(place) === "기타" && AIRPORT_NAME.test(place.name));

export function pagesTurned(moved, speed, width, frame) {
  const reach = Math.abs(moved) + 40 * Math.abs(speed) * frame;
  if (reach <= 80 || (moved * speed < 0 && Math.abs(speed) > 0.05)) return 0;
  return -Math.sign(moved) * Math.max(1, Math.round(reach / (width * 0.78)));
}

export function pageNumbers(page, count) {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index);
  if (page < 4) return [0, 1, 2, 3, 4, null, count - 1];
  if (page > count - 5) return [0, null, count - 5, count - 4, count - 3, count - 2, count - 1];
  return [0, null, page - 1, page, page + 1, null, count - 1];
}

export function glideTo(from, to, elapsed) {
  const left = (to - from) * 0.9 ** (elapsed / 16);
  return Math.abs(left) < 1 ? to : to - left;
}

const NAVER_GROUPS = [
  ["관광", /^(여행|관람|레저|스포츠|문화|불교)|방탈출|키즈카페/],
  ["카페", /카페|베이커리/],
  ["쇼핑", /^(쇼핑|가구)|편의점/],
  ["맛집", /음식|[한중일양분]식|술집|도시락|뷔페|치킨|피자|레스토랑|요리/],
];
const NAVER_KINDS = { 육류: "고기요리", 관람: "체험", 일본식라면: "라멘" };

export function naverKind(kind) {
  if (!kind) return { category: "미분류" };
  if (/^숙박/.test(kind)) return { category: "숙소" };
  const leaf = kind.split(">").at(-1).split(",")[0];
  const category = NAVER_KINDS[leaf] || leaf;
  const group = NAVER_GROUPS.find(([, words]) => words.test(kind))?.[0] || "기타";
  return groupOf({ category }) === group ? { category } : { category, group };
}

const townOf = (word) => word.replace(/(?<=..)(특별자치도|특별자치시|특별시|광역시|시|군|도)$/, "");
export const naverQueries = (query, city) => query.split(/\s+/).some((word) => townOf(word) === townOf(city)) ? [query] : [query, `${city} ${query}`];

const OWN_FIELDS = new Set(["placeId", "name", "address", "location", "category"]);

export function withoutCopies(place, saved = {}) {
  return Object.fromEntries(Object.entries(place).filter(([key, value]) => OWN_FIELDS.has(key) || (value != null && value !== "" && (saved[key] === undefined || JSON.stringify(value) !== JSON.stringify(saved[key])))));
}

const tidy = (value) => {
  if (Array.isArray(value)) return value.map(tidy);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map((key) => [key, tidy(value[key])]).filter(([, item]) => item !== null));
  return value === "" ? null : value ?? null;
};
const keepMine = (base, mine, theirs) => JSON.stringify(tidy(mine)) === JSON.stringify(tidy(base)) ? theirs : mine;
const mergeFields = (rules = {}) => (base, mine, theirs) => Object.fromEntries(Object.keys({ ...theirs, ...mine })
  .map((key) => [key, (rules[key] || keepMine)(base?.[key], mine?.[key], theirs?.[key])]));
const mergeList = (keyOf, merge) => (...lists) => {
  const [base, mine, theirs] = lists.map((list) => {
    const seen = new Map();
    return new Map((list || []).map((item) => {
      const key = String(keyOf(item));
      seen.set(key, (seen.get(key) || 0) + 1);
      return [`${key}#${seen.get(key)}`, item];
    }));
  });
  return [
    ...[...mine].filter(([key]) => theirs.has(key) || !base.has(key)).map(([key, item]) => theirs.has(key) ? merge(base.get(key), item, theirs.get(key)) : item),
    ...[...theirs].filter(([key]) => !mine.has(key) && !base.has(key)).map(([, item]) => item),
  ];
};
const mergeStops = mergeList(
  (row) => [Boolean(row.planner_meta?.isWishlist), Boolean(row.planner_meta?.isHotelReturn), row.place_id || row.name],
  mergeFields({ planner_meta: mergeFields({ alternatives: mergeList((place) => place.placeId || place.name, keepMine) }) }),
);
const mergePlanner = mergeFields();

export function mergeTrip([baseStops, basePlanner], [stops, planner], theirs) {
  return {
    ...theirs,
    stops: mergeStops(baseStops, stops, theirs.stops).sort((first, second) => first.sort_order - second.sort_order || 0),
    planner_data: mergePlanner(basePlanner, planner, theirs.planner_data),
  };
}

export function openHours(hours, weekday) {
  const periods = (hours?.periods || []).filter((period) => period.open);
  if (!periods.length) return null;
  if (periods.length === 1 && !periods[0].close) return { time: "24시간", closed: "휴무일 없음" };
  const clock = ({ hour, minute }) => `${String(hour).padStart(2, "0")}:${String(minute || 0).padStart(2, "0")}`;
  const today = periods.filter((period) => period.open.day === weekday)
    .sort((a, b) => a.open.hour - b.open.hour)
    .map((period) => period.close ? `${clock(period.open)} ~ ${clock(period.close)}` : "24시간");
  const closed = WEEKDAYS.filter((_, day) => !periods.some((period) => period.open.day === day));
  return { time: today.join(", ") || "오늘 휴무", closed: closed.length ? `${closed.join(", ")} 휴무` : "휴무일 없음" };
}

export function josa(word, pair) {
  const [closed, open] = pair.split("/");
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  const final = code >= 0 && code < 11172 ? code % 28 : 0;
  return word + (final && !(closed === "으로" && final === 8) ? closed : open);
}

const DAY = 86400000;
export const addDays = (date, count) => new Date(Date.parse(date) + count * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / DAY;

export function dateText(start, count) {
  const [from, to] = [start, addDays(start, count - 1)].map((date) => date.split("-").map(Number));
  const text = `${from[1]}월 ${from[2]}일`;
  return count === 1 ? text : `${text} ~ ${from[1] === to[1] ? "" : `${to[1]}월 `}${to[2]}일`;
}

export function monthOf(date) {
  const [year, month] = date.split("-").map(Number);
  const first = `${date.slice(0, 7)}-01`;
  return { title: `${year}년 ${month}월`, first, weekday: new Date(first).getUTCDay(), days: new Date(Date.UTC(year, month, 0)).getUTCDate() };
}

const isSpot = (spot) => Number.isFinite(spot?.lat) && Number.isFinite(spot?.lng);

const jpegOf = (uri) => /^data:image\/jpeg;base64,[\w+/=]+$/.test(uri) ? uri : "";

export const tripLook = ({ startDate, tripPhoto, tripCover, tripCoverY, destination }) => ({
  startDate: /^20\d\d-\d\d-\d\d$/.test(startDate) && !Number.isNaN(Date.parse(startDate)) ? startDate : null,
  tripPhoto: jpegOf(tripPhoto),
  tripCover: jpegOf(tripCover),
  tripCoverY: Number.isFinite(parseFloat(tripCoverY)) ? Math.min(100, Math.max(0, parseFloat(tripCoverY))) : 50,
  destination: destination?.name && isSpot(destination.location) ? { name: String(destination.name), country: String(destination.country || ""), location: { lat: destination.location.lat, lng: destination.location.lng } } : null,
});

export function removeDay(state, index) {
  const [day] = state.days.splice(index, 1);
  const known = new Set(state.wishlist.map((place) => place.placeId || place.name));
  day.stops.filter(isVisit).forEach(({ alternatives, ...place }) => {
    const key = place.placeId || place.name;
    if (known.has(key)) return;
    known.add(key);
    state.wishlist.push(place);
  });
}

export function sharedName(query) {
  const params = new URLSearchParams(query);
  const given = ["title", "text", "url"].map((key) => params.get(key));
  if (given.every((value) => value === null)) return null;
  const lines = given.join("\n").replace(/https?:\/\/\S+/g, "").split("\n");
  return (lines.map((line) => line.replace(/^\s*\[네이버 ?지도\]/, "").replace(/ - Google (지도|Maps)\s*$/, "").trim()).find(Boolean) || "").slice(0, 80);
}

export function routeLink(places, { korea, android, page }) {
  const spots = places.slice(0, korea ? 7 : 11);
  const [start, end, between] = [spots[0], spots.at(-1), spots.slice(1, -1)];
  const at = ({ location }) => `${location.lat},${location.lng}`;
  if (korea) {
    const query = [["s", start], ["d", end], ...between.map((spot, index) => [`v${index + 1}`, spot])]
      .map(([key, { location, name }]) => `${key}lat=${location.lat}&${key}lng=${location.lng}&${key}name=${encodeURIComponent(name)}`)
      .concat(`appname=${encodeURIComponent(page)}`).join("&");
    return { count: spots.length, url: android ? `intent://route/car?${query}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;end` : `nmap://route/car?${query}` };
  }
  const params = { api: "1", travelmode: "walking", origin: at(start), destination: at(end), ...(between.length && { waypoints: between.map(at).join("|") }) };
  const ids = { origin_place_id: start.placeId, destination_place_id: end.placeId, ...(between.length && { waypoint_place_ids: between.map((spot) => spot.placeId).join("|") }) };
  const link = (all) => `https://www.google.com/maps/dir/?${new URLSearchParams(all)}`;
  const exact = link({ ...params, ...ids });
  return { count: spots.length, url: spots.every(({ placeId }) => placeId && !placeId.startsWith("naver:")) && exact.length <= 2048 ? exact : link(params) };
}

export const isFree = (stop) => Boolean(stop.isCustom && !stop.customStart);

export const isVisit = (stop) => !stop.isFixed && !stop.isHotel && !stop.isHotelReturn && !stop.isCustom;
