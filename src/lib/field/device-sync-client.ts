/**
 * First copy, then edits, then the pull. The old keys stay.
 * The outbox and the pre-migration snapshot live in IndexedDB, not localStorage.
 */
import { ensureDevice } from "@/lib/sync/local";
import { saveConflict } from "@/lib/sync/queue";
import { noteDeviceWrite, onDeviceWrite } from "./device-queue.ts";
import { dropYieldLookConflicts, readMigratedYieldIds } from "./season-plan.ts";
import {
  DEVICE_KEY_LIST,
  SNAPSHOT_IDB_KEY,
  bagFromRecords,
  changedWrites,
  commitSent,
  devsyncFlagKey,
  flagValue,
  hashText,
  labFilesFromReports,
  mergeDeviceRecords,
  parseDeviceStorage,
  readFlagStores,
  recordChunks,
  recordsFromBag,
  rowsForUpload,
  snapshotId,
  snapshotKeys,
  storesToFlag,
  takeSnapshot,
  upsertLive,
  type DeviceBag,
  type DeviceRecord,
  type StampBook,
} from "./device-records.ts";
import { putLabFile, saveDeviceSnapshot, syncDeviceRecords } from "./device-sync.ts";
import { isUnreachable } from "./offline.ts";
import { kick, registerTask } from "@/lib/sync/scheduler";
import { tx } from "../../i18n/runtime";

const DB = "fv-devsync";
const STORE = "kv";
const STAMP_KEY = "stamps:v1";
const OUTBOX_KEY = "outbox:v1";
const FILE_KEY = "files:v1";

type Snapshot = { keys: Record<string, string | null> };

function readCurrent(): Record<string, string | null> {
  const current: Record<string, string | null> = {};
  if (typeof localStorage === "undefined") return current;
  for (const key of DEVICE_KEY_LIST) current[key] = localStorage.getItem(key);
  return current;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  return await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(key: string, value: unknown): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function announce() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event("fv-plan-evidence"));
  window.dispatchEvent(new Event("fv-soil"));
  window.dispatchEvent(new Event("fv-lab-tests"));
  window.dispatchEvent(new Event("fv-device-stores"));
  window.dispatchEvent(new Event("fv-wx"));
}

function applyBag(current: Record<string, string | null>, bag: DeviceBag) {
  const writes = changedWrites(current, bag);
  if (typeof localStorage === "undefined") return writes;
  for (const write of writes) localStorage.setItem(write.key, write.value);
  return writes;
}

async function rememberSnapshot(deviceId: string, keys: Record<string, string | null>): Promise<boolean> {
  const existing = await idbGet<Snapshot>(SNAPSHOT_IDB_KEY);
  const snapshot = takeSnapshot(existing, { keys });
  if (!existing) await idbPut(SNAPSHOT_IDB_KEY, snapshot);
  const id = snapshotId(deviceId, snapshot.keys);
  const saved = await saveDeviceSnapshot({ data: { id, deviceId, keys: snapshot.keys } });
  return saved.ok;
}

/** Puts a picked body back into the same key and queues it. */
export function applyDevicePick(collection: string, recordId: string, body: any): void {
  if (!collection.startsWith("device-") || typeof localStorage === "undefined") return;
  const store = collection.slice("device-".length);
  const current = readCurrent();
  const prev = parseDeviceStorage(current);
  const next = upsertLive(prev, {
    store,
    id: recordId,
    fieldId: "",
    body,
    updatedAt: new Date().toISOString(),
    deletedAt: null,
  });
  applyBag(current, next);
  noteDeviceWrite();
}

/** Signed-in editors. The scheduler runs this every 20 seconds, on online, and after a save. */
export function startDeviceSync(): () => void {
  if (typeof window === "undefined") return () => undefined;
  let dead = false;
  const stop = registerTask({
    name: "device",
    interval: 20000,
    cap: 5 * 60 * 1000,
    run: async () => {
      if (dead) return { ok: true };
      if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: true, offline: true };
      try {
        const device = await ensureDevice();
        const keys = snapshotKeys(readCurrent());
        const snapped = await rememberSnapshot(device.id, keys);
        if (!snapped) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
        const current = readCurrent();
        const bag = parseDeviceStorage(current);
        const stamps = (await idbGet<StampBook>(STAMP_KEY)) ?? {};
        const outbox = (await idbGet<DeviceRecord[]>(OUTBOX_KEY)) ?? [];
        const flagged = readFlagStores((key) => localStorage.getItem(key));
        const now = new Date().toISOString();
        const skipYieldFields = readMigratedYieldIds();
        const live = recordsFromBag(bag, { skipYieldFields });
        const send = rowsForUpload(live, stamps, outbox, flagged, now);
        if (send.length > 0) await idbPut(OUTBOX_KEY, send);
        let returned: DeviceRecord[] = [];
        const chunks = send.length === 0 ? [[]] : recordChunks(send);
        for (const chunk of chunks) {
          const result = await syncDeviceRecords({ data: { records: chunk, deviceId: device.id } });
          if (!result.ok) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
          returned = result.records;
        }
        const known = (await idbGet<Record<string, string>>(FILE_KEY)) ?? {};
        let filesOk = true;
        for (const file of labFilesFromReports(bag.reports)) {
          const mark = hashText(file.data);
          if (known[file.reportId] === mark) continue;
          const put = await putLabFile({ data: { ...file, updatedAt: now } });
          if (!put.ok) { filesOk = false; continue; }
          known[file.reportId] = mark;
        }
        await idbPut(FILE_KEY, known);
        const stamped = commitSent(stamps, send);
        await idbPut(STAMP_KEY, stamped);
        await idbPut(OUTBOX_KEY, []);
        for (const row of storesToFlag(live, returned, { filesOk, already: flagged })) {
          localStorage.setItem(devsyncFlagKey(row.store), flagValue(row.count, now));
        }
        const fresh = readCurrent();
        const freshBag = parseDeviceStorage(fresh);
        const pending = rowsForUpload(recordsFromBag(freshBag, { skipYieldFields }), stamped, [], readFlagStores((key) => localStorage.getItem(key)), now);
        if (pending.length > 0) {
          kick("device");
          return { ok: true };
        }
        const localRows = recordsFromBag(freshBag, { skipYieldFields }).map((rec) => {
          const stamp = stamped[`${rec.store}\t${rec.id}`];
          return stamp ? { ...rec, updatedAt: stamp.at, deletedAt: null } : rec;
        });
        const merged = mergeDeviceRecords(localRows, returned);
        const mergedBag = bagFromRecords(freshBag, merged.records);
        const writes = applyBag(fresh, mergedBag);
        const after = commitSent(stamped, merged.records);
        await idbPut(STAMP_KEY, after);
        for (const conflict of merged.conflicts) {
          if (conflict.store === "plan-yield") continue;
          saveConflict({
            recordId: conflict.id,
            collection: `device-${conflict.store}`,
            local: { value: conflict.local.body, updatedAt: conflict.local.updatedAt, author: "This device" },
            remote: { value: conflict.remote.body, updatedAt: conflict.remote.updatedAt, author: tx("Another device") },
          }, true);
        }
        dropYieldLookConflicts();
        if (writes.length > 0) announce();
        return { ok: true };
      } catch (err) {
        if (isUnreachable(err)) return { ok: false, errorKind: "device", status: 0, retryIn: 90_000 };
        return { ok: false, errorKind: "device", status: 0 };
      }
    },
  });
  const off = onDeviceWrite(() => kick("device"));
  return () => {
    dead = true;
    off();
    stop();
  };
}
