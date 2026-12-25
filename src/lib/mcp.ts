"use client";
import type { McpServer } from "./types";
import { apiBase } from "./store";
import { nativeAvailable, nativeFetch } from "./native";

interface Rpc {
  id?: number;
  result?: unknown;
  error?: { message: string };
}

function parse(body: string, id: number): Rpc | undefined {
  if (!body.trim()) return;
  if (body.trim().startsWith("{")) return JSON.parse(body) as Rpc;
  for (const line of body.split("\n")) {
    if (!line.startsWith("data:")) continue;
    const m = JSON.parse(line.slice(5)) as Rpc;
    if (m.id === id) return m;
  }
}

async function send(server: McpServer, message: object, session: string | null) {
  const headers: Record<string, string> = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  if (server.token) headers.authorization = `Bearer ${server.token}`;
  if (session) headers["mcp-session-id"] = session;
  try {
    const res = await fetch(server.url, { method: "POST", headers, body: JSON.stringify(message) });
    return { status: res.status, body: await res.text(), session: res.headers.get("mcp-session-id") };
  } catch {
    // CORS blocked natively there is no CORS: use the Android bridge. Otherwise our server proxy.
    if (nativeAvailable()) {
      const r = await nativeFetch(server.url, "POST", JSON.stringify(message));
      return { status: r.status, body: r.body, session: r.session ?? null };
    }
    const res = await fetch(`${apiBase()}/api/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: server.url, token: server.token, session, message }),
    });
    const j = await res.json();
    if (j.error) throw new Error(j.error);
    return j as { status: number; body: string; session: string | null };
  }
}

async function connect(server: McpServer) {
  let session: string | null = null;
  let n = 0;
  const call = async (method: string, params: object) => {
    const id = ++n;
    const res = await send(server, { jsonrpc: "2.0", id, method, params }, session);
    if (res.status >= 400) throw new Error(`MCP server returned ${res.status}`);
    session = res.session ?? session;
    const msg = parse(res.body, id);
    if (!msg) throw new Error("Empty MCP response");
    if (msg.error) throw new Error(msg.error.message);
    return msg.result as Record<string, unknown>;
  };
  await call("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "pocket-harness", version: "1.0" } });
  await send(server, { jsonrpc: "2.0", method: "notifications/initialized" }, session);
  return call;
}

export async function listTools(server: McpServer) {
  const call = await connect(server);
  return ((await call("tools/list", {})).tools ?? []) as McpServer["tools"];
}

export async function callTool(server: McpServer, name: string, args: unknown) {
  const call = await connect(server);
  const r = await call("tools/call", { name, arguments: args ?? {} });
  const content = (r.content ?? []) as { type: string; text?: string }[];
  return content.map((c) => c.text ?? `[${c.type}]`).join("\n") || JSON.stringify(r);
}
