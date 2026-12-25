import { safeFetch } from "@/lib/guard";
import { parsePage } from "@/lib/html";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url).searchParams.get("url");
  if (!url) return Response.json({ error: "Missing url" }, { status: 400 });
  try {
    const res = await safeFetch(url);
    const type = String(res.headers["content-type"] ?? "");
    if (type && !/text|html|json|xml|javascript/i.test(type)) {
      return Response.json({ error: `Cannot read this content type (${type})` }, { status: 415 });
    }
    if (/html/i.test(type) || /^\s*<(!doctype|html)/i.test(res.body)) {
      return Response.json({ url: res.url, status: res.status, ...parsePage(res.body, res.url) });
    }
    const text = res.body.slice(0, 60000);
    const esc = text.replace(/&/g, "&amp;").replace(/</g, "&lt;");
    return Response.json({ url: res.url, status: res.status, title: res.url, text, links: [], html: `<pre style="white-space:pre-wrap">${esc}</pre>` });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Fetch failed" }, { status: 502 });
  }
}
