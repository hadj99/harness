import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { backups } from "@/db/schema";

export const dynamic = "force-dynamic";

const MAX = 4_000_000;

function key(req: Request) {
  const code = req.headers.get("x-sync-code") ?? "";
  return code.length >= 24 ? createHash("sha256").update(code).digest("hex") : null;
}

export async function GET(req: Request) {
  const id = key(req);
  if (!id) return Response.json({ error: "Invalid sync code" }, { status: 400 });
  const [row] = await db.select().from(backups).where(eq(backups.id, id));
  if (!row) return Response.json({ error: "No backup found for this code" }, { status: 404 });
  return Response.json({ data: row.data, updatedAt: row.updatedAt });
}

export async function PUT(req: Request) {
  const id = key(req);
  if (!id) return Response.json({ error: "Invalid sync code" }, { status: 400 });
  const raw = await req.text();
  if (raw.length > MAX) return Response.json({ error: "Backup is too large (4 MB max)" }, { status: 413 });
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return Response.json({ error: "Invalid data" }, { status: 400 });
  }
  if (!data || typeof data !== "object") return Response.json({ error: "Invalid data" }, { status: 400 });
  const updatedAt = new Date();
  await db.insert(backups).values({ id, data, updatedAt }).onConflictDoUpdate({ target: backups.id, set: { data, updatedAt } });
  return Response.json({ ok: true, updatedAt });
}

export async function DELETE(req: Request) {
  const id = key(req);
  if (!id) return Response.json({ error: "Invalid sync code" }, { status: 400 });
  await db.delete(backups).where(eq(backups.id, id));
  return Response.json({ ok: true });
}
