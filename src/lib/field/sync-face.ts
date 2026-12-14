import type { Op } from "./types.ts";
import { countsTowardWaiting } from "./pre-gate-queue.ts";
import { t, activeLocale } from "../../i18n/runtime.ts";

/** What the field header is allowed to say. Never "synced" until the server has acked. */
export type SyncFace = "offline" | "syncing" | "synced" | "local";

/** Online event arms the queue immediately. The old wait was a random 0–1.5s, on top of a 25s failure retry or a 120s offline probe. */
export const ONLINE_PUSH_MS = 0;

export function syncFace(input: {
  onLine: boolean;
  reachable: boolean;
  signedIn: boolean;
  pending: number;
  acked: boolean;
}): SyncFace {
  if (!input.onLine || !input.reachable) return "offline";
  if (input.pending > 0) return "syncing";
  if (!input.signedIn) return "local";
  if (!input.acked) return "syncing";
  return "synced";
}

/** Sendable ops, held ops, and rows that need a person. Pre-gate rejects are not waiting. */
export function syncQueueCounts(ops: readonly { held?: boolean }[], rejected: readonly { reason: string }[]): { queued: number; held: number; look: number } {
  let queued = 0;
  let held = 0;
  for (const op of ops) {
    if (op.held === true) held += 1;
    else queued += 1;
  }
  const rejectedLook = rejected.filter((item) => countsTowardWaiting(item.reason)).length;
  return { queued, held, look: held + rejectedLook };
}

export type SyncPill = {
  face: SyncFace | "look";
  short: string;
  status: string;
  waiting: boolean;
  openPending: boolean;
};

/** Syncing counts only ops that will send. Rejected and held rows are "Needs a look". Offline wording stays. */
export function syncPill(input: {
  onLine: boolean;
  reachable: boolean;
  signedIn: boolean;
  acked: boolean;
  queued: number;
  look: number;
}): SyncPill {
  const offline = !input.onLine || !input.reachable;
  if (offline) {
    const n = input.queued;
    const useShort = activeLocale().shortSyncPills;
    return {
      face: "offline",
      short: n > 0 ? (useShort ? t("sync.offline.short") : `Offline · ${n}`) : (useShort ? t("sync.offline.short") : t("sync.offline")),
      status: n > 0 ? t(n === 1 ? "sync.offline.pending.one" : "sync.offline.pending", { n }) : t("sync.offline"),
      waiting: false,
      openPending: false,
    };
  }
  if (input.queued > 0) {
    const n = input.queued;
    const useShort = activeLocale().shortSyncPills;
    return {
      face: "syncing",
      short: useShort ? t("sync.syncing") : `Syncing (${n})`,
      status: n === 1 ? t("sync.syncing.pending.one", { n }) : t("sync.syncing.pending", { n }),
      waiting: true,
      openPending: false,
    };
  }
  if (input.look > 0) {
    const n = input.look;
    return {
      face: "look",
      short: `Needs a look (${n})`,
      status: `Needs a look (${n})`,
      waiting: true,
      openPending: true,
    };
  }
  const face = syncFace({
    onLine: true,
    reachable: true,
    signedIn: input.signedIn,
    pending: 0,
    acked: input.acked,
  });
  if (face === "syncing") return { face, short: activeLocale().shortSyncPills ? t("sync.syncing") : t("sync.syncing"), status: t("sync.syncing"), waiting: false, openPending: false };
  if (face === "local") return { face, short: t("sync.local.short"), status: t("sync.local.status"), waiting: false, openPending: false };
  return { face: "synced", short: activeLocale().shortSyncPills ? t("sync.synced.short") : t("sync.synced"), status: t("sync.synced"), waiting: false, openPending: false };
}

/** Phone journal ops, so the pending count exists before IndexedDB hydrates. */
export function journalOps(journal: { state?: { ops?: unknown } } | null | undefined): Op[] {
  const ops = journal?.state?.ops;
  if (!Array.isArray(ops)) return [];
  return ops.filter((op): op is Op => {
    if (!op || typeof op !== "object") return false;
    return typeof (op as { id?: unknown }).id === "string";
  });
}