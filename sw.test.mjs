import assert from "node:assert/strict";

const on = {};
const boxes = new Map();
const where = (key) => new URL(key.url || key, "https://x.test/app/").href;
const store = {
  match: async (key) => boxes.get(where(key))?.clone(),
  put: async (key, value) => void boxes.set(where(key), value),
  delete: async (key) => boxes.delete(where(key)),
  keys: async () => [...boxes.keys()].map((url) => ({ url })),
};
let now = 1_800_000_000_000;
let paid = 0;
let status = 200;
Date.now = () => now;
Object.assign(globalThis, {
  addEventListener: (name, run) => { on[name] = run; },
  caches: { open: async () => store },
  fetch: async (url) => {
    if (new URL(url).hostname !== "places.googleapis.com") return new Response(new Blob(["그림"], { type: "image/jpeg" }));
    assert.equal(new URL(url).searchParams.get("skipHttpRedirect"), "true");
    paid += 1;
    return status === 200 ? Response.json({ photoUri: "https://lh3.test/1" }) : Response.json({}, { status });
  },
});
boxes.set(where("old"), new Response("", { headers: { "saved-at": now - 90_000_000 } }));
await import("./sw.js");

const ask = (url) => {
  let answer = null;
  on.fetch({ request: { url }, respondWith: (value) => { answer = value; } });
  return answer;
};
const photo = (place, name = "a") => ask(`https://places.googleapis.com/v1/places/${place}/photos/${name}/media?maxWidthPx=320&key=k`);

assert.equal(ask("https://x.test/app/app.js"), null);
assert.equal(ask("https://places.googleapis.com/v1/places:searchText"), null);

const both = await Promise.all([photo("A"), photo("A")]);
assert.deepEqual(await Promise.all(both.map((image) => image.text())), ["그림", "그림"]);
assert.equal(both[0].headers.get("content-type"), "image/jpeg");
assert.equal(paid, 1);
assert.equal(boxes.has(where("old")), false);

now += 86_000_000;
assert.equal(await (await photo("A", "새이름")).text(), "그림");
assert.equal(paid, 1);
now += 1_000_000;
await photo("A");
assert.equal(paid, 2);

status = 400;
await assert.rejects(photo("B"));
assert.equal(boxes.has(where("photo-limit")), false);
assert.equal(paid, 3);

status = 429;
await assert.rejects(photo("B"));
assert.equal(boxes.has(where("photo-limit")), true);
await assert.rejects(photo("C"));
assert.equal(paid, 4);
assert.equal(await (await photo("A")).text(), "그림");

status = 200;
now += 3_700_000;
await photo("C");
assert.equal(boxes.has(where("photo-limit")), false);
assert.equal(paid, 5);
console.log("ok 사진은 하루 한 번만");
