import { safeFetch } from "@/lib/guard";
import { decode } from "@/lib/html";

export const dynamic = "force-dynamic";

const tag = (s: string, t: string) =>
  decode(new RegExp(`<${t}>([\\s\\S]*?)</${t}>`).exec(s)?.[1] ?? "").replace(/<[^>]+>/g, "").trim();

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q")?.slice(0, 300);
  if (!q) return Response.json({ error: "Missing q" }, { status: 400 });
  try {
    const res = await safeFetch(`https://www.bing.com/search?format=rss&q=${encodeURIComponent(q)}`);
    let results = [...res.body.matchAll(/<item>([\s\S]*?)<\/item>/g)]
      .map((m) => ({ title: tag(m[1], "title"), url: tag(m[1], "link"), snippet: tag(m[1], "description") }))
      .filter((r) => r.url)
      .slice(0, 8);
    if (!results.length) {
      const w = await safeFetch(
        `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srsearch=${encodeURIComponent(q)}`,
      );
      const j = JSON.parse(w.body) as { query?: { search?: { title: string; snippet: string }[] } };
      results = (j.query?.search ?? []).slice(0, 8).map((s) => ({
        title: s.title,
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(s.title.replace(/ /g, "_"))}`,
        snippet: decode(s.snippet.replace(/<[^>]+>/g, "")),
      }));
    }
    return Response.json({ results });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Search failed" }, { status: 502 });
  }
}
