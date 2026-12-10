import LookbookCanvas from "./LookbookCanvas";
import { useState, useEffect, Suspense, lazy } from "react";
import { title, type Outfit } from "../lib/api";
import { localizeCm, useUnit } from "../lib/units";
import { GarmentCard } from "./UI";
import { ThumbsDown, ThumbsUp } from "lucide-react";

const SubgraphView = lazy(() => import("./SubgraphView"));

function translateRelaxed(raw: string, occasion: string, weather: string) {
  switch (raw) {
    case "No compatible available layer":
      return "No clean layer fits over this. You may be cold.";
    case "No compatible available outerwear":
      return "No clean coat fits over this.";
    case "Partial occasion coverage":
      return `Some pieces are a stretch for ${title(occasion)}.`;
    case "Partial weather coverage":
      return `Some pieces are not ideal for ${weather} weather.`;
    default:
      return raw;
  }
}

export default function OutfitCard({
  o,
  index,
  occasion,
  weather,
  status,
  act,
  busy,
}: {
  o: Outfit;
  index: number;
  occasion: string;
  weather: string;
  status?: { worn?: boolean; liked?: boolean };
  act: (path: string, o: Outfit, extra?: object) => void;
  busy: boolean;
}) {
  const [clash, setClash] = useState(false),
    [pair, setPair] = useState("");
  const [unit] = useUnit();

  const totalPieces = o.garments.length;
  const occasionMatches = o.constraints.occasionMatches ?? 0;
  const weatherMatches = o.constraints.weatherMatches ?? 0;
  const highlights: string[] = [];

  if (occasionMatches === totalPieces && totalPieces > 0) {
    highlights.push(`Right for ${title(occasion)}`);
  } else if (occasionMatches > 0) {
    highlights.push(
      `${occasionMatches} of ${totalPieces} pieces suit ${title(occasion)}`,
    );
  }
  if (weatherMatches === totalPieces && totalPieces > 0) {
    highlights.push(`Right for ${weather} weather`);
  }
  if ((o.score.rainBoost ?? 0) > 0) {
    highlights.push("Rain-ready");
  }

  const warnings = o.constraints.relaxed.map((s) =>
    translateRelaxed(s, occasion, weather),
  );

  return (
    <article className="card">
      <div className="row">
        <h2>Outfit {index + 1}</h2>
        {index === 0 && <span className="best-match">Best match</span>}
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
          {(highlights.length > 0 || warnings.length > 0) && (
            <div className="constraints" aria-label="Outfit fit summary">
              {highlights.slice(0, 3).map((s) => (
                <span key={s} className="matched">
                  {s}
                </span>
              ))}
              {warnings.map((s) => (
                <span key={s} className="relaxed">
                  ⚠ {s}
                </span>
              ))}
            </div>
          )}
          <div className="stylist-note">
            <h3>Why it works</h3>
            <p>{localizeCm(o.stylistNote, unit)}</p>
          </div>
          <div className="actions">
            <button
              disabled={busy || !!status?.worn}
              className="primary"
              onClick={() => act("log", o)}
            >
              {status?.worn ? "Worn today ✓" : "Wear this today"}
            </button>
            <button
              aria-label="Like outfit"
              aria-pressed={!!status?.liked}
              disabled={busy}
              onClick={() => act("feedback", o, { verdict: "like" })}
            >
              <ThumbsUp size={16} />
            </button>
            <button
              disabled={busy}
              aria-label="Dislike outfit"
              aria-pressed={clash}
              onClick={() => setClash(!clash)}
            >
              <ThumbsDown size={16} />
            </button>
          </div>
          {status?.worn && (
            <small className="card-feedback">
              Logged. These pieces move down in your picks for a few days.
            </small>
          )}
          {status?.liked && (
            <small className="card-feedback">
              Saved. You will see more like this.
            </small>
          )}
          {clash && (
            <div className="clash-box">
              <label>
                What did not work?
                <select
                  value={pair}
                  onChange={(e) => setPair(e.target.value)}
                >
                  <option value="">The top and bottom together</option>
                  {o.garments.flatMap((a, i) =>
                    o.garments.slice(i + 1).map((b) => (
                      <option
                        key={a.id + b.id}
                        value={JSON.stringify([a.id, b.id])}
                      >
                        {a.name} with {b.name}
                      </option>
                    )),
                  )}
                </select>
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  act("feedback", o, {
                    verdict: "dislike",
                    ...(pair ? { clashPair: JSON.parse(pair) } : {}),
                  })
                }
              >
                Do not pair these again
              </button>
            </div>
          )}
        </div>
      </div>
      <details>
        <summary>See the scores and connections</summary>
        <div className="score-details">
          <div className="row">
            <strong>Score breakdown</strong>
            <span className="metric">{o.score.total.toFixed(1)} points</span>
          </div>
          <div className="bars">
            {Object.entries({
              Vibe: ["vibe", 20],
              Color: ["color", 30],
              "Fit / ease": ["fitEase", 8],
              Proportion: ["proportion", 8],
            } as const).map(([k, [key, max]]) => (
              <label key={k}>
                {k} · {o.score[key].toFixed(1)} of {max}
                <progress value={Math.max(0, o.score[key])} max={max} />
              </label>
            ))}
          </div>
          <div className="constraints" aria-label="All outfit checks">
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
        </div>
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
