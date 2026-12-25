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

const OWN_FIELDS = new Set(["placeId", "name", "address", "location", "category"]);

export function withoutCopies(place, saved = {}) {
  return Object.fromEntries(Object.entries(place).filter(([key, value]) => OWN_FIELDS.has(key) || (value != null && value !== "" && (saved[key] === undefined || JSON.stringify(value) !== JSON.stringify(saved[key])))));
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

export function removeDay(state, index) {
  const [day] = state.days.splice(index, 1);
  state.budgets.days.splice(index + 1, 1);
  state.budgets.manualDays.splice(index + 1, 1);
  state.expenses.forEach((expense) => {
    if (expense.dayIndex === index) expense.dayIndex = -1;
    else if (expense.dayIndex > index) expense.dayIndex -= 1;
  });
  state.mapHiddenKeys = state.mapHiddenKeys.flatMap((key) => {
    const [, dayIndex, rest] = key.match(/^(\d+)(:.*)$/s) || [];
    if (Number(dayIndex) === index) return [];
    return Number(dayIndex) > index ? [`${dayIndex - 1}${rest}`] : [key];
  });
  const known = new Set(state.wishlist.map((place) => place.placeId || place.name));
  day.stops.filter((stop) => isVisit(stop) && !known.has(stop.placeId || stop.name)).forEach(({ alternatives, ...place }) => {
    known.add(place.placeId || place.name);
    state.wishlist.push({ ...place, isFavorite: true });
  });
}

export const isVisit = (stop) => !stop.isFixed && !stop.isHotel && !stop.isHotelReturn && !stop.isCustom;
