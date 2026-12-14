import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { appendSends, readSendLog, tombstoneSends, type SendKind, type SendRecord } from "./send-log.ts";
import { tx } from "../../i18n/runtime.ts";


type Row = {
  id: string;
  field_id: string;
  kind: string;
  body: unknown;
  updated_at: string;
  deleted_at: string | null;
};

function asSend(value: unknown): SendRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Partial<SendRecord>;
  if (typeof row.id !== "string" || !row.id) return null;
  if (row.kind !== "soil" && row.kind !== "foliar") return null;
  if (typeof row.fieldId !== "string" || !row.fieldId) return null;
  const entry = row.entry;
  if (!entry || typeof entry !== "object" || typeof (entry as { id?: string }).id !== "string") return null;
  return {
    id: row.id.slice(0, 80),
    fieldId: row.fieldId.slice(0, 80),
    kind: row.kind,
    updatedAt: typeof row.updatedAt === "string" && row.updatedAt ? row.updatedAt : "1970-01-01T00:00:00.000Z",
    deletedAt: typeof row.deletedAt === "string" ? row.deletedAt : null,
    recovered: row.recovered === true,
    stockId: typeof row.stockId === "string" && row.stockId ? row.stockId.slice(0, 80) : row.id.slice(0, 80),
    entry: entry as SendRecord["entry"],
  };
}

/** Signed-in sends. Upsert only when the incoming stamp is newer. A repeat upload is a no-op. */
export const syncSends = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: { records?: unknown }) => input)
  .handler(async ({ context, data }): Promise<{ ok: true; records: SendRecord[] } | { ok: false; reason: string; records: SendRecord[] }> => {
    const sql = await getSql();
    const member = await sql<{ role: string }>`select role from members where user_id = ${context.userId} limit 1`;
    if (member[0]?.role === "viewer") return { ok: false, reason: tx("View only"), records: [] };
    const incoming = (Array.isArray(data.records) ? data.records : []).map(asSend).filter((row): row is SendRecord => row != null);
    for (const rec of incoming) {
      const kind: SendKind = rec.kind;
      await sql`insert into send_records (id, field_id, kind, body, updated_at, deleted_at)
        values (${rec.id}, ${rec.fieldId}, ${kind}, ${JSON.stringify(rec)}::jsonb, ${rec.updatedAt}, ${rec.deletedAt})
        on conflict (id) do update set
          field_id = excluded.field_id,
          kind = excluded.kind,
          body = excluded.body,
          updated_at = excluded.updated_at,
          deleted_at = excluded.deleted_at
        where send_records.updated_at < excluded.updated_at`;
    }
    const rows = await sql<Row>`
      select id, field_id, kind, body, updated_at::text as updated_at, deleted_at::text as deleted_at
      from send_records
      order by updated_at asc`;
    const records = rows.map((row) => asSend(row.body)).filter((row): row is SendRecord => row != null);
    return { ok: true, records };
  });

export function absorbRemoteSends(remote: readonly SendRecord[]): number {
  const local = new Map(readSendLog().map((row) => [row.id, row]));
  const fresh = remote.filter((row) => row.id && !local.has(row.id));
  if (fresh.length) appendSends(fresh);
  const kill: string[] = [];
  for (const row of remote) {
    const have = local.get(row.id);
    if (!have || have.deletedAt || !row.deletedAt) continue;
    if (row.updatedAt >= have.updatedAt) kill.push(row.id);
  }
  if (kill.length) tombstoneSends(kill);
  return fresh.length + kill.length;
}
