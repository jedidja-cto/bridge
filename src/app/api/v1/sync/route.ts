import { NextRequest, NextResponse } from "next/server";
import { syncBatchSchema } from "@/lib/sync/schema";

export const runtime = "nodejs";
const MAX_BYTES = 1_000_000;
async function readLimitedBody(request: NextRequest): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) { await reader.cancel(); return null; }
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { body.set(chunk, offset); offset += chunk.byteLength; }
  return new TextDecoder("utf-8", { fatal: true }).decode(body);
}

export async function POST(request: NextRequest) {
  const authorization = request.headers.get("authorization");
  const token = authorization?.match(/^Bearer (\S+)$/i)?.[1];
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!token || !supabaseUrl || !anonKey) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BYTES) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let raw: string | null;
  try { raw = await readLimitedBody(request); } catch { return NextResponse.json({ error: "Malformed request body" }, { status: 400 }); }
  if (raw === null) return NextResponse.json({ error: "Payload too large" }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  const parsed = syncBatchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid sync batch", details: parsed.error.issues }, { status: 400 });
  const headers = { apikey: anonKey, authorization: `Bearer ${token}`, "content-type": "application/json" };
  const auth = await fetch(`${supabaseUrl}/auth/v1/user`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!auth.ok) return NextResponse.json({ error: "Invalid session" }, { status: 401 });
  const result = await fetch(`${supabaseUrl}/rest/v1/rpc/bridge_sync_batch`, {
    method: "POST", headers, body: JSON.stringify({ p_mutations: parsed.data.mutations }), cache: "no-store",
  });
  const data = await result.json().catch(() => null) as { processed_ops?: string[]; conflict_items?: unknown[]; delta_entities?: Array<Record<string, unknown>> } | null;
  if (!result.ok) return NextResponse.json({ error: "Sync transaction rejected" }, { status: result.status === 401 || result.status === 403 ? result.status : 400 });
  const delta = await fetch(`${supabaseUrl}/rest/v1/rpc/bridge_sync_delta`, {
    method: "POST", headers, body: JSON.stringify({ p_since: parsed.data.delta_since ?? "1970-01-01T00:00:00Z" }), cache: "no-store",
  });
  if (!delta.ok) return NextResponse.json({ error: "Delta pull failed" }, { status: 502 });
  const pulled = await delta.json() as Array<Record<string, unknown>>;
  const entities = new Map<string, Record<string, unknown>>();
  for (const item of [...(data?.delta_entities ?? []), ...pulled]) if (typeof item.id === "string") entities.set(item.id, item);
  return NextResponse.json({
    processed_ops: data?.processed_ops ?? [], conflict_items: data?.conflict_items ?? [],
    delta_entities: [...entities.values()], server_time: new Date().toISOString(),
  });
}
