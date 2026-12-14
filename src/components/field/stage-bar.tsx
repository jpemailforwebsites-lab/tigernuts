import { useState } from "react";
import { DISPLAY_STAGES, displayIndex, fieldStage, matureAdvanceTarget, seasonMarks, seasonViewOp, stageIconSrc, stageLabel, stageScopeLabel, stageSetOp, type DisplayStage } from "@/lib/field/phenology";
import { seasonOf } from "@/lib/field/budget";
import { stageCard } from "@/lib/field/season-plan";
import { BABY_STAGES, blockStageOf, effectiveAge, indexCell, isBaby, nextBaby, prevBaby, replantsTurning, withTurned, type BabyStage } from "@/lib/field/baby-block";
import type { FieldDoc, Op, Varietal } from "@/lib/field/types";
import { HarvestRecord } from "./harvest-record";
import { StageCheckDialog, StageCheckDock } from "./stage-check";
import { t, tx } from "@/i18n/runtime";


function rejected(result: unknown): boolean {
  return !!result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false;
}

function varietalPatch(doc: FieldDoc, varietal: Varietal): Op {
  return { id: crypto.randomUUID(), fieldId: doc.id, type: "varietal.patch", varietal, baseVersion: doc.version };
}

/** Advance or step back the one field stage. Confirm before it moves. A baby block uses its own four stages. */
export function StageBar(props: {
  doc: FieldDoc;
  season: number;
  today: string;
  varietalId?: string | null;
  onCommit?: (op: Op) => unknown;
  onGrow?: () => void;
}) {
  const varietal = props.varietalId ? props.doc.varietals.find((item) => item.id === props.varietalId && !item.deletedAt) ?? null : null;
  const cls = varietal ? effectiveAge(varietal, props.season) : null;
  const baby = varietal && cls && isBaby(cls) ? { varietal, cls } : null;
  const field = fieldStage(props.doc, props.season);
  const babyStage = baby ? blockStageOf(baby.varietal, props.season, field) : null;
  const stage = field;
  const liveStage = baby ? null : (stage ?? "Dormant");
  const at = displayIndex(liveStage);
  const rolled = baby ? null : matureAdvanceTarget(liveStage, props.season);
  const next = baby
    ? (babyStage === "Post" ? "Dormant" : nextBaby(babyStage!))
    : rolled?.stage ?? null;
  const prev = baby ? prevBaby(babyStage!) : at > 0 ? DISPLAY_STAGES[at - 1]! : null;
  const [ask, setAsk] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [card, setCard] = useState<DisplayStage | null>(null);
  const [railOn, setRailOn] = useState(false);

  function commitBaby(target: BabyStage, season: number) {
    if (!props.onCommit || !baby) return;
    const forward = BABY_ORDER(babyStage!) < BABY_ORDER(target) || season > props.season;
    const nextCls = effectiveAge(baby.varietal, season);
    if (!isBaby(nextCls)) {
      const result = props.onCommit(stageSetOp(props.doc, season, "Dormant", new Date().toISOString()));
      if (rejected(result)) {
        setError((result as { reason?: string }).reason || "The stage was not saved.");
        return;
      }
    } else {
      const result = props.onCommit(varietalPatch(props.doc, {
        ...baby.varietal,
        blockStage: { season, stage: target, setAt: new Date().toISOString() },
      }));
      if (rejected(result)) {
        setError((result as { reason?: string }).reason || "The stage was not saved.");
        return;
      }
      if (season !== props.season) props.onCommit(seasonViewOp(props.doc, season));
    }
    setError("");
    setAsk(null);
    if (forward && target === "Grow" && season === props.season) props.onGrow?.();
  }

  function commit(target: DisplayStage) {
    if (!props.onCommit) return;
    const forward = stage == null || displayIndex(target) > displayIndex(stage);
    const result = props.onCommit(stageSetOp(props.doc, props.season, target, new Date().toISOString()));
    if (rejected(result)) {
      setError((result as { reason?: string }).reason || "The stage was not saved.");
      return;
    }
    if (forward && stage === "Harvest" && target === "Post") {
      for (const group of replantsTurning(props.doc, props.season)) {
        const row = props.doc.varietals.find((item) => item.id === group.varietalId);
        if (!row) continue;
        props.onCommit({
          id: crypto.randomUUID(),
          fieldId: props.doc.id,
          type: "paint",
          baseVersion: props.doc.version,
          season: props.season,
          cells: group.indexes.map((index) => {
            const cell = indexCell(props.doc.vinesPerRow, index);
            return { r: cell.r, v: cell.v, state: "live" as const, before: "baby" as const, keepPlanted: true };
          }),
        });
        props.onCommit(varietalPatch(props.doc, withTurned(row, props.season, group.indexes.length)));
      }
    }
    setError("");
    setAsk(null);
    if (forward) setCard(target);
  }

  function commitAt(season: number, target: DisplayStage) {
    if (!props.onCommit) return;
    const result = props.onCommit(stageSetOp(props.doc, season, target, new Date().toISOString()));
    if (rejected(result)) {
      setError((result as { reason?: string }).reason || "The stage was not saved.");
      return;
    }
    setError("");
    setAsk(null);
  }

  const movingForward = ask != null && (baby
    ? (babyStage === "Post" ? ask === "Dormant" : BABY_ORDER(ask) > BABY_ORDER(babyStage!))
    : ((stage === "Post" && ask === "Dormant") || stage == null || displayIndex(ask as DisplayStage) > displayIndex(stage)));
  const shown = stage && !baby ? stageCard(props.doc, props.season, stage) : null;
  const opened = card ? stageCard(props.doc, props.season, card) : null;
  const nextLabel = baby ? askName(next) : next ? stageLabel(next) : "";
  const currentLabel = baby ? babyStage : liveStage ? stageLabel(liveStage) : "";
  const postRoll = !baby && stage === "Post" && next === "Dormant";
  const askSeason = ask === "Dormant" && ((baby && babyStage === "Post") || (!baby && stage === "Post")) ? props.season + 1 : props.season;
  const iconStage = baby ? (babyStage ?? "Dormant") : (liveStage ?? "Dormant");
  const railStages = baby ? BABY_STAGES : DISPLAY_STAGES;

  return (
    <>
    <div className="sp-stage">
      {next ? (
        <div className="sp-next">
          <button type="button" className="sp-stage-line" aria-expanded={railOn} onClick={() => setRailOn((value) => !value)}>
            <img className="sp-stage-ico" alt="" src={stageIconSrc(iconStage)} />
            <span>{baby ? <><em>{babyStage}</em>{` · next ${nextLabel}`}</> : postRoll ? <><em>{t("plan.stage.post")}</em>{` · next ${nextLabel}`}</> : <><em>{tx("Next")}</em>{` ${nextLabel} stage`}</>}</span>
          </button>
          <button type="button" onClick={() => { setError(""); setAsk(next); }}><b>{tx("Advance")}</b></button>
        </div>
      ) : null}
      {railOn ? (
        <div className="pheno-rail" aria-label={tx("Stages")}>
          {(railStages.length <= 4 ? [railStages] : [railStages.slice(0, 5), railStages.slice(5)]).map((row) => (
            <div key={row[0]} className={row.length === 4 ? "pheno-row is-four" : "pheno-row"}>
              {row.map((name) => (
                <div key={name} className={name === iconStage ? "pheno-cell is-now" : "pheno-cell"}>
                  <img src={stageIconSrc(name)} alt="" />
                  <span className="pheno-name">{tx(name)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      ) : null}
      {prev ? (
        <button type="button" className="sp-link" onClick={() => { setError(""); setAsk(prev); }}>{tx("Step back to")} {baby ? prev : stageLabel(prev)}</button>
      ) : null}
      {!baby && stage === "Harvest" ? <HarvestRecord doc={props.doc} season={props.season} today={props.today} onCommit={props.onCommit} /> : null}
      {error ? <p className="note warn">{error}</p> : null}
      {ask ? (
        <div className="scrim is-open" onClick={() => setAsk(null)} role="presentation">
          <div className="dialog" role="alertdialog" aria-label={movingForward ? "Advance stage" : "Step back"} onClick={(event) => event.stopPropagation()}>
            <h2>{movingForward ? `Advance to ${baby ? askName(ask) : stageLabel(ask)}?` : `Step back to ${baby ? ask : stageLabel(ask)}?`}</h2>
            <p>
              {currentLabel ? `This block is ${currentLabel}.` : "This field has no stage yet."}
              {" "}{tx("Plan, Apply, and Data will show")} {baby ? askName(ask) : stageLabel(ask)} {tx("for")} {askSeason}.
              {!baby && ask === "Dormant" && seasonMarks(props.doc).some((item) => item.season < props.season) ? " Earlier seasons stay as they were." : ""}
            </p>
            <div className="dialog-foot">
              <button type="button" className="btn btn-ghost btn-lg" onClick={() => setAsk(null)}>{tx("Back")}</button>
              <button type="button" className="btn btn-primary btn-lg" onClick={() => {
                if (baby && (ask === "Dormant" || ask === "Budbreak" || ask === "Grow" || ask === "Post")) {
                  const season = babyStage === "Post" && ask === "Dormant" ? props.season + 1 : props.season;
                  commitBaby(ask, season);
                } else if (!baby && stage === "Post" && ask === "Dormant") {
                  commitAt(props.season + 1, "Dormant");
                } else commit(ask as DisplayStage);
              }}>{movingForward ? "Advance" : "Step back"}</button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
    {stage && shown ? <StageCheckDock stage={stage} card={shown} /> : null}
    {card && opened ? <StageCheckDialog stage={card} season={props.season} scope={stageScopeLabel(varietal?.name)} card={opened} onClose={() => setCard(null)} /> : null}
    </>
  );
}

function BABY_ORDER(stage: string): number {
  return stage === "Dormant" ? 0 : stage === "Budbreak" ? 1 : stage === "Grow" ? 2 : stage === "Post" ? 3 : -1;
}

function askName(stage: string | null): string {
  return stage === "Post" ? "Post" : stage ?? "";
}

export function chooseSeasonOp(doc: FieldDoc, year: number, today: string): Op {
  const marks = seasonMarks(doc);
  if (marks.some((item) => item.season === year)) return seasonViewOp(doc, year);
  const calendar = seasonOf(today, doc.lat);
  if (marks.length === 0 && year === calendar) return seasonViewOp(doc, year);
  return stageSetOp(doc, year, "Dormant", new Date().toISOString());
}
