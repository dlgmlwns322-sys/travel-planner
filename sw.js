const DAY = 86400000;
const HOUR = 3600000;
const LIMIT = "photo-limit";
const loading = new Map();
const fresh = (saved, age) => saved && Date.now() - saved.headers.get("saved-at") < age;
const stamped = (body) => new Response(body, { headers: { "saved-at": Date.now() } });
const cleaned = removeOld();

addEventListener("install", () => skipWaiting());
addEventListener("activate", (event) => event.waitUntil(clients.claim()));
addEventListener("fetch", (event) => {
  const { hostname, pathname, href } = new URL(event.request.url);
  if (hostname !== "places.googleapis.com" || !pathname.endsWith("/media")) return;
  const place = pathname.split("/")[3];
  if (!loading.has(place)) loading.set(place, photo(place, href).finally(() => loading.delete(place)));
  event.respondWith(loading.get(place).then((image) => image.clone()));
});

async function removeOld() {
  const store = await caches.open("photos");
  for (const key of await store.keys()) if (!fresh(await store.match(key), DAY)) await store.delete(key);
}

async function photo(place, url) {
  await cleaned;
  const store = await caches.open("photos");
  const saved = await store.match(place);
  if (fresh(saved, DAY)) return saved;
  if (fresh(await store.match(LIMIT), HOUR)) throw new Error("SITE 오늘 사진 한도를 다 씀");
  await store.delete(LIMIT);
  const found = await fetch(`${url}&skipHttpRedirect=true`);
  if (found.status === 429) await store.put(LIMIT, stamped(""));
  if (!found.ok) throw new Error(`SITE 사진을 못 받음 ${found.status}`);
  const image = await fetch((await found.json()).photoUri);
  if (!image.ok) throw new Error(`SITE 사진을 못 받음 ${image.status}`);
  await store.put(place, stamped(await image.blob()));
  return store.match(place);
}
