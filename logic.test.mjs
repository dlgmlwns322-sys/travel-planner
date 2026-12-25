import assert from "node:assert/strict";
import { groupOf, kindOf, openHours, josa, removeDay, withoutCopies } from "./logic.js";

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
console.log("통과");
