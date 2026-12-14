import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { nearestAzmet, azmetById, azmetByCode, milesBetween, nearbyLine, stationFace } from "./azmet.ts";
import { getSql } from "@/lib/db";
import { lookupZip, guessTimezone } from "./geo.ts";
import type { WeatherPoint } from "./types.ts";
import { todayInZone } from "./units.ts";
import {
  daysToStore,
  archiveDaysToStore,
  mergeDays,
  parseAzmet,
  parseOpenMeteo,
  pointKey,
  shiftDate,
  type GridDay,
  type StationHit,
  type WxSnapshot,
} from "./weather.ts";
import { activeLocale, tx } from "../../i18n/runtime.ts";


const UA = "FieldView vineyard field book";
const FRESH_MS = 30 * 60 * 1000;

type RefreshInput = {
  fieldId: string;
  lat: number | null;
  lon: number | null;
  zip: string | null;
  timezone: string;
  point: WeatherPoint;
  force?: boolean;
};

export type WeatherResult = { ok: true; snapshot: WxSnapshot; warning: string | null } | { ok: false; reason: string; snapshot: WxSnapshot | null };

function num(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

export async function fetchJson(url: string, ms: number, headers?: Record<string, string>): Promise<unknown> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const response = await fetch(url, { signal: ctrl.signal, headers });
    if (!response.ok) throw new Error(String(response.status));
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export function openMeteoUrl(kind: "forecast" | "archive", lat: number, lon: number, timezone: string, extra: Record<string, string>): string {
  const url = new URL(kind === "forecast" ? "https://api.open-meteo.com/v1/forecast" : "https://archive-api.open-meteo.com/v1/archive");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("temperature_unit", "fahrenheit");
  url.searchParams.set("precipitation_unit", "inch");
  url.searchParams.set("wind_speed_unit", "mph");
  url.searchParams.set("timezone", timezone);
  for (const [key, value] of Object.entries(extra)) url.searchParams.set(key, value);
  return url.toString();
}

async function readSnapshot(fieldId: string): Promise<WxSnapshot | null> {
  const sql = await getSql();
  const meta = await sql<{
    point_key: string;
    label: string;
    current_f: number | null;
    stations: unknown;
    fetched_at: string;
  }>`select point_key, label, current_f, stations, fetched_at::text as fetched_at from weather_meta where field_id = ${fieldId}`;
  const row = meta[0];
  if (!row) return null;
  const days = await sql<{
    date: string;
    tmax_f: number | null;
    tmin_f: number | null;
    precip_in: number | null;
    et0_mm: number | null;
    humidity_pct: number | null;
    rain_chance_pct: number | null;
    wind_mph: number | null;
    source: string;
  }>`select date::text as date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source
      from weather_days where field_id = ${fieldId} order by date asc`;
  let stations: StationHit[] = [];
  const rawStations = typeof row.stations === "string" ? JSON.parse(row.stations) : row.stations;
  if (Array.isArray(rawStations)) stations = rawStations as StationHit[];
  return {
    fieldId,
    pointKey: row.point_key,
    fetchedAt: row.fetched_at,
    currentF: num(row.current_f),
    label: row.label,
    stations,
    days: days.map((day) => ({
      date: day.date,
      tmaxF: num(day.tmax_f),
      tminF: num(day.tmin_f),
      precipIn: num(day.precip_in),
      et0Mm: num(day.et0_mm),
      humidityPct: num(day.humidity_pct),
      rainChancePct: num(day.rain_chance_pct),
      windMph: num(day.wind_mph),
      source: day.source === "azmet" ? "azmet" : "open-meteo",
    })),
  };
}

async function writeDays(fieldId: string, days: GridDay[], today: string, mode: "refresh" | "archive" = "refresh"): Promise<void> {
  const sql = await getSql();
  const existing = await sql<{
    date: string;
    tmax_f: number | null;
    tmin_f: number | null;
    precip_in: number | null;
    et0_mm: number | null;
    humidity_pct: number | null;
    rain_chance_pct: number | null;
    wind_mph: number | null;
    source: string;
  }>`select date::text as date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source
      from weather_days where field_id = ${fieldId}`;
  const stored: GridDay[] = existing.map((row) => ({
    date: String(row.date).slice(0, 10),
    tmaxF: num(row.tmax_f),
    tminF: num(row.tmin_f),
    precipIn: num(row.precip_in),
    et0Mm: num(row.et0_mm),
    humidityPct: num(row.humidity_pct),
    rainChancePct: num(row.rain_chance_pct),
    windMph: num(row.wind_mph),
    source: row.source === "azmet" ? "azmet" : "open-meteo",
  }));
  const write = mode === "archive" ? archiveDaysToStore(stored, days, today) : daysToStore(stored, days, today);
  if (write.length === 0) return;
  const size = 40;
  for (let i = 0; i < write.length; i += size) {
    const slice = write.slice(i, i + size);
    const params: unknown[] = [];
    const tuples = slice.map((day) => {
      const base = params.length;
      params.push(
        fieldId,
        day.date,
        day.tmaxF,
        day.tminF,
        day.precipIn,
        day.et0Mm,
        day.humidityPct,
        day.rainChancePct,
        day.windMph,
        day.source,
      );
      const p = (n: number) => `$${base + n}`;
      return `(${p(1)}, ${p(2)}::date, ${p(3)}, ${p(4)}, ${p(5)}, ${p(6)}, ${p(7)}, ${p(8)}, ${p(9)}, ${p(10)})`;
    });
    await sql.query(
      `insert into weather_days (field_id, date, tmax_f, tmin_f, precip_in, et0_mm, humidity_pct, rain_chance_pct, wind_mph, source)
       values ${tuples.join(",")}
       on conflict (field_id, date) do update set
         tmax_f = excluded.tmax_f,
         tmin_f = excluded.tmin_f,
         precip_in = excluded.precip_in,
         et0_mm = excluded.et0_mm,
         humidity_pct = excluded.humidity_pct,
         rain_chance_pct = excluded.rain_chance_pct,
         wind_mph = excluded.wind_mph,
         source = excluded.source`,
      params,
    );
  }
}

async function nearestAsos(lat: number, lon: number, limit = 3): Promise<StationHit[]> {
  const headers = { Accept: "application/geo+json", "User-Agent": UA };
  const points = (await fetchJson(
    `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    8000,
    headers,
  )) as { properties?: { observationStations?: string } };
  const listUrl = points.properties?.observationStations;
  if (!listUrl || !listUrl.startsWith("https://api.weather.gov/")) return [];
  const geo = (await fetchJson(listUrl, 8000, headers)) as {
    features?: { geometry?: { coordinates?: number[] }; properties?: { stationIdentifier?: string; name?: string } }[];
  };
  const hits: StationHit[] = [];
  for (const feature of geo.features ?? []) {
    const coords = feature.geometry?.coordinates;
    const id = feature.properties?.stationIdentifier;
    if (!id || !/^[A-Z0-9]{3,6}$/.test(id) || !coords || coords.length < 2) continue;
    const lonS = coords[0];
    const latS = coords[1];
    if (!Number.isFinite(latS) || !Number.isFinite(lonS)) continue;
    hits.push({
      kind: "asos",
      id,
      name: (feature.properties?.name || id).slice(0, 80),
      lat: latS,
      lon: lonS,
      miles: milesBetween(lat, lon, latS, lonS),
    });
    if (hits.length >= limit) break;
  }
  return hits;
}

async function fetchAzmet(id: string, start: string, end: string): Promise<GridDay[]> {
  const station = azmetById(id);
  if (!station || start > end) return [];
  const days: GridDay[] = [];
  let cursor = start;
  while (cursor <= end) {
    const stop = shiftDate(cursor, 119);
    const endDay = stop < end ? stop : end;
    let span = 1;
    let probe = cursor;
    while (probe < endDay && span < 130) {
      probe = shiftDate(probe, 1);
      span += 1;
    }
    const raw = await fetchJson(`https://api.azmet.arizona.edu/v1/observations/daily/${station.id}/${cursor}T00:00/P${span}D`, 15000, {
      Accept: "application/json",
      "User-Agent": UA,
    });
    days.push(...parseAzmet(raw));
    cursor = shiftDate(endDay, 1);
  }
  return days;
}

function cleanPoint(raw: WeatherPoint | undefined): WeatherPoint {
  if (!raw || raw.kind === "grid") return { kind: "grid" };
  if (raw.kind === "azmet" && azmetById(raw.id)) return { kind: "azmet", id: raw.id };
  if (
    raw.kind === "asos" &&
    typeof raw.id === "string" &&
    /^[A-Z0-9]{3,6}$/.test(raw.id) &&
    Number.isFinite(raw.lat) &&
    Number.isFinite(raw.lon)
  ) {
    return { kind: "asos", id: raw.id, name: String(raw.name || raw.id).slice(0, 80), lat: raw.lat, lon: raw.lon };
  }
  return { kind: "grid" };
}

export const refreshWeather = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: RefreshInput) => input)
  .handler(async ({ data }): Promise<WeatherResult> => {
    const fieldId = typeof data?.fieldId === "string" ? data.fieldId.slice(0, 80) : "";
    if (!fieldId) return { ok: false, reason: tx("That field is missing."), snapshot: null };
    const timezone = typeof data.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
    const point = cleanPoint(data.point);
    let lat = typeof data.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
    let lon = typeof data.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && (activeLocale().usServices ? /^\d{5}$/.test(data.zip) : true)) {
      const looked = await lookupZip(data.zip);
      if (looked) {
        lat = looked.lat;
        lon = looked.lon;
      }
    }
    const stored = await readSnapshot(fieldId).catch(() => null);
    const key = pointKey(point, lat, lon);
    if (stored && !data.force && stored.pointKey === key && Date.now() - Date.parse(stored.fetchedAt) < FRESH_MS && stored.days.length > 0) {
      return { ok: true, snapshot: stored, warning: null };
    }
    if (lat == null || lon == null) {
      return { ok: false, reason: tx("Set a field location or ZIP before weather can load."), snapshot: stored };
    }
    let fetchLat = lat;
    let fetchLon = lon;
    let label = "Open-Meteo grid at the field";
    let azmetId: string | null = null;
    if (point.kind === "azmet") {
      const station = azmetById(point.id);
      if (station) {
        fetchLat = station.lat;
        fetchLon = station.lon;
        azmetId = station.id;
        label = `AZMET ${station.name}`;
      }
    } else if (point.kind === "asos") {
      fetchLat = point.lat;
      fetchLon = point.lon;
      label = `Open-Meteo at ${point.name}`;
    }
    const today = todayInZone(timezone);
    const daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,relative_humidity_2m_mean,wind_speed_10m_max";
    let warning: string | null = null;
    try {
      const forecastRaw = await fetchJson(
        openMeteoUrl("forecast", fetchLat, fetchLon, timezone, {
          daily: `${daily},precipitation_probability_max`,
          current: "temperature_2m",
          past_days: "16",
          forecast_days: "7",
        }),
        12000,
      );
      const forecast = parseOpenMeteo(forecastRaw);
      const archiveStart = `${Number(today.slice(0, 4)) - 1}-01-01`;
      const archiveEnd = shiftDate(today, -1);
      let archive: GridDay[] = [];
      if (archiveStart <= archiveEnd) {
        try {
          const archiveRaw = await fetchJson(
            openMeteoUrl("archive", fetchLat, fetchLon, timezone, {
              daily,
              start_date: archiveStart,
              end_date: archiveEnd,
            }),
            20000,
          );
          archive = parseOpenMeteo(archiveRaw).days;
        } catch {
          warning = "Last year did not load. Degree days may be short.";
        }
      }
      let azmet: GridDay[] = [];
      if (azmetId) {
        try {
          azmet = await fetchAzmet(azmetId, archiveStart, today);
          label = `AZMET ${azmetById(azmetId)?.name ?? azmetId}. Forecast is still Open-Meteo.`;
        } catch {
          warning = warning ? `${warning} The AZMET station did not answer.` : "The AZMET station did not answer. Showing the Open-Meteo grid.";
        }
      }
      const observed = mergeDays([
        forecast.days.filter((day) => day.date < today),
        archive,
        azmet.filter((day) => day.date < today),
      ]);
      const running = mergeDays([
        forecast.days.filter((day) => day.date >= today),
        azmet.filter((day) => day.date >= today),
      ]);
      const days = mergeDays([observed, running]);
      if (days.length === 0) throw new Error("empty");
      let stations: StationHit[] = [];
      try {
        const asos = await nearestAsos(lat, lon);
        const az = activeLocale().usServices ? nearestAzmet(lat, lon, 3).map((item) => ({
          kind: "azmet" as const,
          id: item.station.id,
          name: item.station.name,
          lat: item.station.lat,
          lon: item.station.lon,
          miles: item.miles,
        })) : [];
        stations = [...az, ...asos];
      } catch {
        stations = activeLocale().usServices ? nearestAzmet(lat, lon, 3).map((item) => ({
          kind: "azmet" as const,
          id: item.station.id,
          name: item.station.name,
          lat: item.station.lat,
          lon: item.station.lon,
          miles: item.miles,
        })) : [];
        warning = warning ? `${warning} ASOS stations did not answer.` : "ASOS stations did not answer.";
      }
      const snapshot: WxSnapshot = {
        fieldId,
        pointKey: key,
        fetchedAt: new Date().toISOString(),
        currentF: forecast.currentF,
        days,
        stations,
        label,
      };
      await writeDays(fieldId, days, today);
      const sql = await getSql();
      await sql`insert into weather_meta (field_id, point_key, label, current_f, stations, fetched_at)
        values (${fieldId}, ${key}, ${label}, ${snapshot.currentF}, ${JSON.stringify(stations)}::jsonb, now())
        on conflict (field_id) do update set
          point_key = excluded.point_key,
          label = excluded.label,
          current_f = excluded.current_f,
          stations = excluded.stations,
          fetched_at = now()`;
      const fresh = await readSnapshot(fieldId);
      return { ok: true, snapshot: fresh ?? snapshot, warning };
    } catch {
      return {
        ok: false,
        reason: stored ? "Weather did not answer. Showing the last saved days." : "Weather did not answer.",
        snapshot: stored,
      };
    }
  });

export type BackfillInput = {
  fieldId: string;
  lat: number | null;
  lon: number | null;
  zip: string | null;
  timezone: string;
  point: WeatherPoint;
  year: number;
};

export type BackfillResult = { ok: boolean; reason: string | null; snapshot: WxSnapshot | null; empty: boolean };

async function ensureArchiveTable(): Promise<void> {
  const sql = await getSql();
  await sql`create table if not exists weather_archive (
    field_id text not null,
    year integer not null,
    point_key text not null,
    through_date date not null,
    primary key (field_id, year)
  )`;
}

/** Nearest airport daily history. Used only when the Open-Meteo archive does not answer. */
async function fetchStationDaily(lat: number, lon: number, start: string, end: string): Promise<GridDay[]> {
  const headers = { Accept: "application/geo+json", "User-Agent": UA };
  const points = (await fetchJson(
    `https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`,
    8000,
    headers,
  )) as { properties?: { observationStations?: string; relativeLocation?: { properties?: { state?: string } } } };
  const state = points.properties?.relativeLocation?.properties?.state;
  const stationsUrl = points.properties?.observationStations;
  if (!state || !stationsUrl) return [];
  const list = (await fetchJson(stationsUrl, 8000, headers)) as { features?: { properties?: { stationIdentifier?: string } }[] };
  const identifier = list.features?.[0]?.properties?.stationIdentifier ?? "";
  const station = identifier.length === 4 && identifier.startsWith("K") ? identifier.slice(1) : identifier;
  if (!station) return [];
  const [y1, m1, d1] = start.split("-");
  const [y2, m2, d2] = end.split("-");
  const url = new URL("https://mesonet.agron.iastate.edu/cgi-bin/request/daily.py");
  url.searchParams.set("network", `${state}_ASOS`);
  url.searchParams.set("stations", station);
  url.searchParams.set("year1", y1);
  url.searchParams.set("month1", String(Number(m1)));
  url.searchParams.set("day1", String(Number(d1)));
  url.searchParams.set("year2", y2);
  url.searchParams.set("month2", String(Number(m2)));
  url.searchParams.set("day2", String(Number(d2)));
  url.searchParams.append("var", "max_temp_f");
  url.searchParams.append("var", "min_temp_f");
  url.searchParams.append("var", "precip_in");
  url.searchParams.set("format", "json");
  const raw = await fetchJson(url.toString(), 20000, { "User-Agent": UA });
  if (!Array.isArray(raw)) return [];
  const days: GridDay[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") continue;
    const item = row as { day?: unknown; max_temp_f?: unknown; min_temp_f?: unknown; precip_in?: unknown };
    const date = typeof item.day === "string" ? item.day.slice(0, 10) : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    days.push({
      date,
      tmaxF: num(item.max_temp_f),
      tminF: num(item.min_temp_f),
      precipIn: num(item.precip_in),
      et0Mm: null,
      humidityPct: null,
      rainChancePct: null,
      windMph: null,
      source: "open-meteo",
    });
  }
  return days;
}

/** Open-Meteo archive for one calendar year. Station days and yesterday/today stay as recorded. */
export const backfillWeatherYear = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: BackfillInput) => input)
  .handler(async ({ data }): Promise<BackfillResult> => {
    const fieldId = typeof data?.fieldId === "string" ? data.fieldId.slice(0, 80) : "";
    const year = Number(data?.year);
    if (!fieldId || !Number.isInteger(year)) return { ok: false, reason: tx("That year is missing."), snapshot: null, empty: true };
    const timezone = typeof data.timezone === "string" && data.timezone.length < 64 ? data.timezone : "America/Phoenix";
    const today = todayInZone(timezone);
    const thisYear = Number(today.slice(0, 4));
    if (year > thisYear || year < thisYear - 10) return { ok: false, reason: tx("That year is out of range."), snapshot: null, empty: true };
    const point = cleanPoint(data.point);
    let lat = typeof data.lat === "number" && data.lat >= -90 && data.lat <= 90 ? data.lat : null;
    let lon = typeof data.lon === "number" && data.lon >= -180 && data.lon <= 180 ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && (activeLocale().usServices ? /^\d{5}$/.test(data.zip) : true)) {
      const looked = await lookupZip(data.zip);
      if (looked) {
        lat = looked.lat;
        lon = looked.lon;
      }
    }
    let fetchLat = lat;
    let fetchLon = lon;
    if (point.kind === "azmet") {
      const station = azmetById(point.id);
      if (station) {
        fetchLat = station.lat;
        fetchLon = station.lon;
      }
    } else if (point.kind === "asos") {
      fetchLat = point.lat;
      fetchLon = point.lon;
    }
    const stored = await readSnapshot(fieldId).catch(() => null);
    if (fetchLat == null || fetchLon == null) {
      return { ok: false, reason: tx("Set a field location or ZIP before weather can load."), snapshot: stored, empty: true };
    }
    const key = pointKey(point, lat, lon);
    const start = `${year}-01-01`;
    const end = year < thisYear ? `${year}-12-31` : shiftDate(today, -1);
    await ensureArchiveTable();
    const sql = await getSql();
    const marks = await sql<{ point_key: string; through_date: string }>`
      select point_key, through_date::text as through_date from weather_archive where field_id = ${fieldId} and year = ${year}`;
    const mark = marks[0];
    const lag = shiftDate(today, -5);
    const covered = mark && mark.point_key === key && (year < thisYear || String(mark.through_date).slice(0, 10) >= lag);
    if (covered) return { ok: true, reason: null, snapshot: stored, empty: false };
    if (start > end) return { ok: true, reason: null, snapshot: stored, empty: !(stored?.days.some((day) => day.date.startsWith(`${year}-`))) };
    const daily = "temperature_2m_max,temperature_2m_min,precipitation_sum,et0_fao_evapotranspiration,relative_humidity_2m_mean,wind_speed_10m_max";
    const load = async (stop: string) => {
      const raw = await fetchJson(openMeteoUrl("archive", fetchLat!, fetchLon!, timezone, { daily, start_date: start, end_date: stop }), 20000);
      return parseOpenMeteo(raw).days;
    };
    let days: GridDay[] = [];
    let answered = false;
    try {
      days = await load(end);
      answered = true;
    } catch {
      const older = shiftDate(today, -5);
      const stop = older < end ? older : end;
      if (stop >= start) {
        try {
          days = await load(stop);
          answered = true;
        } catch {
          answered = false;
        }
      }
    }
    if (!answered) {
      try {
        days = await fetchStationDaily(fetchLat, fetchLon, start, end);
        answered = true;
      } catch {
        return { ok: false, reason: tx("Weather history did not answer."), snapshot: stored, empty: false };
      }
    }
    const yearDays = days.filter((day) => day.date.startsWith(`${year}-`) && day.date < today);
    yearDays.sort((a, b) => (a.date < b.date ? -1 : 1));
    try {
      await writeDays(fieldId, yearDays, today, "archive");
      const through = yearDays.length ? yearDays[yearDays.length - 1].date : end;
      await sql`insert into weather_archive (field_id, year, point_key, through_date)
        values (${fieldId}, ${year}, ${key}, ${through})
        on conflict (field_id, year) do update set point_key = excluded.point_key, through_date = excluded.through_date`;
      await sql`insert into weather_meta (field_id, point_key, label, stations)
        values (${fieldId}, ${key}, ${"Open-Meteo archive"}, ${JSON.stringify([])}::jsonb)
        on conflict (field_id) do nothing`;
    } catch {
      return { ok: false, reason: tx("Weather history did not save."), snapshot: stored, empty: yearDays.length === 0 };
    }
    const fresh = await readSnapshot(fieldId).catch(() => stored);
    const saved = fresh?.days.some((day) => day.date.startsWith(`${year}-`) && day.date < today && (day.tmaxF != null || day.precipIn != null)) ?? false;
    return { ok: true, reason: null, snapshot: fresh, empty: !saved && yearDays.length === 0 };
  });

export type PlaceHit =
  | { ok: true; lat: number; lon: number; elevationFt: number | null; timezone: string }
  | { ok: false; reason: string };

/** Time zone and elevation for a ZIP or a point. Arizona resolves to America/Phoenix. */
export const resolvePlace = createServerFn({ method: "POST" })
  .validator((input: { lat?: number | null; lon?: number | null; zip?: string | null }) => input)
  .handler(async ({ data }): Promise<PlaceHit> => {
    let lat = typeof data.lat === "number" && Number.isFinite(data.lat) ? data.lat : null;
    let lon = typeof data.lon === "number" && Number.isFinite(data.lon) ? data.lon : null;
    if ((lat == null || lon == null) && data.zip && (activeLocale().usServices ? /^\d{5}$/.test(data.zip) : true)) {
      const found = await lookupZip(data.zip);
      if (found) {
        lat = found.lat;
        lon = found.lon;
      }
    }
    if (lat == null || lon == null) return { ok: false, reason: tx("Enter a 5-digit ZIP or pick a station.") };
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1&current=temperature_2m`;
      const body = (await fetchJson(url, 8000)) as { elevation?: unknown; timezone?: unknown };
      const meters = typeof body.elevation === "number" ? body.elevation : null;
      const zone = typeof body.timezone === "string" && body.timezone.length > 0 ? body.timezone : guessTimezone(lat, lon);
      return {
        ok: true,
        lat,
        lon,
        elevationFt: meters == null ? null : Math.round(meters * 3.280839895),
        timezone: zone,
      };
    } catch {
      return { ok: true, lat, lon, elevationFt: null, timezone: guessTimezone(lat, lon) };
    }
  });

export type StationCodeHit =
  | { ok: true; point: WeatherPoint; label: string }
  | { ok: false; reason: string };

/** AZMet from the local table, otherwise one NWS station. No invented leading K. */
export const findStationCode = createServerFn({ method: "POST" })
  .validator((input: { code?: string | null }) => input)
  .handler(async ({ data }): Promise<StationCodeHit> => {
    const raw = typeof data.code === "string" ? data.code : "";
    const local = azmetByCode(raw);
    if (local) {
      const point: WeatherPoint = { kind: "azmet", id: local.id };
      return { ok: true, point, label: stationFace(point) };
    }
    const id = raw.trim().toUpperCase();
    if (!/^[A-Z0-9]{3,5}$/.test(id)) return { ok: false, reason: tx("That station code was not found.") };
    try {
      const body = (await fetchJson(`https://api.weather.gov/stations/${encodeURIComponent(id)}`, 8000, {
        Accept: "application/geo+json",
        "User-Agent": UA,
      })) as { geometry?: { coordinates?: number[] }; properties?: { stationIdentifier?: string; name?: string } };
      const coords = body.geometry?.coordinates;
      const lat = coords?.[1];
      const lon = coords?.[0];
      if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
        return { ok: false, reason: tx("That station code was not found.") };
      }
      const stationId = (body.properties?.stationIdentifier || id).toUpperCase();
      const name = (body.properties?.name || stationId).slice(0, 80);
      const point: WeatherPoint = { kind: "asos", id: stationId, name, lat, lon };
      return { ok: true, point, label: stationFace(point) };
    } catch {
      return { ok: false, reason: tx("That station code was not found.") };
    }
  });

export type NearbyStation = {
  kind: "azmet" | "asos";
  id: string;
  name: string;
  lat: number;
  lon: number;
  miles: number;
  line: string;
};

/** Nearest AZMet from the local table, then nearest NWS. A 5-digit ZIP wins over a stored point. */
export const listNearbyStations = createServerFn({ method: "POST" })
  .validator((input: { lat?: number | null; lon?: number | null; zip?: string | null }) => input)
  .handler(async ({ data }): Promise<NearbyStation[]> => {
    let lat = typeof data.lat === "number" && Number.isFinite(data.lat) ? data.lat : null;
    let lon = typeof data.lon === "number" && Number.isFinite(data.lon) ? data.lon : null;
    const zip = typeof data.zip === "string" ? data.zip.trim() : "";
    if (zip && (activeLocale().usServices ? /^\d{5}$/.test(zip) : true)) {
      const found = await lookupZip(zip);
      if (found) {
        lat = found.lat;
        lon = found.lon;
      }
    }
    if (lat == null || lon == null) return [];
    const az: NearbyStation[] = activeLocale().usServices ? nearestAzmet(lat, lon, 4).map((hit) => ({
      kind: "azmet",
      id: hit.station.id,
      name: hit.station.name,
      lat: hit.station.lat,
      lon: hit.station.lon,
      miles: hit.miles,
      line: nearbyLine(hit.station.id, hit.station.name, hit.miles),
    })) : [];
    let asos: NearbyStation[] = [];
    try {
      const hits = await nearestAsos(lat, lon, 4);
      asos = hits.map((hit) => ({
        kind: "asos",
        id: hit.id,
        name: hit.name,
        lat: hit.lat,
        lon: hit.lon,
        miles: hit.miles,
        line: nearbyLine(hit.id, hit.name, hit.miles),
      }));
    } catch {
      asos = [];
    }
    return [...az, ...asos];
  });
