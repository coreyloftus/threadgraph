import LookbookCanvas from "./LookbookCanvas";
import { useState, useEffect, Suspense, lazy } from "react";
import type { Outfit } from "../lib/api";
import { GarmentCard } from "./UI";
import { ThumbsDown, ThumbsUp } from "lucide-react";
const SubgraphView = lazy(() => import("./SubgraphView"));
export default function OutfitCard({
  o,
  index,
  act,
  busy,
}: {
  o: Outfit;
  index: number;
  act: (path: string, o: Outfit, extra?: object) => void;
  busy: boolean;
}) {
  const [clash, setClash] = useState(false),
    [pair, setPair] = useState("");
  return (
    <article className="card">
      <div className="row">
        <h2>Outfit {String(index + 1).padStart(2, "0")}</h2>
        <span className="metric">{o.score.total.toFixed(1)} pts</span>
      </div>
      <div className="edit-layout">
        <LookbookCanvas o={o} />
        <div className="edit-details">
          <div className="pieces">
            {o.garments.map((g) => (
              <div key={g.id}>
                <GarmentCard g={g} />
              </div>
            ))}
          </div>
          <div className="bars">
            {Object.entries({
              Vibe: ["vibe", 20],
              Color: ["color", 30],
              "Fit / ease": ["fitEase", 8],
              Proportion: ["proportion", 8],
            } as const).map(([k, [key, max]]) => (
              <label key={k}>
                {k} · {o.score[key].toFixed(1)}
                <progress value={Math.max(0, o.score[key])} max={max} />
              </label>
            ))}
          </div>
          <div className="constraints" aria-label="Outfit constraints">
            {o.constraints.matched.map((s) => (
              <span key={s} className="matched">
                {s.replaceAll("_", " ")}
              </span>
            ))}
            {o.constraints.relaxed.map((s) => (
              <span key={s} className="relaxed">
                ⚠ {s}
              </span>
            ))}
          </div>
          <p>{o.stylistNote}</p>
          <div className="actions">
            <button
              disabled={busy}
              className="primary"
              onClick={() => act("log", o)}
            >
              Wear this today
            </button>
            <button
              aria-label="Like outfit"
              disabled={busy}
              onClick={() => act("feedback", o, { verdict: "like" })}
            >
              <ThumbsUp size={16} />
            </button>
            <button
              disabled={busy}
              aria-label="Dislike outfit"
              onClick={() => setClash(!clash)}
            >
              <ThumbsDown size={16} />
            </button>
          </div>
          {clash && (
            <div className="actions">
              <select
                aria-label="Pair that clashes"
                value={pair}
                onChange={(e) => setPair(e.target.value)}
              >
                <option value="">Default top and bottom</option>
                {o.garments.flatMap((a, i) =>
                  o.garments.slice(i + 1).map((b) => (
                    <option
                      key={a.id + b.id}
                      value={JSON.stringify([a.id, b.id])}
                    >
                      {a.name} + {b.name}
                    </option>
                  )),
                )}
              </select>
              <button
                disabled={busy}
                onClick={() =>
                  act("feedback", o, {
                    verdict: "dislike",
                    ...(pair ? { clashPair: JSON.parse(pair) } : {}),
                  })
                }
              >
                Save clash
              </button>
            </div>
          )}
        </div>
      </div>
      <details>
        <summary>Explore outfit connections</summary>
        <GraphOnOpen graph={o.subgraph} />
      </details>
    </article>
  );
}
function GraphOnOpen({ graph }: { graph: Outfit["subgraph"] }) {
  const [el, setEl] = useState<HTMLSpanElement | null>(null),
    [open, set] = useState(false);
  useEffect(() => {
    const d = el?.closest("details");
    const update = () => set(!!d?.open);
    d?.addEventListener("toggle", update);
    update();
    return () => d?.removeEventListener("toggle", update);
  }, [el]);
  return (
    <>
      <span ref={setEl} />
      {open && (
        <Suspense fallback={<p>Loading graph…</p>}>
          <SubgraphView graph={graph} />
        </Suspense>
      )}
    </>
  );
}
