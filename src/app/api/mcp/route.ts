import { safeFetch } from "@/lib/guard";

export const dynamic = "force-dynamic";

// Forwards MCP (streamable HTTP) calls for public servers that do not send CORS headers.
export async function POST(req: Request) {
  try {
    const { url, token, session, message } = (await req.json()) as {
      url: string;
      token?: string;
      session?: string;
      message: unknown;
    };
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    if (token) headers.authorization = `Bearer ${token}`;
    if (session) headers["mcp-session-id"] = session;
    const res = await safeFetch(url, { method: "POST", headers, body: JSON.stringify(message) });
    return Response.json({ status: res.status, body: res.body, session: res.headers["mcp-session-id"] ?? null });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "MCP proxy failed" }, { status: 502 });
  }
}
