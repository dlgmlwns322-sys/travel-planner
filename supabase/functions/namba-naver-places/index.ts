const SITE = "https://dlgmlwns322-sys.github.io";
const SEARCH = "https://naverapihub.apigw.ntruss.com/search/v1/local";
const HEADERS = {
  "Access-Control-Allow-Origin": SITE,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const SIGNS: Record<string, string> = { "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&amp;": "&" };

type Item = Record<"title" | "category" | "address" | "roadAddress" | "mapx" | "mapy", string>;

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: HEADERS });
const plain = (text: string) => text.replace(/<\/?b>/g, "").replace(/&(?:lt|gt|quot|#39|amp);/g, (sign) => SIGNS[sign]);

function placeOf(item: Item) {
  return {
    name: plain(item.title),
    kind: plain(item.category || ""),
    address: item.roadAddress || item.address || "",
    location: { lat: Number(item.mapy) / 1e7, lng: Number(item.mapx) / 1e7 },
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: HEADERS });
  if (req.method !== "POST") return json({ error: "POST 만 받아요" }, 405);
  const body = await req.json().catch(() => null);
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query || query.length > 100) return json({ error: "검색어는 1자에서 100자까지예요" }, 400);
  try {
    const reply = await fetch(`${SEARCH}?${new URLSearchParams({ query, display: "5", format: "json" })}`, {
      headers: {
        "X-NCP-APIGW-API-KEY-ID": Deno.env.get("NAVER_CLIENT_ID") || "",
        "X-NCP-APIGW-API-KEY": Deno.env.get("NAVER_CLIENT_SECRET") || "",
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!reply.ok) {
      console.error("네이버 검색 실패", reply.status, (await reply.text()).slice(0, 300));
      return json({ error: `네이버 검색 실패 ${reply.status}` }, 502);
    }
    const { items = [] } = await reply.json();
    return json({ places: items.map(placeOf).filter(({ location }: ReturnType<typeof placeOf>) => location.lat && location.lng) });
  } catch (error) {
    console.error(error);
    return json({ error: "네이버에 연결하지 못했어요" }, 502);
  }
});
