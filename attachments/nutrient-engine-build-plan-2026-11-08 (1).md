# One Nutrient Engine: build plan (Nov 8, 2026, Phoenix)
Plan only. No code written by bots. Each phase = one small Heavy order, applied in Build, unpublished, tested, then the next. Fresh Build chat every 12 orders (build-chat-hygiene). Fresh source export before Phase 0.

## The rule being hard-wired
One function computes nutrients. Plan, Apply and Data only display it. No page keeps its own constants, caps or Applied reader.

nutrientPlan(field, scope, season, stage) returns per nutrient:
- uptakeRef: lb/ac and scope lb, with timing (biological reference, never an allowance)
- soil addition (lb): season lb/ac, scope lb, basis (provisional / evidence / user target), evidence state, driver ("Soil says", "Crop says", "Petiole says")
- foliar addition (g): its own season g/ac, scope g, basis and evidence state. Separate budget (Jordin, Nov 8 8:39 PM): a foliar send counts only against foliar, a soil send only against soil
- stageAllocation[9]: per-stage lb, null where unsupported (never coerced to 0)
- applied (season ledger), pending (composer), left, over, stageLeft
Units: Soil budgets in elemental lb, Foliar budgets in elemental g. Each route's applied, left and stage math stays in its own unit. Oxide labels are display conversions only.

## Crop pack (how it scales to new crops)
All numbers live in a versioned crop pack, never in page code: nutrient list, uptake reference + anchors, addition methods with citations, stage rail, units, provenance strings. Grapes is pack #1. A new crop = a new pack + fixtures, zero page changes.

## Phases
P0 Freeze. Golden tests that reproduce today's audited numbers on the TEST field (Plan N 3.31, uptake 3.97, Apply soil 9.9 / foliar 13.2 g, test sends 0.05 lb and 22.7 g, Stock 10 to 9 lb). Proves later changes are deliberate.
P1 One ledger. Single applied reader for all pages: season filter, stored allocation shares, whole-field record counted once (never in full on every varietal), dedupe by record id, unresolved history shown as unknown. Fix Soil log rounding (0.05 must not show 0.1). Bottle "Drawn by Apply" reads the same ledger.
P2 Crop pack + engine. Move grape constants into the pack. Build nutrientPlan(). Delete Apply placeholder caps (30 lb/ac soil N, 40 g/ac foliar N, etc.) and the B/Cu no-test zero.
P3 Apply reads the engine. Allowance = the addition plan in route display units. Nutrients with no established addition show the uptake reference as "reference only", not a fake cap. Pending preview uses the engine. Over is shown before Send (warn, not silent).
P4 Stage pacing (only on rows with a fitting cited schedule; all other rows are season-total only). Stage remaining = season addition minus applied so far minus later-stage reserve (locked Nov 4 rule). Looking previews; Advance stays on Data. Bars = per-stage allocation (rise and fall).
P5 Evidence wiring. Lab, petiole, jar texture, yield enter as typed inputs. A number changes only through a cited method in the pack; otherwise the row says why it did not change. Excess/salinity cut overrides all.
P6 Stock fixes. Custom products save as real (not Sample), quantity on create, Adjust vs Receive cannot double count.
P7 Composer + inline Data logs (order already written Nov 8): multi-product, multi-field acre split, one Send, one deduction.
P8 Regression. Re-run the TEST field script; numbers match the engine on Plan, Apply and Data.

## Acceptance that proves it's wired
- Same field, same scope: Plan's Soil N = Apply Soil N allowance (lb), and Plan's Foliar N = Apply Foliar N allowance (g). A soil send never moves the foliar row and the reverse.
- Changing acres in Field changes every page's totals at once; history keeps its send-time share.
- A whole-field send never shows its full mass on each varietal.
- Prior-season sends never count this season.
- Stage chart sums to the season addition only where the schedule is complete; unsupported stages show a dash.
- A row with no fitting cited schedule shows a season total and no stage allowance; its lash is labeled reference.
- No page imports a nutrient constant directly (code search check).

## Decisions
1. DECIDED Nov 8 8:39 PM: Soil and Foliar are separate budgets, lb and g.
2. DECIDED Nov 8 8:41 PM: where no cited schedule fits (young vines, non-drip, other regions, non-N nutrients, foliar), the row gets a season total only. No stage pacing and no stage-left. The uptake lash still shows as a labeled reference, never as an allowance. A cited schedule (e.g. WSU N thirds for verified established drip context) paces the row only where it fits.
3. Evidence gap: no cited per-acre foliar rates exist in the pack today (the 40 g/ac N etc. are placeholders). Until a cited rate or your own target is entered, a foliar row shows "not set" rather than a made-up cap.
