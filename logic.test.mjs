import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { addDays, dateText, daysBetween, glideTo, groupOf, isAirport, isFree, kindOf, monthOf, naverKind, naverQueries, openHours, josa, mergeTrip, pageNumbers, pagesTurned, removeDay, routeLink, sharedName, tripLook, withoutCopies } from "./logic.js";

const row = (id, sort_order, meta = {}, rest = {}) => ({ place_id: id, name: id, sort_order, planner_meta: { dayIndex: 0, ...meta }, ...rest });
const list = (id, sort_order, meta) => row(id, sort_order, { isWishlist: true, ...meta });
const was = [[row("가", 0), row("나", 1), row("다", 2, { note: "처음" }), list("가", 1000000)], { dayCount: 2, expenses: [{ id: 1 }], selectedHotel: { placeId: "h1", name: "첫 숙소" } }];
const mine = [[row("가", 0), row("다", 1, { note: "내 메모", dayIndex: 1 }), row("내것", 2), list("가", 1000000), list("새곳", 1000001)], { dayCount: 3, expenses: [{ id: 1 }], selectedHotel: { placeId: "h2", name: "내 숙소" } }];
const theirs = {
  name: "여행", start_time: "10:00:00", updated_at: "u", stops_version: 7,
  stops: [row("가", 0, { note: "일행 메모", dayIndex: 0 }), row("나", 1, { note: "지운 곳" }), row("다", 2, { dayIndex: 0, note: "처음" }, { address: "새 주소" }), row("일행것", 3), list("가", 1000000, { rating: 4 }), list("일행곳", 1000001)],
  planner_data: { writerId: "w", dayCount: 2, expenses: [{ id: 1 }, { id: 2 }], selectedHotel: { placeId: "h3", name: "일행 숙소", address: "다른 주소" } },
};
const merged = mergeTrip(was, mine, structuredClone(theirs));
assert.deepEqual(merged.stops.map((stop) => [stop.name, stop.planner_meta.note, stop.planner_meta.dayIndex]), [["가", "일행 메모", 0], ["다", "내 메모", 1], ["내것", undefined, 0], ["일행것", undefined, 0], ["가", undefined, 0], ["새곳", undefined, 0], ["일행곳", undefined, 0]]);
assert.equal(merged.stops[1].address, "새 주소");
assert.equal(merged.stops[4].planner_meta.rating, 4);
assert.deepEqual(merged.planner_data, { writerId: "w", dayCount: 3, expenses: [{ id: 1 }, { id: 2 }], selectedHotel: { placeId: "h2", name: "내 숙소" } });
assert.deepEqual([merged.name, merged.updated_at, merged.stops_version], ["여행", "u", 7]);
assert.deepEqual(mergeTrip(was, was, structuredClone(theirs)).stops, theirs.stops);
assert.deepEqual(mergeTrip([], mine, { stops: [], planner_data: {} }).stops, mine[0]);
assert.deepEqual(mergeTrip(was, [[...was[0], row("가", 3)], {}], { stops: was[0], planner_data: {} }).stops.map((stop) => stop.name), ["가", "나", "다", "가", "가"]);

const saved = { category: "우동", googleMapsURI: "a", rating: 4, openingHours: { periods: [1] }, isReservable: true };
assert.deepEqual(withoutCopies({ ...saved, openingHours: { periods: [1] }, note: "", customEnd: null, dayIndex: 0, isReservable: false }, saved), { category: "우동", dayIndex: 0, isReservable: false });
assert.deepEqual(withoutCopies({ category: "", googleMapsURI: "a", rating: null }), { category: "", googleMapsURI: "a" });
assert.equal(groupOf({ category: "우동", group: "쇼핑" }), "쇼핑");
assert.deepEqual(["라멘", "카페", "온천", "상점가", "미분류", "", undefined, "숙소", "구로몬 시장"].map((category) => groupOf({ category })), ["맛집", "카페", "관광", "쇼핑", "기타", "기타", "기타", "기타", "쇼핑"]);
assert.equal(kindOf("미분류"), "기타");

const naver = {
  "": ["미분류", "기타"], "음식점>카페,디저트": ["카페", "카페"], "카페,디저트>베이커리": ["베이커리", "카페"], "음식점>한식": ["한식", "맛집"], "한식>돼지고기구이": ["돼지고기구이", "맛집"], "음식점>육류,고기요리": ["고기요리", "맛집"],
  "음식점>일식>일본식라면": ["라멘", "맛집"], "술집>이자카야": ["이자카야", "맛집"], "도시락,컵밥>다이어트,샐러드": ["다이어트", "맛집"], "숙박>펜션": ["숙소", "기타"], "항공>공항": ["공항", "기타"], "항공>항공사": ["항공사", "기타"],
  "여행,명소>해수욕장,해변": ["해수욕장", "관광"], "여행,명소>궁궐": ["궁궐", "관광"], "여행,명소>관람,체험": ["체험", "관광"], "불교>절,사찰": ["절", "관광"], "방탈출카페": ["방탈출카페", "관광"], "스포츠,오락>요트": ["요트", "관광"],
  "쇼핑,유통>백화점": ["백화점", "쇼핑"], "쇼핑,유통>서점": ["서점", "쇼핑"], "생활,편의>편의점": ["편의점", "쇼핑"], "교통,운수>공영주차장": ["공영주차장", "기타"], "병원,의원>피부과": ["피부과", "기타"],
};
for (const [kind, want] of Object.entries(naver)) assert.deepEqual([naverKind(kind).category, groupOf(naverKind(kind))], want);
assert.equal("group" in naverKind("음식점>카페,디저트"), false);
assert.deepEqual([["경복궁", "서울특별시"], ["제주 카페", "제주시"], ["제주시 카페", "제주도"], ["카페 부산", "부산광역시"], ["경주빵", "경주시"], ["물회", "여수"]].map((words) => naverQueries(...words)),
  [["경복궁", "서울특별시 경복궁"], ["제주 카페"], ["제주시 카페"], ["카페 부산"], ["경주빵", "경주시 경주빵"], ["물회", "여수 물회"]]);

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
assert.deepEqual(tripLook({ startDate: "2027-01-14", tripPhoto: "data:image/jpeg;base64,/9j/AA==", tripCover: "data:image/jpeg;base64,/9j/BB==", tripCoverY: 35, destination: { name: "호놀룰루", country: "US", location: { lat: 21.3, lng: -157.85 }, extra: 1 } }), { startDate: "2027-01-14", tripPhoto: "data:image/jpeg;base64,/9j/AA==", tripCover: "data:image/jpeg;base64,/9j/BB==", tripCoverY: 35, destination: { name: "호놀룰루", country: "US", location: { lat: 21.3, lng: -157.85 } } });
assert.deepEqual([{}, { startDate: "2027-13-40", tripPhoto: "https://x.test/a.jpg" }, { startDate: 5, tripPhoto: "data:image/svg+xml,x" }, { destination: "하와이" }, { destination: { name: "하와이", location: { lat: "21", lng: 3 } } }].map(tripLook), Array(5).fill({ startDate: null, tripPhoto: "", tripCover: "", tripCoverY: 50, destination: null }));
assert.deepEqual([null, "x", -5, 140, "20", 0].map((tripCoverY) => tripLook({ tripCoverY }).tripCoverY), [50, 50, 0, 100, 20, 0]);

const state = {
  days: [{ stops: [] }, { stops: [{ name: "호텔", isHotel: true }, { name: "가", placeId: "a", alternatives: [] }, { name: "나", placeId: "b" }, { name: "나", placeId: "b" }, { name: "자유", isCustom: true }] }, { stops: [] }],
  wishlist: [{ name: "가", placeId: "a" }],
};
removeDay(state, 1);
assert.equal(state.days.length, 2);
assert.deepEqual(state.wishlist, [{ name: "가", placeId: "a" }, { name: "나", placeId: "b" }]);
assert.deepEqual([{ isCustom: true }, { isCustom: true, customStart: "12:00" }, { name: "가" }].map(isFree), [true, false, false]);

const airports = [["간사이국제공항", "미분류"], ["후쿠오카 공항 국내선 터미널", ""], ["인천국제공항 제1여객터미널", "국제공항"], ["Kansai International Airport (KIX)", "미분류"], ["関西国際空港", "미분류"]];
const notAirports = [["스타벅스 간사이공항", "카페"], ["김포공항역", "미분류"], ["공항버스터미널", "미분류"], ["도톤보리", "관광"]];
const airportOf = ([name, category]) => Boolean(isAirport({ name, category }));
assert.deepEqual([airports.every(airportOf), notAirports.some(airportOf), Boolean(isAirport({ name: "도착", fixedRole: "airport_arrival" }))], [true, false, true]);

assert.deepEqual([[-100, -0.6], [-120, -1], [-150, -1.5], [-180, -2], [-200, -3], [200, 3], [-250, 0]].map(([moved, speed]) => [16, 8].map((frame) => pagesTurned(moved, speed, 390, frame))), [[2, 1], [2, 1], [4, 2], [5, 3], [7, 4], [-7, -4], [1, 1]]);
assert.deepEqual([0, 16, 5000].map((elapsed) => glideTo(100, 1300, elapsed)), [100, 220, 1300]);
assert.ok([[-10, -0.1], [-60, 0], [-120, 1]].every(([moved, speed]) => pagesTurned(moved, speed, 390, 16) === 0));

const sharedAs = (given) => sharedName(`?${new URLSearchParams(given)}`);
assert.deepEqual([
  {}, { trip: "x" }, { title: "이치란 본점", text: "https://maps.app.goo.gl/a1" }, { text: "이치란 본점\nhttps://maps.app.goo.gl/a1" }, { text: "[네이버지도]\n경복궁\n서울 종로구 사직로 161\nhttps://naver.me/a1" },
  { title: "[네이버 지도] 경복궁" }, { title: "이치란 본점 - Google 지도" }, { url: "https://maps.app.goo.gl/a1" }, { text: "가".repeat(200) },
].map(sharedAs), [null, null, "이치란 본점", "이치란 본점", "경복궁", "경복궁", "이치란 본점", "", "가".repeat(80)]);

const spots = (count, rest = {}) => Array.from({ length: count }, (_, index) => ({ name: `곳 ${index}`, placeId: `P${index}`, location: { lat: 34 + index, lng: 135 }, ...rest }));
const google = (places) => Object.fromEntries(new URL(routeLink(places, { korea: false }).url).searchParams);
assert.deepEqual(google(spots(4)), { api: "1", travelmode: "walking", origin: "34,135", destination: "37,135", waypoints: "35,135|36,135", origin_place_id: "P0", destination_place_id: "P3", waypoint_place_ids: "P1|P2" });
assert.deepEqual(google(spots(2, { placeId: null })), { api: "1", travelmode: "walking", origin: "34,135", destination: "35,135" });
assert.equal("origin_place_id" in google(spots(3, { placeId: "naver:경복궁:37,126" })), false);
assert.equal("waypoint_place_ids" in google([...spots(2), { name: "번호 없는 곳", location: { lat: 1, lng: 2 } }, ...spots(1)]), false);
assert.deepEqual([google(spots(30)).waypoints.split("|").length, routeLink(spots(30), { korea: false }).count, routeLink(spots(30), { korea: true }).count, routeLink(spots(3), { korea: true }).count], [9, 11, 7, 3]);
assert.ok(routeLink(spots(30, { placeId: "C".repeat(300) }), { korea: false }).url.length <= 2048);
const naverRoute = "slat=34&slng=135&sname=%EA%B3%B3%200&dlat=36&dlng=135&dname=%EA%B3%B3%202&v1lat=35&v1lng=135&v1name=%EA%B3%B3%201&appname=https%3A%2F%2Ftap.test%2F";
assert.equal(routeLink(spots(3), { korea: true, page: "https://tap.test/" }).url, `nmap://route/car?${naverRoute}`);
assert.equal(routeLink(spots(3), { korea: true, android: true, page: "https://tap.test/" }).url, `intent://route/car?${naverRoute}#Intent;scheme=nmap;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;package=com.nhn.android.nmap;end`);

const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const { theme_color, background_color, share_target } = JSON.parse(read("manifest.json"));
assert.deepEqual(share_target, { action: "./", method: "GET", params: { title: "title", text: "text", url: "url" } });
const themeMeta = read("index.html").match(/name="theme-color" content="([^"]+)"/)?.[1];
assert.deepEqual([theme_color, background_color, themeMeta], ["#ffffff", "#ffffff", "#ffffff"], "RULE: 폰 맨 아래 시스템 줄은 기본 흰색, 브랜드 색을 넣지 않음");

const numbers = (page, count) => pageNumbers(page - 1, count).map((index) => index === null ? "…" : index + 1).join(" ");
assert.equal(numbers(3, 7), "1 2 3 4 5 6 7");
assert.equal(numbers(1, 34), "1 2 3 4 5 … 34");
assert.equal(numbers(4, 34), "1 2 3 4 5 … 34");
assert.equal(numbers(5, 34), "1 … 4 5 6 … 34");
assert.equal(numbers(30, 34), "1 … 29 30 31 … 34");
assert.equal(numbers(31, 34), "1 … 30 31 32 33 34");
assert.equal(numbers(34, 34), "1 … 30 31 32 33 34");
for (let count = 6; count <= 60; count += 1) for (let page = 1; page <= count; page += 1) {
  const shown = numbers(page, count).split(" ");
  assert.ok(shown.length === Math.min(7, count) && shown.includes(String(page)), `RULE: ${count}쪽의 ${page}쪽에서 칸 수가 바뀌거나 지금 쪽이 빠짐`);
}

const sizes = { 48: [".m-search {", ".m-main", ".m-form input {", ".m-date {", ".m-text {", "#mobileToast {"], 36: [".m-pills button {", ".m-box-button {", ".m-add {", ".m-candidate button + button {", ".m-hotel i {"] };
const offSizes = (css) => css.split("\n").flatMap((line) => [
  ...[...line.matchAll(/font-size: (\d+)px/g)].filter(([, size]) => ![20, 16, 14, 13].includes(Number(size))).map(([text]) => `${line.split(" {")[0]} ${text}`),
  ...[...line.matchAll(/\bgap: (\d+)px/g)].filter(([, gap]) => gap % 4).map(([text]) => `${line.split(" {")[0]} ${text}`),
]).concat(Object.entries(sizes).flatMap(([height, names]) => names.filter((name) => !css.split("\n").some((line) => line.includes(name) && line.includes(`height: ${height}px`))).map((name) => `${name} 높이 ${height} 아님`)));
assert.equal(offSizes("a { gap: 6px; font-size: 12px; }").length, 13);
assert.deepEqual(offSizes(read("mobile.css")), [], "RULE: 글자는 20, 16, 14, 13, 사이는 4의 배수, 버튼과 적는 칸 높이는 48, 작은 버튼은 36 (퍼그마 V2 디자인 가이드)");
console.log("통과");
