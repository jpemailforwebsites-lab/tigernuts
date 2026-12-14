import { openFieldCache } from "../offline/fieldCache.ts";
import { DEVICE_KEY_LIST } from "../field/device-records.ts";
import { SEND_LOG_KEY } from "../field/send-log.ts";
import { WX_MODULE_KEY } from "../field/wx-module.ts";
import { LEDGER_STORAGE_KEY } from "../stock/ledger.ts";
import { LOTS_STORAGE_KEY } from "../stock/merge.ts";
import { PHONE_JOURNAL_KEY } from "../sync/phone-keep.ts";
import { BACKUP_KIND, BACKUP_VERSION } from "./restore-local.ts";

function parseStored(value: string | null): unknown {
  if (value == null) return null;
  try { return JSON.parse(value) as unknown; } catch { return null; }
}

function isRow(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** Same file name as before. Version sits beside the raw phone copy. */
export function buildLocalBackup(storage: Record<string, string | null>, idb: Record<string, unknown[]> = {}): Record<string, unknown> {
  const data: Record<string, unknown> = { kind: BACKUP_KIND, version: BACKUP_VERSION };
  for (const [key, value] of Object.entries(storage)) {
    if (value != null) data[key] = value;
  }
  for (const [name, rows] of Object.entries(idb)) data[`idb:${name}`] = rows;
  const journal = parseStored(storage[PHONE_JOURNAL_KEY] ?? null);
  if (isRow(journal) && isRow(journal.state)) {
    data.book = journal.state;
    if (Array.isArray(journal.state.fields)) data.fields = journal.state.fields;
    if (isRow(journal.state.settings)) data.settings = journal.state.settings;
    if (Array.isArray(journal.state.bottles)) data.bottles = journal.state.bottles;
    if (Array.isArray(journal.state.bases)) data.bases = journal.state.bases;
    if (Array.isArray(journal.state.ops)) data.ops = journal.state.ops;
  }
  const sends = parseStored(storage[SEND_LOG_KEY] ?? null);
  if (Array.isArray(sends)) data.sends = sends;
  const stock = parseStored(storage[LEDGER_STORAGE_KEY] ?? null);
  if (Array.isArray(stock)) data.stock = stock;
  const lots = parseStored(storage[LOTS_STORAGE_KEY] ?? null);
  if (Array.isArray(lots)) data.lots = lots;
  const wx = parseStored(storage[WX_MODULE_KEY] ?? null);
  if (isRow(wx)) data.wx = wx;
  const device: Record<string, unknown> = {};
  for (const key of DEVICE_KEY_LIST) {
    if (storage[key] == null) continue;
    device[key] = parseStored(storage[key] ?? null) ?? storage[key];
  }
  data.device = device;
  return data;
}

export async function exportLocalBackup(): Promise<void> {
  const storage: Record<string, string | null> = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    if (key) storage[key] = localStorage.getItem(key);
  }
  const idb: Record<string, unknown[]> = {};
  try {
    const db = await openFieldCache();
    const stores = ["fields", "blocks", "stock", "applications", "soilSamples"];
    for (const name of stores) {
      if (!db.objectStoreNames.contains(name)) continue;
      idb[name] = await getAll(db, name);
    }
  } catch {
    /* idb unavailable — localStorage only */
  }
  const blob = new Blob([JSON.stringify(buildLocalBackup(storage, idb), null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `fieldview-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

function getAll(db: IDBDatabase, store: string): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction(store, "readonly").objectStore(store).getAll();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
