import assert from "node:assert/strict";

let handle;
let asked = [];
let reply = () => Response.json({ items: [] });
globalThis.Deno = { serve: (handler) => { handle = handler; }, env: { get: (name) => ({ NAVER_CLIENT_ID: "test-id", NAVER_CLIENT_SECRET: "test-secret" })[name] } };
globalThis.fetch = async (url, options) => { asked.push([new URL(url), options]); return reply(); };
console.error = () => {};
await import("./supabase/functions/namba-naver-places/index.ts");

const SITE = "https://dlgmlwns322-sys.github.io";
const call = (body, method = "POST") => handle(new Request("https://x.test/", { method, headers: { origin: SITE }, body: method === "POST" ? JSON.stringify(body) : undefined }));

const hello = await call(null, "OPTIONS");
assert.deepEqual([hello.status, hello.headers.get("access-control-allow-origin")], [200, SITE]);

for (const query of ["", "  ", 5, null, "가".repeat(101)]) assert.equal((await call({ query })).status, 400);
assert.equal((await call(null)).status, 400);
assert.equal((await call(null, "GET")).status, 405);
assert.equal(asked.length, 0);

const row = { title: "<b>스타벅스</b> R&amp;B점", link: "https://a.test", category: "카페,디저트>카페", description: "", telephone: "", address: "제주특별자치도 제주시 연동 1", roadAddress: "제주특별자치도 제주시 노연로 1", mapx: "1264930000", mapy: "334890000" };
reply = () => Response.json({ items: [row, { ...row, title: "길 없는 곳", roadAddress: "" }, { ...row, title: "자리 없는 곳", mapx: "" }] });
const found = await call({ query: " 제주시 스타벅스 " });
assert.equal(found.status, 200);
assert.equal(found.headers.get("access-control-allow-origin"), SITE);
assert.deepEqual(await found.json(), { places: [
  { name: "스타벅스 R&B점", kind: "카페,디저트>카페", address: "제주특별자치도 제주시 노연로 1", location: { lat: 33.489, lng: 126.493 } },
  { name: "길 없는 곳", kind: "카페,디저트>카페", address: "제주특별자치도 제주시 연동 1", location: { lat: 33.489, lng: 126.493 } },
] });
const [url, options] = asked[0];
assert.equal(url.origin + url.pathname, "https://naverapihub.apigw.ntruss.com/search/v1/local");
assert.deepEqual([url.searchParams.get("query"), url.searchParams.get("display")], ["제주시 스타벅스", "5"]);
assert.deepEqual(options.headers, { "X-NCP-APIGW-API-KEY-ID": "test-id", "X-NCP-APIGW-API-KEY": "test-secret" });

for (const status of [401, 429, 500]) {
  asked = [];
  reply = () => new Response("비밀 내용", { status });
  const failed = await call({ query: "카페" });
  assert.deepEqual([failed.status, asked.length], [502, 1]);
  assert.deepEqual(await failed.json(), { error: `네이버 검색 실패 ${status}` });
}
reply = () => { throw new Error("끊김"); };
assert.equal((await call({ query: "카페" })).status, 502);
console.log("통과");
