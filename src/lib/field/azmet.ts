import type { WeatherPoint } from "./types.ts";

/** Active AZMet stations from the University of Arizona station-metadata table. */

export type AzmetStation = {
  id: string;
  symbol: string;
  name: string;
  lat: number;
  lon: number;
};

export const AZMET_STATIONS: readonly AzmetStation[] = [
  { id: "az07", symbol: "AGU", name: "Aguila", lat: 33.95, lon: -113.19 },
  { id: "az09", symbol: "BON", name: "Bonita", lat: 32.48, lon: -109.93 },
  { id: "az33", symbol: "BOW", name: "Bowie", lat: 32.29, lon: -109.47 },
  { id: "az26", symbol: "BUC", name: "Buckeye", lat: 33.41, lon: -112.68 },
  { id: "az45", symbol: "CHV", name: "Chino Valley", lat: 34.785, lon: -112.417 },
  { id: "az05", symbol: "COO", name: "Coolidge", lat: 32.98, lon: -111.61 },
  { id: "az27", symbol: "DES", name: "Desert Ridge", lat: 33.69, lon: -111.96 },
  { id: "az46", symbol: "DUN", name: "Duncan", lat: 32.73, lon: -109.12 },
  { id: "az47", symbol: "ELG", name: "Elgin", lat: 31.66, lon: -110.58 },
  { id: "az40", symbol: "MOC", name: "Ft Mohave CA", lat: 34.97, lon: -114.65 },
  { id: "az23", symbol: "HAR", name: "Harquahala", lat: 33.49, lon: -113.11 },
  { id: "az06", symbol: "MAC", name: "Maricopa", lat: 33.07, lon: -111.97 },
  { id: "az20", symbol: "MOH", name: "Mohave", lat: 34.97, lon: -114.61 },
  { id: "az44", symbol: "MOE", name: "Mohave ETo", lat: 34.9, lon: -114.62 },
  { id: "az28", symbol: "MO2", name: "Mohave-2", lat: 34.88, lon: -114.57 },
  { id: "az19", symbol: "GIB", name: "Paloma", lat: 32.93, lon: -112.9 },
  { id: "az08", symbol: "PAR", name: "Parker", lat: 33.96, lon: -114.49 },
  { id: "az35", symbol: "PA2", name: "Parker-2", lat: 33.86, lon: -114.48 },
  { id: "az32", symbol: "PAY", name: "Payson", lat: 34.23, lon: -111.35 },
  { id: "az15", symbol: "PEN", name: "Phoenix Encanto", lat: 33.48, lon: -112.1 },
  { id: "az12", symbol: "PGR", name: "Phoenix Greenway", lat: 33.62, lon: -112.11 },
  { id: "az22", symbol: "QCR", name: "Queen Creek", lat: 33.19, lon: -111.53 },
  { id: "az24", symbol: "ROL", name: "Roll", lat: 32.76, lon: -113.97 },
  { id: "az04", symbol: "SAF", name: "Safford", lat: 32.81, lon: -109.68 },
  { id: "az38", symbol: "SAH", name: "Sahuarita", lat: 31.97, lon: -110.95 },
  { id: "az41", symbol: "SAL", name: "Salome", lat: 33.85, lon: -113.54 },
  { id: "az37", symbol: "SAN", name: "San Simon", lat: 32.2, lon: -109.12 },
  { id: "az01", symbol: "TUC", name: "Tucson", lat: 32.28, lon: -110.95 },
  { id: "az42", symbol: "WEL", name: "Wellton ETo", lat: 32.69, lon: -114.07 },
  { id: "az39", symbol: "WIB", name: "Willcox Bench", lat: 32.12, lon: -109.71 },
  { id: "az14", symbol: "YUG", name: "Yuma N.Gila", lat: 32.78, lon: -114.52 },
  { id: "az36", symbol: "YUS", name: "Yuma South", lat: 32.57, lon: -114.74 },
  { id: "az02", symbol: "YUV", name: "Yuma Valley", lat: 32.71, lon: -114.7 },
  { id: "az43", symbol: "YUE", name: "Yuma Valley ETo", lat: 32.71, lon: -114.7 },
];

const BY_ID = new Map(AZMET_STATIONS.map((station) => [station.id, station]));

export function azmetById(id: string): AzmetStation | null {
  return BY_ID.get(id) ?? null;
}

/** az47, AZ47, 47, or the official symbol ELG. Anything else is not an AZMet id. */
export function azmetByCode(raw: string): AzmetStation | null {
  const text = raw.trim();
  if (!text) return null;
  const prefixed = /^az(\d{1,2})$/i.exec(text);
  if (prefixed) return azmetById(`az${prefixed[1]!.padStart(2, "0")}`);
  if (/^\d{1,2}$/.test(text)) return azmetById(`az${text.padStart(2, "0")}`);
  if (/^[A-Za-z]{3}$/.test(text)) {
    const symbol = text.toUpperCase();
    return AZMET_STATIONS.find((station) => station.symbol === symbol) ?? null;
  }
  return null;
}

/** "az47 · Elgin" or "KTUS · Tucson International". A grid point reads as Area. */
export function stationFace(point: WeatherPoint | null | undefined): string {
  if (!point || point.kind === "grid") return "Area";
  if (point.kind === "azmet") {
    const hit = azmetById(point.id);
    return hit ? `${hit.id} · ${hit.name}` : point.id;
  }
  return `${point.id} · ${point.name?.trim() || "Station"}`;
}

export function nearbyLine(id: string, name: string, miles: number): string {
  const n = Number.isFinite(miles) ? Math.max(0, Math.round(miles)) : 0;
  return `${id} · ${name} · ${n} mi`;
}

export function milesBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earth = 3958.7613;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * earth * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function nearestAzmet(lat: number, lon: number, limit = 3): { station: AzmetStation; miles: number }[] {
  return AZMET_STATIONS
    .map((station) => ({ station, miles: milesBetween(lat, lon, station.lat, station.lon) }))
    .sort((a, b) => a.miles - b.miles)
    .slice(0, limit);
}
