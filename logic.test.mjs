import assert from "node:assert/strict";
import { addDays, dateText, daysBetween, groupOf, isFree, kindOf, monthOf, openHours, josa, mergeTrip, removeDay, tripLook, withoutCopies } from "./logic.js";

const row = (id, sort_order, meta = {}, rest = {}) => ({ place_id: id, name: id, sort_order, planner_meta: { dayIndex: 0, ...meta }, ...rest });
const list = (id, sort_order, meta) => row(id, sort_order, { isWishlist: true, ...meta });
const was = ["10:00", [row("가", 0), row("나", 1), row("다", 2, { note: "처음" }), list("가", 1000000)], { dayCount: 2, expenses: [{ id: 1, title: "점심", amount: 10 }, { id: 2, title: "택시", amount: 5 }], participants: ["민"], selectedHotel: { placeId: "h1", name: "첫 숙소" } }];
const mine = ["10:00", [row("가", 0), row("다", 1, { note: "내 메모", dayIndex: 1 }), row("내것", 2), list("가", 1000000), list("새곳", 1000001)], { dayCount: 3, expenses: [{ id: 1, title: "점심", amount: 12 }], participants: ["민", "나"], selectedHotel: { placeId: "h2", name: "내 숙소" } }];
const theirs = {
  name: "여행", start_time: "10:00:00", updated_at: "u", stops_version: 7,
  stops: [row("가", 0, { note: "일행 메모", dayIndex: 0 }), row("나", 1, { note: "지운 곳" }), row("다", 2, { dayIndex: 0, note: "처음" }, { stay_minutes: 90 }), row("일행것", 3), list("가", 1000000, { rating: 4 }), list("일행곳", 1000001)],
  planner_data: { writerId: "w", participants: ["민", "수"], dayCount: 2, expenses: [{ id: 2, title: "택시", amount: 7 }, { id: 3, title: "일행 것", amount: 1 }, { title: "점심 저녁", id: 1, amount: 10 }], selectedHotel: { placeId: "h3", name: "일행 숙소", address: "다른 주소" } },
};
const merged = mergeTrip(was, mine, structuredClone(theirs));
assert.deepEqual(merged.stops.map((stop) => [stop.name, stop.planner_meta.note, stop.planner_meta.dayIndex]), [["가", "일행 메모", 0], ["다", "내 메모", 1], ["내것", undefined, 0], ["일행것", undefined, 0], ["가", undefined, 0], ["새곳", undefined, 0], ["일행곳", undefined, 0]]);
assert.equal(merged.stops[1].stay_minutes, 90);
assert.equal(merged.stops[4].planner_meta.rating, 4);
assert.deepEqual(merged.planner_data, { writerId: "w", participants: ["민", "나", "수"], dayCount: 3, expenses: [{ id: 1, title: "점심 저녁", amount: 12 }, { id: 3, title: "일행 것", amount: 1 }], selectedHotel: { placeId: "h2", name: "내 숙소" } });
assert.deepEqual([merged.start_time, merged.name, merged.updated_at, merged.stops_version], ["10:00:00", "여행", "u", 7]);
assert.deepEqual(mergeTrip(was, was, structuredClone(theirs)).stops, theirs.stops);
assert.deepEqual(mergeTrip([], mine, { stops: [], planner_data: {} }).stops, mine[1]);
assert.deepEqual(mergeTrip(was, ["10:00", [...was[1], row("가", 3)], {}], { stops: was[1], planner_data: {} }).stops.map((stop) => stop.name), ["가", "나", "다", "가", "가"]);

const saved = { category: "우동", photoUri: "a", rating: 4, openingHours: { periods: [1] }, isReservable: true };
assert.deepEqual(withoutCopies({ ...saved, openingHours: { periods: [1] }, note: "", customEnd: null, dayIndex: 0, isReservable: false }, saved), { category: "우동", dayIndex: 0, isReservable: false });
assert.deepEqual(withoutCopies({ category: "", photoUri: "a", rating: null }), { category: "", photoUri: "a" });
assert.equal(groupOf({ category: "우동", group: "쇼핑" }), "쇼핑");
assert.deepEqual(["라멘", "카페", "온천", "상점가", "미분류", "", undefined, "숙소", "구로몬 시장"].map((category) => groupOf({ category })), ["맛집", "카페", "관광", "쇼핑", "기타", "기타", "기타", "기타", "쇼핑"]);
assert.equal(kindOf("미분류"), "기타");

const period = (day, from, to) => ({ open: { day, hour: from, minute: 0 }, close: to === undefined ? null : { day, hour: to, minute: 30 } });
assert.equal(openHours(null, 1), null);
assert.deepEqual(openHours({ periods: [period(0, 0)] }, 3), { time: "24시간", closed: "휴무일 없음" });
assert.deepEqual(openHours({ periods: [1, 2, 3, 4, 5].flatMap((day) => [period(day, 17, 22), period(day, 11, 14)]) }, 1), { time: "11:00 ~ 14:30, 17:00 ~ 22:30", closed: "일, 토 휴무" });
assert.equal(openHours({ periods: [period(1, 11, 22)] }, 2).time, "오늘 휴무");

assert.deepEqual([josa("본점", "을/를"), josa("와나카", "을/를"), josa("본점", "으로/로"), josa("호텔", "으로/로"), josa("GOKAN", "을/를")], ["본점을", "와나카를", "본점으로", "호텔로", "GOKAN를"]);

assert.deepEqual([addDays("2027-01-30", 3), addDays("2028-02-28", 1), addDays("2027-01-01", -1)], ["2027-02-02", "2028-02-29", "2026-12-31"]);
assert.deepEqual([daysBetween("2027-01-14", "2027-01-16"), daysBetween("2026-12-31", "2027-01-01")], [2, 1]);
assert.deepEqual([["2027-01-14", 3], ["2027-01-30", 4], ["2026-12-31", 2], ["2027-01-14", 1]].map((trip) => dateText(...trip)), ["1월 14일 ~ 16일", "1월 30일 ~ 2월 2일", "12월 31일 ~ 1월 1일", "1월 14일"]);
assert.deepEqual([monthOf("2027-01-14"), monthOf("2028-02-01")], [{ title: "2027년 1월", first: "2027-01-01", weekday: 5, days: 31 }, { title: "2028년 2월", first: "2028-02-01", weekday: 2, days: 29 }]);
assert.deepEqual(tripLook({ startDate: "2027-01-14", tripPhoto: "data:image/jpeg;base64,/9j/AA==" }), { startDate: "2027-01-14", tripPhoto: "data:image/jpeg;base64,/9j/AA==" });
assert.deepEqual([{}, { startDate: "2027-13-40", tripPhoto: "https://x.test/a.jpg" }, { startDate: 5, tripPhoto: "data:image/svg+xml,x" }].map(tripLook), Array(3).fill({ startDate: null, tripPhoto: "" }));

const state = {
  days: [{ stops: [] }, { stops: [{ name: "호텔", isHotel: true }, { name: "가", placeId: "a", alternatives: [] }, { name: "나", placeId: "b" }, { name: "자유", isCustom: true }] }, { stops: [] }],
  budgets: { days: [0, 10, 20, 30], manualDays: [false, true, false, true] },
  expenses: [{ dayIndex: -1 }, { dayIndex: 0 }, { dayIndex: 1 }, { dayIndex: 2 }],
  mapHiddenKeys: ["0:1:a", "1:1:a", "2:3:x:1:2"],
  wishlist: [{ name: "가", placeId: "a" }],
};
removeDay(state, 1);
assert.equal(state.days.length, 2);
assert.deepEqual(state.budgets, { days: [0, 10, 30], manualDays: [false, true, true] });
assert.deepEqual(state.expenses.map((expense) => expense.dayIndex), [-1, 0, -1, 1]);
assert.deepEqual(state.mapHiddenKeys, ["0:1:a", "1:3:x:1:2"]);
assert.deepEqual(state.wishlist.map((place) => place.name), ["가", "나"]);
assert.deepEqual([{ isCustom: true }, { isCustom: true, customStart: "12:00" }, { name: "가" }].map(isFree), [true, false, false]);
console.log("통과");
