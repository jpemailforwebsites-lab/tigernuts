import { useEffect, useRef, useState } from "react";
import { ChevronRight, CircleAlert, CloudSun, Settings, Trash2 } from "lucide-react";
import type { BookSettings, FieldDoc, Op, WeatherBook, WeatherPoint } from "@/lib/field/types";
import { formatClock, formatDay, hourInZone, tempToF, timeInZone } from "@/lib/field/units";
import {
  buildAlerts,
  catchDayName,
  diseasePressure,
  frostEvents,
  gddReport,
  homeForecastView,
  lookWindow,
  recordLinks,
  regionText,
  seasonCatchup,
  showTemp as showTempUs,
  weatherEmptyLine,
  weatherPageLine,
  weatherSourceChip,
  weekdayLabel,
  weekStrip,
  wholeGdd,
  wholeWinkler,
  yearStats,
  lightRiskLine,
  type GddChartPoint,
  type LookRow,
  type ResolvedDay,
  type SeasonCatchup,
  type StationHit,
  type WeatherAlert,
} from "@/lib/field/weather";
import { minutesInDay, sprayLimits, sprayWindow, sunMinutes, type SprayHour } from "@/lib/field/spray-window";
import { useGridForecast } from "./use-forecast";
import type { WxForecast } from "@/lib/field/wx-forecast";
import { isSignedIn } from "@/lib/auth/safe-server";
import { Sheet, Hint, Confirm, DateField } from "./panels";
import { formatDecimal, formatFlex } from "@/i18n/format";
import { metricActive } from "@/i18n/measure";
import { weekdayName } from "@/i18n/week";
import { activeLocale, tx, t } from "@/i18n/runtime";
import { miToKm } from "@/lib/field/measure";


const VIEWS = [
  ["year", "Year"],
  ["gdd", "Growing degree days"],
  ["gauge", "Gauge"],
  ["alerts", "Alerts"],
] as const;

export function WeatherHome({
  settings,
  today,
  days,
  currentF,
  alerts,
  gddLine,
  loading,
  onOpen,
}: {
  settings: BookSettings;
  today: string;
  days: ResolvedDay[];
  currentF: number | null;
  alerts: WeatherAlert[];
  gddLine: string;
  loading: boolean;
  onOpen: () => void;
}) {
  const strip = weekStrip(null, days, today);
  const todayDay = strip[0];
  const unit = metricActive() || settings.tempUnit === "C" ? "°C" : "°F";
  const temp = loading && currentF == null ? "—" : faceTemp(currentF, settings.tempUnit, 0).replace("°", "");
  const rain = todayDay?.precipIn == null ? "—" : precipLine(todayDay.precipIn);
  const condition = todayDay?.precipIn != null && todayDay.precipIn >= 0.01 ? t("field.rain") : t("weather.clear");
  return (
    <button type="button" className="card is-featured hub-now" onClick={onOpen}>
      <CloudSun size={24} aria-hidden="true" />
      <span>
        <strong className="t-sheet">{temp} {unit}</strong>
        <span className="t-caption">{condition} {tx("· Rain")} {rain}</span>
      </span>
      <ChevronRight className="chev" size={20} aria-hidden="true" />
    </button>
  );
}

export function WeatherSheet({
  doc,
  editor,
  settings,
  today,
  hour,
  days,
  currentF,
  stations,
  label,
  note,
  loading,
  onClose,
  onOp,
  onRefresh,
  start = "year",
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  today: string;
  hour: number;
  days: ResolvedDay[];
  currentF: number | null;
  stations: StationHit[];
  label: string;
  note: string;
  loading: boolean;
  onClose: () => void;
  onOp: (op: Op) => { ok: boolean; reason?: string };
  onRefresh: () => void;
  start?: (typeof VIEWS)[number][0];
}) {
  const [view, setView] = useState<(typeof VIEWS)[number][0]>(start);
  const [error, setError] = useState("");
  const viewRef = useRef<HTMLDivElement>(null);
  const book = doc.weatherBook;
  const year = Number(today.slice(0, 4));
  const [shownYear, setShownYear] = useState(year);
  const stats = yearStats(days, shownYear, today, hour);
  const report = gddReport(days, book, today, hour);
  const disease = diseasePressure(days, today, hour);
  const frost = frostEvents(days, book, today, hour);
  const send = (op: Op) => {
    const result = onOp(op);
    setError(result.ok ? "" : result.reason ?? "Not saved");
  };
  const savePrefs = (patch: Partial<WeatherBook>) => {
    const next = { ...book, ...patch, thresholds: patch.thresholds ?? book.thresholds };
    send({
      id: crypto.randomUUID(),
      fieldId: doc.id,
      type: "weather.prefs",
      baseVersion: doc.version,
      gddMode: next.gddMode,
      gddModified: next.gddModified,
      budBreak: next.budBreak,
      stageMode: next.stageMode,
      thresholds: next.thresholds,
      winklerContext: next.winklerContext,
    });
  };

  const strip = weekStrip(doc, days, today);
  const sampleMark = strip.some((day) => day.sample);
  const emptyLine = weatherEmptyLine(doc, strip, note, isSignedIn());
  const knownRain = strip.filter((day) => day.precipIn != null);
  const rainLabel = knownRain.length === 0 ? "—" : precipLine(knownRain.reduce((sum, day) => sum + (day.precipIn ?? 0), 0));
  const todayDay = strip[0];
  useEffect(() => {
    viewRef.current?.scrollIntoView({ block: "start" });
  }, []);

  return (
    <Sheet title={tx("Weather")} onClose={onClose} backOnly>
      <article className="card">
        <p className="t-eyebrow">{tx("Today")}</p>
        <p className="t-sheet">{currentF == null ? "—" : `${faceTemp(currentF, settings.tempUnit, 0)} ${metricActive() || settings.tempUnit === "C" ? "C" : "F"}`}</p>
        <p className="t-caption">{todayDay?.precipIn == null ? "" : todayDay.precipIn >= 0.01 ? t("field.rain") : t("weather.clear")}{sampleMark ? " · Sample" : ""}{loading ? " · loading" : ""}</p>
        {emptyLine ? <p className="wx-empty">{emptyLine}</p> : null}
      </article>
      <ul className="plain">
        {strip.map((day) => (
          <li key={day.date} className="rowcard">
            <div className="spread">
              <strong>{formatDay(day.date)}</strong>
              <span>{day.tmaxF == null ? "—" : faceTemp(day.tmaxF, settings.tempUnit, 0)} / {day.tminF == null ? "—" : faceTemp(day.tminF, settings.tempUnit, 0)}</span>
            </div>
            <span className="t-caption">
              {day.precipIn == null ? "—" : precipLine(day.precipIn, "in rain")}
            </span>
          </li>
        ))}
      </ul>
      <article className="rowcard">
        <div className="kv"><span className="k">{tx("Rain, next 7 days")}</span><span className="v">{rainLabel}</span></div>
      </article>
      <details className="more-fold" open>
        <summary>{tx("More")}</summary>
        <p className="t-caption spread">{tx("Water use (ET0)")} {todayDay?.et0Mm == null ? "—" : metricActive() ? `${formatDecimal(todayDay.et0Mm, 1)} mm` : `${(todayDay.et0Mm / 25.4).toFixed(2)} in`} <Hint label={tx("What is water use?")} text="ET0 is reference water use: how much water a short grass cover would lose to the air today. The irrigation plan compares the vines to that number." /></p>
        <p className="t-caption">{tx("Growing degree days")} {report.plain == null ? "not in yet" : `${wholeGdd(report.plain)} · ${wholeGdd(report.vineUsable)} vine-usable`}</p>
      <p className="note">
        {label || "Weather"}
        {currentF != null ? ` · now ${faceTemp(currentF, settings.tempUnit, 0)}` : ""}
        {loading ? " · loading" : ""}
      </p>
      {note && !emptyLine ? <p className="note">{note}</p> : null}
      {error ? <p className="note warn">{error}</p> : null}
      <div className="segment" ref={viewRef}>
        {VIEWS.map(([id, name]) => (
          <button key={id} type="button" className={view === id ? "on" : ""} onClick={() => setView(id)}>
            {name}
          </button>
        ))}
        <button type="button" onClick={onRefresh}>{tx("Refresh")}</button>
      </div>
      <Source doc={doc} editor={editor} stations={stations} onPick={(point) => send({
        id: crypto.randomUUID(),
        fieldId: doc.id,
        type: "weather.point",
        baseVersion: doc.version,
        point,
      })} />
      {view === "year" ? <YearView stats={stats} settings={settings} shownYear={shownYear} onYear={setShownYear} /> : null}
      {view === "gdd" ? (
        <GddView book={book} editor={editor} report={report} onSave={savePrefs} />
      ) : null}
      {view === "gauge" ? (
        <Gauge doc={doc} editor={editor} settings={settings} today={today} onSave={(entry) => send({
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "weather.manual",
          baseVersion: doc.version,
          entry,
        })} onDelete={(date) => send({
          id: crypto.randomUUID(),
          fieldId: doc.id,
          type: "weather.manual.delete",
          baseVersion: doc.version,
          date,
        })} />
      ) : null}
      {view === "alerts" ? (
        <AlertsView
          doc={doc}
          editor={editor}
          settings={settings}
          disease={disease}
          frost={frost}
          onSave={savePrefs}
          onFrost={(date, text) => send({
            id: crypto.randomUUID(),
            fieldId: doc.id,
            type: "weather.frost",
            baseVersion: doc.version,
            note: { id: crypto.randomUUID(), date, note: text },
          })}
        />
      ) : null}
      </details>
    </Sheet>
  );
}

function Source({
  doc,
  editor,
  stations,
  onPick,
}: {
  doc: FieldDoc;
  editor: boolean;
  stations: StationHit[];
  onPick: (point: WeatherPoint) => void;
}) {
  const point = doc.weatherPoint;
  return (
    <div className="stack">
      <div className="segment">
        <button type="button" className={point.kind === "grid" ? "on" : ""} disabled={!editor} onClick={() => onPick({ kind: "grid" })}>
          {tx("Field grid")}
        </button>
        {stations.filter((station) => activeLocale().usServices || station.kind !== "azmet").map((station) => {
          const on = point.kind === station.kind && point.id === station.id;
          const miles = station.miles < 10 ? station.miles.toFixed(1) : String(Math.round(station.miles));
          return (
            <button
              key={`${station.kind}:${station.id}`}
              type="button"
              className={on ? "on" : ""}
              disabled={!editor}
              onClick={() => onPick(station.kind === "azmet"
                ? { kind: "azmet", id: station.id }
                : { kind: "asos", id: station.id, name: station.name, lat: station.lat, lon: station.lon })}
            >
              {station.kind === "azmet" && activeLocale().usServices ? "AZMET" : station.kind === "asos" && !activeLocale().usServices ? tx("Airport station") : "ASOS"} {station.name} · {activeLocale().usServices ? miles : formatFlex(miToKm(station.miles), 1)} {activeLocale().usServices ? tx("mi") : tx("km")}
            </button>
          );
        })}
      </div>
      <p className="note">
        {tx("Open-Meteo is the grid, by the field location, with ZIP only if latitude is missing. AZMET replaces stored days with that station's high, low, rain, humidity, wind, and water use (ET0). An ASOS pick uses the Open-Meteo grid at the station, not the airport thermometer. The forecast is always Open-Meteo.")}
      </p>
    </div>
  );
}

function YearView({
  stats,
  settings,
  shownYear,
  onYear,
}: {
  stats: ReturnType<typeof yearStats>;
  settings: BookSettings;
  shownYear: number;
  onYear: (year: number) => void;
}) {
  const unit = settings.tempUnit;
  return (
    <div className="stack">
      <div className="spread">
        <button type="button" className="text-btn" onClick={() => onYear(shownYear - 1)}>{shownYear - 1}</button>
        <strong>{shownYear}</strong>
        <button type="button" className="text-btn" onClick={() => onYear(shownYear + 1)}>{shownYear + 1}</button>
      </div>
      <p>
        {tx("Hottest")} {extremeText(stats.hottest, unit)} {tx("· Coldest")} {extremeText(stats.coldest, unit)}
      </p>
      <p>
        {tx("Rain")} {rainText(stats.rainIn, settings)} · {stats.wetDays} {tx("wet")} {stats.wetDays === 1 ? "day" : "days"}
      </p>
      <p className="note">
        {tx("Axis")} {faceTemp(stats.axisMin, unit, 0)} {tx("to")} {faceTemp(stats.axisMax, unit, 0)}{tx(". Bars run from the low to the high. Wet is at least 0.01 in.")}
        {stats.hiddenToday ? " Today stays hidden until 6 pm local." : ""}
      </p>
      {stats.months.length === 0 ? <p className="note">{tx("No stored days for this year yet.")}</p> : null}
      {stats.months.map((month) => (
        <section key={month.month}>
          <h3 className="section">{month.label}</h3>
          <p className="note">
            {tx("Hottest")} {extremeText(month.hottest, unit)} {tx("· Coldest")} {extremeText(month.coldest, unit)} {tx("· Rain")} {rainText(month.rainIn, settings)} · {month.wetDays} {tx("wet")}
          </p>
          <div className="t-chart" aria-hidden="true">
            {month.days.map((day) => {
              if (day.tminF == null || day.tmaxF == null) return <span key={day.date} className="t-col" />;
              const span = stats.axisMax - stats.axisMin || 1;
              const top = ((stats.axisMax - day.tmaxF) / span) * 100;
              const bottom = ((day.tminF - stats.axisMin) / span) * 100;
              const tone = day.tmaxF >= 100 ? "hot" : day.tminF <= 32 ? "cold" : "";
              return (
                <span key={day.date} className="t-col" title={`${day.date} ${faceTemp(day.tminF, unit, 1)} to ${faceTemp(day.tmaxF, unit, 1)}`}>
                  <i className={tone} style={{ top: `${top}%`, bottom: `${Math.max(0, bottom)}%` }} />
                </span>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function extremeText(value: { date: string; f: number } | null, unit: BookSettings["tempUnit"]): string {
  if (!value) return "–";
  return `${faceTemp(value.f, unit, 1)} on ${value.date.slice(5)}`;
}

function GddView({
  book,
  editor,
  report,
  onSave,
}: {
  book: WeatherBook;
  editor: boolean;
  report: ReturnType<typeof gddReport>;
  onSave: (patch: Partial<WeatherBook>) => void;
}) {
  const startLabel = book.gddMode === "jan1" ? "Jan 1" : book.gddMode === "biofix" ? "bud break" : "Apr 1";
  const [context, setContext] = useState(book.winklerContext);
  useEffect(() => setContext(book.winklerContext), [book.winklerContext]);
  return (
    <div className="stack">
      <p className="serif-line">{wholeGdd(report.plain)} {tx("GDD ·")} {wholeGdd(report.vineUsable)} {tx("vine-usable")}</p>
      <p className="note">
        {tx("Since")} {startLabel}
        {report.start ? ` (${formatDay(report.start)})` : ""} {tx("through")} {formatDay(report.through)}{tx(". Base 50 °F.\n        Vine-usable caps the high at 86 °F and floors the low at 50 °F.")}
      </p>
      <p>{tx("Last year on this date")} {wholeGdd(report.lastYearPlain)} {tx("GDD ·")} {wholeGdd(report.lastYearVine)} {tx("vine-usable")}</p>
      {report.region ? (
        <p>
          {tx("Winkler")} {report.winklerFinal ? "region" : "so far"} {regionText(report.region)} · {wholeWinkler(report.winkler)} {tx("vine-usable from Apr 1")}
          {report.winklerThrough ? ` through ${formatDay(report.winklerThrough)}` : ""}.
          {report.lastYearWinkler != null ? ` Last year on this date ${wholeWinkler(report.lastYearWinkler)} vine-usable.` : ""}
        </p>
      ) : (
        <p className="note">{tx("Winkler starts April 1. Region I is up to 2,500, II 2,501–3,000, III 3,001–3,500, IV 3,501–4,000, V over 4,000.")}</p>
      )}
      <label className="stack">
        <span>{tx("Winkler context")}</span>
        <input
          className="field-input"
          maxLength={180}
          disabled={!editor}
          value={context}
          onChange={(event) => setContext(event.target.value)}
          onBlur={() => {
            if (context !== book.winklerContext) onSave({ winklerContext: context });
          }}
        />
      </label>
      <div className="segment">
        <button type="button" className={book.gddMode === "apr1" ? "on" : ""} disabled={!editor} onClick={() => onSave({ gddMode: "apr1" })}>{tx("Apr 1")}</button>
        <button type="button" className={book.gddMode === "jan1" ? "on" : ""} disabled={!editor} onClick={() => onSave({ gddMode: "jan1" })}>{tx("Jan 1")}</button>
        <button type="button" className={book.gddMode === "biofix" ? "on" : ""} disabled={!editor} onClick={() => onSave({ gddMode: "biofix" })}>{tx("Bud break")}</button>
        <button type="button" className={book.gddModified ? "on" : ""} disabled={!editor} onClick={() => onSave({ gddModified: !book.gddModified })}>{tx("Modified")}</button>
      </div>
      <label className="stack">
        <span>{tx("Bud-break biofix")}</span>
        <DateField
          value={book.budBreak ?? ""}
          disabled={!editor}
          onChange={(value) => onSave({ budBreak: value || null, gddMode: "biofix" })}
        />
      </label>
    </div>
  );
}

function Gauge({
  doc,
  editor,
  settings,
  today,
  onSave,
  onDelete,
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  today: string;
  onSave: (entry: WeatherBook["manuals"][number]) => void;
  onDelete: (date: string) => void;
}) {
  const [date, setDate] = useState(today);
  const [rain, setRain] = useState("");
  const [low, setLow] = useState("");
  const [wind, setWind] = useState("");
  const [hail, setHail] = useState(false);
  const [text, setText] = useState("");
  const rainUnit = settings.areaUnit === "ha" ? "mm" : "in";
  const tempUnit = settings.tempUnit === "C" ? "°C" : "°F";
  const windUnit = settings.lengthUnit === "m" ? "km/h" : "mph";
  const manuals = [...doc.weatherBook.manuals].reverse();
  return (
    <div className="stack">
      <p className="note">{tx("A gauge reading replaces the grid for that day. Leave a box blank to keep the grid value. Zero is a real reading.")}</p>
      <label className="stack">
        <span>{tx("Date")}</span>
        <DateField value={date} max={today} disabled={!editor} onChange={setDate} />
      </label>
      <label className="stack">
        <span>{tx("Rain (")}{rainUnit})</span>
        <input className="field-input" inputMode="decimal" value={rain} disabled={!editor} onChange={(event) => setRain(event.target.value)} />
      </label>
      <label className="stack">
        <span>{tx("Low (")}{tempUnit})</span>
        <input className="field-input" inputMode="decimal" value={low} disabled={!editor} onChange={(event) => setLow(event.target.value)} />
      </label>
      <label className="stack">
        <span>{tx("Wind (")}{windUnit})</span>
        <input className="field-input" inputMode="decimal" value={wind} disabled={!editor} onChange={(event) => setWind(event.target.value)} />
      </label>
      <button type="button" className={hail ? "on" : ""} disabled={!editor} onClick={() => setHail((value) => !value)}>{tx("Hail")} {hail ? "yes" : "no"}</button>
      <label className="stack">
        <span>{tx("Note")}</span>
        <input className="field-input" maxLength={200} value={text} disabled={!editor} onChange={(event) => setText(event.target.value)} />
      </label>
      <button
        type="button"
        className="btn"
        disabled={!editor}
        onClick={() => {
          if (!date || date > today) return;
          onSave({
            date,
            rainIn: fromRain(rain, settings),
            lowF: fromTemp(low, settings),
            windMph: fromWind(wind, settings),
            hail,
            note: text,
          });
        }}
      >
        {tx("Save reading")}
      </button>
      <ul className="plain">
        {manuals.map((entry) => (
          <li key={entry.date} className="spread">
            <span>
              {formatDay(entry.date)}
              {entry.rainIn != null ? ` · ${rainText(entry.rainIn, settings)}` : ""}
              {entry.lowF != null ? ` · low ${faceTemp(entry.lowF, settings.tempUnit, 1)}` : ""}
              {entry.hail ? " · hail" : ""}
              {entry.windMph != null ? ` · ${windText(entry.windMph, settings)}` : ""}
              {entry.note ? ` · ${entry.note}` : ""}
            </span>
            {editor ? (
              <button type="button" className="btn btn-destructive" onClick={() => onDelete(entry.date)}><Trash2 size={18} aria-hidden="true" />{tx("Remove")}</button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function AlertsView({
  doc,
  editor,
  settings,
  disease,
  frost,
  onSave,
  onFrost,
}: {
  doc: FieldDoc;
  editor: boolean;
  settings: BookSettings;
  disease: ReturnType<typeof diseasePressure>;
  frost: ReturnType<typeof frostEvents>;
  onSave: (patch: Partial<WeatherBook>) => void;
  onFrost: (date: string, note: string) => void;
}) {
  const book = doc.weatherBook;
  const [stage, setStage] = useState(book.stageMode);
  useEffect(() => {
    setStage(book.stageMode);
  }, [book.stageMode]);
  const stages: [WeatherBook["stageMode"], string][] = [
    ["auto", "Auto"],
    ["bud", "Bud break"],
    ["shoot", "Shoots"],
    ["season", "Season"],
    ["fall", "Fall"],
    ["winter", "Winter"],
  ];
  return (
    <div className="stack">
      <h3 className="section">{tx("Disease pressure")}</h3>
      <p>{tx("Powdery")} {disease.powdery}. {disease.powderyDetail}</p>
      <p>{tx("Downy")} {disease.downy}. {disease.downyDetail}</p>
      <h3 className="section">{tx("Frost log")}</h3>
      {frost.length === 0 ? <p className="note">{tx("No frost nights in the stored weather yet.")}</p> : null}
      <ul className="plain">
        {frost.slice(0, 20).map((event) => (
          <FrostRow key={event.date} event={event} editor={editor} settings={settings} onSave={onFrost} />
        ))}
      </ul>
      <h3 className="section">{tx("Stage")}</h3>
      <div className="segment">
        {stages.map(([id, name]) => (
          <button key={id} type="button" className={stage === id ? "on" : ""} disabled={!editor} onClick={() => { setStage(id); onSave({ stageMode: id }); }}>
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function FrostRow({
  event,
  editor,
  settings,
  onSave,
}: {
  event: ReturnType<typeof frostEvents>[number];
  editor: boolean;
  settings: BookSettings;
  onSave: (date: string, note: string) => void;
}) {
  const [text, setText] = useState(event.note);
  useEffect(() => setText(event.note), [event.note]);
  return (
    <li>
      <strong>{formatDay(event.date)}</strong> {event.title} {tx("· low")} {faceTemp(event.lowF, settings.tempUnit, 1)}
      {editor ? (
        <span className="spread">
          <input className="field-input" maxLength={200} value={text} onChange={(event) => setText(event.target.value)} />
          <button type="button" className="text-btn" onClick={() => onSave(event.date, text)}>{tx("Note")}</button>
        </span>
      ) : event.note ? (
        <span className="note"> {event.note}</span>
      ) : null}
    </li>
  );
}

function precipLine(inches: number, suffix: "in" | "in rain" = "in"): string {
  if (!metricActive()) return `${inches.toFixed(2)} ${suffix}`;
  return `${formatDecimal(inches * 25.4, 1)} mm`;
}

function faceTemp(f: number | null, unit: BookSettings["tempUnit"], digits = 0): string {
  if (!metricActive()) return showTempUs(f, unit, digits);
  if (f == null || !Number.isFinite(f)) return "–";
  return `${formatDecimal(((f - 32) * 5) / 9, digits)}°`;
}

function rainText(inches: number | null, settings: BookSettings): string {
  if (inches == null || !Number.isFinite(inches)) return "–";
  if (metricActive() || settings.areaUnit === "ha") {
    const mm = inches * 25.4;
    return metricActive() ? `${formatDecimal(mm, 1)} mm` : `${mm.toFixed(1)} mm`;
  }
  if (inches > 0 && inches < 0.01) return "< 0.01 in";
  return `${inches.toFixed(2)} in`;
}

function windText(mph: number, settings: BookSettings): string {
  if (settings.lengthUnit === "m") return `${(mph * 1.609344).toFixed(0)} km/h`;
  return `${mph.toFixed(0)} mph`;
}

function fromRain(text: string, settings: BookSettings): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return settings.areaUnit === "ha" ? n / 25.4 : n;
}

function fromTemp(text: string, settings: BookSettings): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return tempToF(n, settings.tempUnit);
}

function fromWind(text: string, settings: BookSettings): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return null;
  return settings.lengthUnit === "m" ? n / 1.609344 : n;
}

function shortDay(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return weekdayName(new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay(), "abbr");
}

function ForecastMatch({ forecast, unit }: { forecast: ReturnType<typeof homeForecastView>; unit: BookSettings["tempUnit"] }) {
  const temp = (value: number | null) => (value == null || !Number.isFinite(value) ? "—" : faceTemp(value, unit, 0));
  return (
    <article className="wxp-forecast-card" aria-label={tx("Forecast")}>
      <p className="wxp-now">
        <b>{temp(forecast.shownF)}</b>
        <span>{t("weather.h")} {temp(forecast.high)} {t("weather.l")} {temp(forecast.low)}{forecast.sample ? " · Sample" : ""}</span>
      </p>
      <div className="wxp-week">
        {forecast.strip.map((day) => (
          <div key={day.date}>
            <span>{shortDay(day.date)}</span>
            <b>{temp(day.tmaxF)}</b>
            <small>{temp(day.tminF)}</small>
          </div>
        ))}
      </div>
    </article>
  );
}

export function WeatherPage({
  doc,
  settings,
  today,
  zone,
  days,
  currentF = null,
  fetchedAt,
  note,
  onBack,
  onOpenView,
  onOpenThresholds,
}: {
  doc: FieldDoc | null;
  editor: boolean;
  settings: BookSettings;
  today: string;
  zone: string;
  days: ResolvedDay[];
  currentF?: number | null;
  fetchedAt: string | null;
  note: string;
  onBack: () => void;
  onCommit: (op: Op) => { ok: boolean; reason?: string };
  onOpenView: (view: "year" | "gauge" | "alerts") => void;
  onOpenThresholds: () => void;
}) {
  const [span, setSpan] = useState<7 | 14>(7);
  const hour = hourInZone(zone);
  const forecast = homeForecastView({ doc, days, today, hour, currentF });
  const forecastKnown = forecast.strip.some((day) => day.tmaxF != null || day.tminF != null) || forecast.shownF != null;
  const empty = forecastKnown ? null : weatherPageLine(doc, days, note, isSignedIn());
  const look = doc ? lookWindow(days, today, span, doc.weatherBook.thresholds, doc.weatherPoint) : null;
  const caught = doc ? seasonCatchup(days, doc.weatherBook, doc.phenology, today, hour, doc.lat) : null;
  const links = doc ? recordLinks(days, doc.weatherBook, today, hour) : null;
  const chip = weatherSourceChip(doc?.weatherPoint);
  const when = fetchedAt ? formatClock(fetchedAt, zone) : "";
  const risk = doc ? lightRiskLine(days, doc.weatherBook, today, hour) : null;
  return (
    <section className="fx-page wxp-page" aria-label={tx("Weather")}>
      <header className="fx-bar">
        <button type="button" className="fx-back fs-back" aria-label={tx("Back")} onClick={onBack}>{tx("‹ Home")}</button>
        <div className="fx-titles"><h1>{tx("Weather")}</h1></div>
        <button type="button" className="wxp-gear" aria-label={tx("Thresholds")} onClick={onOpenThresholds} disabled={!doc}>
          <Settings size={18} />
        </button>
      </header>
      <div className="fx-body">
        <p className="wxp-sub">
          <span>{doc?.name || "—"}</span>
          <span className={chip.station ? "wxp-chip is-station" : "wxp-chip"}>{forecast.sample ? "Sample" : chip.station ? `Station · ${chip.name}` : "Area"}</span>
          <span>{when || "—"}</span>
        </p>
        <ForecastMatch forecast={forecast} unit={settings.tempUnit} />
        {empty ? <p className="wx-empty">{empty}</p> : null}
        {!empty && look && caught && links ? (
          <>
            <div className="wxp-head">
              <h2>{span === 14 ? "Last 14 days" : "Last 7 days"}</h2>
              <div className="wxp-switch" role="group" aria-label={tx("How many days")}>
                <button type="button" aria-pressed={span === 7} onClick={() => setSpan(7)}>{tx("7 days")}</button>
                <button type="button" aria-pressed={span === 14} onClick={() => setSpan(14)}>{tx("14 days")}</button>
              </div>
            </div>
            <div className="wxp-tiles">
              <p><span>{tx("Rain")}</span><b>{inches(look.rainIn)}</b><small>{look.rainFrom}</small></p>
              <p><span>{tx("Water use")}</span><b>{inches(look.waterIn)}</b><small>{look.waterFrom}</small></p>
              <p>
                <span>{tx("Coldest")}</span>
                <b>{look.coldest ? faceTemp(look.coldest.f, settings.tempUnit, 0) : "—"}</b>
                <small>{look.coldest ? catchDayName(look.coldest.date) : "—"}</small>
              </p>
            </div>
            <div className="wxp-rows">
              {look.rows.map((row) => {
                const bar = barStyle(row, look.scaleMin, look.scaleMax);
                return (
                  <div key={row.date} className="wxp-day">
                    <span>{catchDayName(row.date)}</span>
                    <b>{row.missing || row.tminF == null ? "—" : faceTemp(row.tminF, settings.tempUnit, 0)}</b>
                    <i>{bar ? <em style={{ left: bar.left, width: bar.width }} /> : null}</i>
                    <b>{row.missing || row.tmaxF == null ? "—" : faceTemp(row.tmaxF, settings.tempUnit, 0)}</b>
                    <em>{rowRain(row)}</em>
                    {row.tag ? <span className={`wxp-tag is-${row.tag.toLowerCase()}`}>{row.tag}</span> : <span />}
                  </div>
                );
              })}
            </div>
            {risk ? <p className="wxp-risk">{risk}</p> : null}
            {doc ? <SprayCard doc={doc} zone={zone} today={today} /> : null}
            <h2 className="wxp-k">{tx("This season vs last")}</h2>
            <div className="wxp-vs">
              <Compare label={tx("Last spring freeze")} left={dayText(caught.thisSeason.springFreeze)} right={dayText(caught.lastSeason.springFreeze)} />
              <Compare label={tx("Budbreak")} left={dayText(caught.thisSeason.budbreak)} right={dayText(caught.lastSeason.budbreak)} />
              <Compare label={caught.hotLabel} left={countText(caught.thisSeason.hotDays)} right={countText(caught.lastSeason.hotDays)} />
              <Compare label={caught.heatLabel} left={heatText(caught.thisSeason.heat)} right={heatText(caught.lastSeason.heat)} />
              <Compare label={tx("Rain this season")} left={inches(caught.thisSeason.rainIn)} right={inches(caught.lastSeason.rainIn)} />
              <Compare label={tx("First fall freeze")} left={dayText(caught.thisSeason.fallFreeze)} right={dayText(caught.lastSeason.fallFreeze)} />
            </div>
            <div className="wxp-head">
              <h2>{tx("Heat units")}</h2>
              {caught.since ? <small>{tx("since")} {caught.since}</small> : null}
            </div>
            <div className="wxp-chart">
              <HeatChart caught={caught} />
              {caught.note ? <p>{caught.note}</p> : null}
            </div>
            <div className="wxp-head">
              <h2>{tx("Every day on record")}</h2>
              {links.since ? <small>{tx("since")} {formatDay(links.since, Number(today.slice(0, 4)))}</small> : null}
            </div>
            <div className="wxp-links">
              <button type="button" onClick={() => onOpenView("year")}>
                <span>{tx("Day book")}</span><b>{links.days.toLocaleString("en-US")} {tx("days")}</b><ChevronRight size={16} />
              </button>
              <button type="button" onClick={() => onOpenView("gauge")}>
                <span>{tx("Rain log")}</span><b>{tx("gauge + area")}</b><ChevronRight size={16} />
              </button>
              <button type="button" onClick={() => onOpenView("alerts")}>
                <span>{tx("Frost and heat nights")}</span><b>{links.frostHeat.toLocaleString("en-US")}</b><ChevronRight size={16} />
              </button>
            </div>
          </>
        ) : doc ? <SprayCard doc={doc} zone={zone} today={today} /> : null}
      </div>
    </section>
  );
}

function SprayCard({ doc, zone, today }: { doc: FieldDoc; zone: string; today: string }) {
  const fx = useGridForecast(doc.lat, doc.lon, zone);
  const [src, setSrc] = useState(false);
  const hours = sprayHours(fx);
  const suns: Record<string, { sunriseMin: number; sunsetMin: number }> = {};
  for (let i = 0; i <= 4; i += 1) {
    const date = addDate(today, i);
    const pair = sunPair(fx, date, doc.lat, doc.lon, zone);
    if (pair) suns[date] = pair;
  }
  const todaySun = suns[today];
  const view = sprayWindow({
    hours,
    now: `${today}T${timeInZone(zone)}`,
    sunriseMin: todaySun?.sunriseMin ?? null,
    sunsetMin: todaySun?.sunsetMin ?? null,
    limits: sprayLimits(doc.weatherBook),
    suns,
  });
  const nowHour = Number(timeInZone(zone).slice(0, 2));
  return (
    <div className="wxp-spray">
      <div className="wxp-head">
        <h2>{tx("Next spray window")}</h2>
        <button type="button" className="wxp-forecast" onClick={() => setSrc((on) => !on)}>{tx("Forecast")}</button>
      </div>
      {src ? <p className="wxp-src">{tx("Forecast from the area grid (Open-Meteo). Not a station reading.")}</p> : null}
      <article className="wxp-card">
        <div className="wxp-card-top">
          <h3>{view.headline}</h3>
          {view.side ? <span className="wxp-side">{view.side}</span> : null}
        </div>
        {view.subline ? <p className="wxp-subline">{view.subline}</p> : null}
        {view.strip.length ? (
          <div className="wxp-strip" aria-label={tx("Hours from 6 am to 5 pm")}>
            {view.strip.map((cell) => {
              const hour = Number(cell.at.slice(11, 13));
              const tone = cell.tone === "ok" ? "is-ok" : cell.tone === "caution" ? "is-caution" : "is-no";
              return (
                <div key={cell.at} className={`wxp-cell ${tone}${hour === nowHour ? " is-now" : ""}`}>
                  <i />
                  <span>{faceHour(hour)}</span>
                </div>
              );
            })}
          </div>
        ) : null}
        {view.notes.length ? <p className="wxp-notes">{view.notes.join(" ")}</p> : null}
        {view.sulfur ? <p className="wxp-sulfur">{view.sulfur}</p> : null}
        {view.rainLine ? <p className="wxp-rain"><CircleAlert size={15} aria-hidden="true" />{view.rainLine}</p> : null}
      </article>
      {view.chips.length ? (
        <div className="wxp-chips">
          {view.chips.map((chip) => (
            <div key={chip.date} className={chip.open ? "wxp-chipday is-open" : "wxp-chipday"}>
              <b>{chip.title}</b>
              <span>{chip.line}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function zoneOffsetMin(zone: string, ymd: string): number {
  try {
    const utc = new Date(`${ymd}T12:00:00Z`);
    const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(utc);
    const h = Number(parts.find((part) => part.type === "hour")?.value);
    const m = Number(parts.find((part) => part.type === "minute")?.value);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
    return h * 60 + m - 12 * 60;
  } catch {
    return 0;
  }
}

function addDate(ymd: string, n: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, (d || 1) + n)).toISOString().slice(0, 10);
}

export function sunPair(fx: WxForecast | null, date: string, lat: number | null, lon: number | null, zone: string) {
  const day = fx?.days.find((row) => row.date === date);
  const rise = day?.sunrise ? minutesInDay(day.sunrise) : null;
  const set = day?.sunset ? minutesInDay(day.sunset) : null;
  if (rise != null && set != null && set > rise) return { sunriseMin: rise, sunsetMin: set };
  if (lat == null || lon == null) return null;
  return sunMinutes(lat, lon, date, zoneOffsetMin(zone, date));
}

export function sprayHours(fx: WxForecast | null): SprayHour[] {
  if (!fx || (fx.status !== "ok" && fx.status !== "stale")) return [];
  return fx.hours.map((hour) => ({
    at: hour.t,
    tempF: hour.f,
    windMph: hour.gust,
    wetBulbF: hour.wetBulbF,
    rainChancePct: hour.pop,
    rainIn: hour.pin,
    gustMph: hour.gustMph,
  }));
}

function faceHour(hour: number): string {
  if (hour === 0) return "12a";
  if (hour < 12) return `${hour}a`;
  if (hour === 12) return "12p";
  return `${hour - 12}p`;
}

function inches(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "—";
  return `${value.toFixed(2)} in`;
}

function countText(value: number | null): string {
  return value == null ? "—" : value.toLocaleString("en-US");
}

function heatText(value: number | null): string {
  return value == null ? "—" : wholeGdd(value);
}

function dayText(date: string | null): string {
  if (!date) return "—";
  return formatDay(date, Number(date.slice(0, 4)));
}

function rowRain(row: LookRow): string {
  if (row.missing || row.precipIn == null) return "—";
  if (row.precipIn <= 0) return "–";
  return row.precipIn.toFixed(2);
}

function barStyle(row: LookRow, scaleMin: number | null, scaleMax: number | null): { left: string; width: string } | null {
  if (row.missing || row.tminF == null || row.tmaxF == null || scaleMin == null || scaleMax == null) return null;
  const span = scaleMax - scaleMin;
  if (span <= 0) return { left: "46%", width: "8%" };
  const left = Math.max(0, Math.min(92, ((row.tminF - scaleMin) / span) * 100));
  const width = Math.max(8, Math.min(100 - left, ((row.tmaxF - row.tminF) / span) * 100));
  return { left: `${left}%`, width: `${width}%` };
}

function Compare({ label, left, right }: { label: string; left: string; right: string }) {
  return (
    <p>
      <span>{label}</span>
      <b>{left}</b>
      <em>{right}</em>
    </p>
  );
}

function HeatChart({ caught }: { caught: SeasonCatchup }) {
  const width = 320;
  const height = 128;
  const padL = 8;
  const padR = 46;
  const padT = 14;
  const padB = 22;
  const span = Math.max(1, caught.span);
  const max = Math.max(1, ...caught.thisLine.map((point) => point.total), ...caught.lastLine.map((point) => point.total));
  const x = (index: number) => padL + (index / span) * (width - padL - padR);
  const y = (total: number) => padT + (1 - total / max) * (height - padT - padB);
  const path = (line: GddChartPoint[]) => line.map((point, index) => `${index === 0 ? "M" : "L"}${x(point.index).toFixed(1)} ${y(point.total).toFixed(1)}`).join(" ");
  const now = caught.thisLine.at(-1);
  const then = caught.lastLine.at(-1);
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Heat units, ${caught.thisYear} and ${caught.lastYear}`}>
      {caught.ticks.map((tick) => (
        <text key={`${tick.index}-${tick.label}`} x={x(tick.index)} y={height - 4} className="wxp-tick">{tick.label}</text>
      ))}
      {caught.lastLine.length > 1 ? <path d={path(caught.lastLine)} className="wxp-line is-last" /> : null}
      {caught.thisLine.length > 1 ? <path d={path(caught.thisLine)} className="wxp-line is-now" /> : null}
      {then ? <text x={x(then.index) + 4} y={y(then.total) + 12} className="wxp-year">{caught.lastYear}</text> : null}
      {now ? <text x={x(now.index) + 4} y={Math.max(12, y(now.total) - 4)} className="wxp-year is-now">{caught.thisYear}</text> : null}
    </svg>
  );
}
