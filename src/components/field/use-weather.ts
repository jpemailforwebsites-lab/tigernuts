import { useCallback, useEffect, useRef, useState } from "react";
import type { BookSettings, FieldDoc } from "@/lib/field/types";
import { pointKey, shiftDate, type WxSnapshot } from "@/lib/field/weather";
import { backfillWeatherYear, refreshWeather } from "@/lib/field/weather-server";
import { loadWxCache, saveWxCache } from "@/lib/sync/local";
import { fieldZone, todayInZone } from "@/lib/field/units";
import { isSignedIn } from "@/lib/auth/safe-server";

export function useWeather(doc: FieldDoc | null, settings: BookSettings) {
  const [snapshot, setSnapshot] = useState<WxSnapshot | null>(null);
  const [note, setNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [forceTick, setForceTick] = useState(0);
  const asked = useRef("");
  const fieldId = doc?.id ?? "";
  const lat = doc?.lat ?? null;
  const lon = doc?.lon ?? null;
  const zip = doc?.weatherZip ?? null;
  const point = doc?.weatherPoint ?? null;
  const zone = fieldZone(doc, settings);
  const key = doc ? pointKey(doc.weatherPoint, doc.lat, doc.lon) : "";

  useEffect(() => {
    if (!fieldId || !point) return;
    const currentId = fieldId;
    const currentKey = key;
    let dead = false;
    setLoading(true);
    void (async () => {
      const cached = await loadWxCache(currentId);
      if (!dead && cached && cached.fieldId === currentId && cached.pointKey === currentKey) setSnapshot(cached);
      if (!isSignedIn() || doc?.property === "Sample data") {
        if (!dead) setLoading(false);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!dead) setLoading(false);
        return;
      }
      try {
        const result = await refreshWeather({
          data: {
            fieldId: currentId,
            lat,
            lon,
            zip,
            timezone: zone,
            point,
            force: forceTick > 0,
          },
        });
        if (dead) return;
        if (result.snapshot && result.snapshot.pointKey === currentKey) {
          setSnapshot(result.snapshot);
          await saveWxCache(result.snapshot);
        }
        setNote(result.ok ? result.warning ?? "" : result.reason);
      } catch {
        if (!dead) setNote("Weather did not answer. Showing the copy on this phone.");
      } finally {
        if (!dead) setLoading(false);
      }
    })();
    return () => {
      dead = true;
    };
  }, [fieldId, key, lat, lon, zip, zone, forceTick, doc?.property]);

  useEffect(() => {
    if (!snapshot || snapshot.fieldId !== fieldId || !zone) return;
    if (!isSignedIn() || doc?.property === "Sample data") return;
    const today = todayInZone(zone);
    const yesterday = shiftDate(today, -1);
    const mark = `${snapshot.fieldId}:${yesterday}`;
    if (asked.current === mark) return;
    const row = snapshot.days.find((day) => day.date.slice(0, 10) === yesterday);
    asked.current = mark;
    if (row && row.tmaxF != null && row.tminF != null) return;
    setForceTick((tick) => tick + 1);
  }, [snapshot, fieldId, zone, doc?.property]);

  useEffect(() => {
    if (!zone) return;
    let day = todayInZone(zone);
    const id = window.setInterval(() => {
      const next = todayInZone(zone);
      if (next === day) return;
      day = next;
      asked.current = "";
      if (!isSignedIn() || doc?.property === "Sample data") return;
      setForceTick((tick) => tick + 1);
    }, 60_000);
    return () => window.clearInterval(id);
  }, [zone, doc?.property]);

  const current = snapshot && snapshot.fieldId === fieldId && snapshot.pointKey === key ? snapshot : null;
  const ensureYear = useCallback((year: number) => {
    if (!fieldId || !point || !isSignedIn() || doc?.property === "Sample data") return Promise.resolve(null);
    if (typeof navigator !== "undefined" && navigator.onLine === false) return Promise.resolve(null);
    return backfillWeatherYear({
      data: { fieldId, lat, lon, zip, timezone: zone, point, year },
    }).then(async (result) => {
      if (result.snapshot && result.snapshot.fieldId === fieldId) {
        setSnapshot(result.snapshot);
        await saveWxCache(result.snapshot);
      }
      return result;
    }).catch(() => null);
  }, [fieldId, key, lat, lon, point, zip, zone, doc?.property]);
  return {
    snapshot: current,
    note,
    loading,
    refresh: () => setForceTick((tick) => tick + 1),
    ensureYear,
  };
}