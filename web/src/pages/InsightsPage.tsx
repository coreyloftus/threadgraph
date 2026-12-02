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
import { Pills, Timing } from "../components/UI";
type Gap = {
  name: string;
  slot: string;
  primaryColor: string;
  fabricWeight: string;
  explanation: string;
  unlockedOutfits: number;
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
export default function InsightsPage() {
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
  return (
    <>
      <header>
        <h1>Wardrobe insights</h1>
      </header>
      <section className="card">
        <h2>Wardrobe gaps</h2>
        {gaps.error || (!gaps.data && "Simulating missing pieces…")}
        {gaps.data?.recommendations.map((g) => (
          <article key={g.name}>
            <h3>{g.name}</h3>

            <p>{g.explanation}</p>
          </article>
        ))}
        {gaps.data && !gaps.data.recommendations.length && (
          <p>No simulated addition unlocked more outfits.</p>
        )}
      </section>
      {gaps.data && (
        <section className="card">
          <h2>Occasion × weather coverage</h2>
          <p>
            Counts show distinct outfits. Cells with fewer than two outfits mark
            a gap.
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
          <h3>Least-connected garments</h3>
          <ul>
            {gaps.data.lowDegreeGarments.map((g) => (
              <li key={g.id}>
                {g.name} · {g.degree ? `${g.degree} connections` : "Orphan"}
              </li>
            ))}
          </ul>
        </section>
      )}
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault();
          M("Packing…");
          try {
            P(await api<Plan>("insights/capsule", form));
            M("");
          } catch (err) {
            M(String(err));
          }
        }}
      >
        <h2>Trip capsule</h2>
        <div className="filters">
          {(["days", "maxItems"] as const).map((k) => (
            <label key={k}>
              {k === "days" ? "Days away" : "Item limit"}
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
            <label>{k}</label>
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
          Pack capsule
        </button>
        <p role="status">{msg}</p>
        {plan && (
          <>
            <h3>
              {plan.totalDistinctOutfits} outfits from{" "}
              {Object.values(plan.packedGarments).flat().length} pieces ·{" "}
              {plan.outfitsPerGarment.toFixed(1)}× ratio
            </h3>
            {Object.entries(plan.packedGarments)
              .filter(([, v]) => v.length)
              .map(([s, v]) => (
                <p key={s}>
                  <b>{title(s)}</b> · {v.map((g) => g.name).join(", ")}
                </p>
              ))}
            <h3>Day by day</h3>
            {plan.schedule.map((d) => (
              <p key={d.day}>
                Day {d.day} · {title(d.occasion)} · {d.weather}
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
              <p>Uncovered · {plan.uncoveredCells.join(", ")}</p>
            )}
          </>
        )}
      </form>
      <section className="card">
        <h2>Graph stats</h2>
        {stats.error}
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
            {stats.data.orphans.map((g) => g.name).join(", ") ||
              "Every garment has a pairing or layering connection."}
          </>
        )}
      </section>
    </>
  );
}
