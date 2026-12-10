import { useState } from "react";
import {
  api,
  useData,
  type Piece,
  type Metrics,
  title,
  occasions,
  weathers,
} from "../lib/api";
import {
  capitalize,
  errorText,
  formatCell,
  gapSlotNoun,
  slotLabel,
  weightLabel,
} from "../lib/labels";
import { formatLength, useUnit, type Unit } from "../lib/units";
import { Pills, Timing } from "../components/UI";

type Gap = {
  name: string;
  slot: string;
  primaryColor: string;
  fabricWeight: string;
  explanation: string;
  unlockedOutfits: number;
  filledCells: string[];
  measurements: Record<string, number | undefined>;
};

type Plan = {
  totalDistinctOutfits: number;
  packedGarments: Record<string, Piece[]>;
  outfitsPerGarment: number;
  schedule: {
    day: number;
    occasion: string;
    weather: string;
    garmentIds: string[];
    reason?: string;
  }[];
  uncoveredCells: string[];
};

function gapTitle(g: Gap): string {
  const weight = weightLabel[g.fabricWeight] ?? capitalize(g.fabricWeight);
  const color = title(g.primaryColor);
  const noun = gapSlotNoun[g.slot] ?? title(g.slot);
  return `${weight} ${color} ${noun}`;
}

function gapSizeHint(
  m: Record<string, number | undefined> | undefined,
  unit: Unit,
): string {
  if (!m) return "";
  const flat = [
    m.pitToPitCm && `chest about ${formatLength(m.pitToPitCm, unit)}`,
    m.lengthCm && `length about ${formatLength(m.lengthCm, unit)}`,
    m.waistCm && `waist about ${formatLength(m.waistCm, unit)}`,
    m.riseCm && `rise about ${formatLength(m.riseCm, unit)}`,
  ].filter(Boolean) as string[];
  if (flat.length) {
    return `Size to look for, laid flat: ${flat.join(", ")}.`;
  }
  if (m.euSize) {
    return `Size to look for: EU ${m.euSize}.`;
  }
  return "";
}

export default function InsightsPage() {
  const [unit] = useUnit();
  const gaps = useData<{
      recommendations: Gap[];
      coverage: {
        occasion: string;
        weather: string;
        count: number;
        hole: boolean;
      }[];
      lowDegreeGarments: { id: string; name: string; degree: number }[];
    }>("insights/gaps"),
    stats = useData<{
      nodeCounts: { type: string; count: number }[];
      orphans: { name: string }[];
      engineMetrics: Metrics;
    }>("insights/stats");
  const [form, F] = useState({
      days: 3,
      maxItems: 8,
      occasions: ["casual"],
      weathers: ["cool"],
    }),
    [plan, P] = useState<Plan>(),
    [msg, M] = useState("");

  const packedCount = plan
    ? Object.values(plan.packedGarments).flat().length
    : 0;

  return (
    <>
      <header>
        <h1>Wardrobe insights</h1>
      </header>
      <section className="card">
        <h2>What to buy next</h2>
        {gaps.error && <p role="alert">{gaps.error}</p>}
        {!gaps.error && !gaps.data && (
          <p className="muted">
            Finding the pieces that would unlock the most outfits. This takes a
            few seconds.
          </p>
        )}
        {gaps.data?.recommendations.map((g) => {
          const sizeLine = gapSizeHint(g.measurements, unit);
          return (
            <article className="gap-item" key={g.name}>
              <h3>{gapTitle(g)}</h3>
              <p>
                Unlocks {g.unlockedOutfits} new{" "}
                {g.unlockedOutfits === 1 ? "outfit" : "outfits"}.
                {g.filledCells?.length > 0 && (
                  <>
                    {" "}
                    Gives you something for:{" "}
                    {g.filledCells.map(formatCell).join(", ")}.
                  </>
                )}
              </p>
              {sizeLine && <p className="muted">{sizeLine}</p>}
            </article>
          );
        })}
        {gaps.data && !gaps.data.recommendations.length && (
          <p>Your closet covers the basics. No single piece adds much.</p>
        )}
      </section>

      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          M("Packing…");
          try {
            P(await api<Plan>("insights/capsule", form));
            M("");
          } catch (err) {
            M(errorText(err));
          }
        }}
      >
        <h2>Pack for a trip</h2>
        <div className="filters">
          {(["days", "maxItems"] as const).map((k) => (
            <label key={k}>
              {k === "days" ? "Days away" : "Most pieces to pack"}
              <input
                type="number"
                required
                min={1}
                max={k === "days" ? 60 : 100}
                value={form[k]}
                onChange={(e) => F({ ...form, [k]: Number(e.target.value) })}
              />
            </label>
          ))}
        </div>
        {(["occasions", "weathers"] as const).map((k) => (
          <div key={k}>
            <label>
              {k === "occasions" ? "What will you do?" : "What weather?"}
            </label>
            <Pills
              selected={form[k]}
              values={k === "occasions" ? occasions : weathers}
              change={(v) =>
                F({
                  ...form,
                  [k]: form[k].includes(v)
                    ? form[k].filter((x) => x !== v)
                    : [...form[k], v],
                })
              }
            />
          </div>
        ))}
        <button
          className="primary"
          disabled={
            !form.occasions.length ||
            !form.weathers.length ||
            msg === "Packing…"
          }
        >
          Build my packing list
        </button>
        {msg && <p role="status">{msg}</p>}
        {plan && (
          <>
            <h3>
              Pack {packedCount} {packedCount === 1 ? "piece" : "pieces"} for{" "}
              {plan.totalDistinctOutfits}{" "}
              {plan.totalDistinctOutfits === 1 ? "outfit" : "outfits"}
            </h3>
            {Object.entries(plan.packedGarments)
              .filter(([, v]) => v.length)
              .map(([s, v]) => (
                <p key={s}>
                  <b>{slotLabel[s] ?? title(s)}</b> ·{" "}
                  {v.map((g) => g.name).join(", ")}
                </p>
              ))}
            <h3>Day by day</h3>
            {plan.schedule.map((d) => (
              <p key={d.day}>
                Day {d.day} · {capitalize(title(d.occasion))}, {d.weather}{" "}
                weather
                <br />
                {d.reason ||
                  d.garmentIds
                    .map(
                      (id) =>
                        Object.values(plan.packedGarments)
                          .flat()
                          .find((g) => g.id === id)?.name,
                    )
                    .join(" + ")}
              </p>
            ))}
            {!!plan.uncoveredCells.length && (
              <p className="relaxed inline-banner">
                No outfit for: {plan.uncoveredCells.map(formatCell).join(", ")}.
                Raise the piece limit or see What to buy next.
              </p>
            )}
          </>
        )}
      </form>

      {gaps.data && (
        <section className="card">
          <h2>What you can dress for</h2>
          <p className="muted">
            The number of different outfits you can build. Amber means almost
            nothing to wear.
          </p>
          <div className="tablewrap">
            <table className="heatmap">
              <thead>
                <tr>
                  <th>Occasion</th>
                  {weathers.map((w) => (
                    <th key={w}>{title(w)}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {occasions.map((o) => (
                  <tr key={o}>
                    <th scope="row">{title(o)}</th>
                    {weathers.map((w) => {
                      const cell = gaps.data!.coverage.find(
                        (c) => c.occasion === o && c.weather === w,
                      );
                      return (
                        <td
                          key={w}
                          className={cell?.hole ? "relaxed" : "matched"}
                        >
                          {cell?.count ?? "—"}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Hardest pieces to style</h3>
          <ul className="plain-list">
            {gaps.data.lowDegreeGarments.map((g) => (
              <li key={g.id}>
                {g.name} ·{" "}
                {g.degree
                  ? `goes with ${g.degree} ${g.degree === 1 ? "piece" : "pieces"}`
                  : "goes with nothing yet"}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="card">
        <details>
          <summary>Under the hood · graph stats</summary>
          {stats.error && <p role="alert">{stats.error}</p>}
          {stats.data && (
            <>
              <Timing m={stats.data.engineMetrics} />
              <dl>
                {stats.data.nodeCounts.map((n) => (
                  <div key={n.type}>
                    <dt>{n.type}</dt>
                    <dd>{n.count}</dd>
                  </div>
                ))}
              </dl>
              <h3>Orphan garments</h3>
              <p>
                {stats.data.orphans.map((g) => g.name).join(", ") ||
                  "Every garment has a pairing or layering connection."}
              </p>
            </>
          )}
        </details>
      </section>
    </>
  );
}
