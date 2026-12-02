import { useEffect, useState, lazy, Suspense } from "react";
import {
  api,
  occasions,
  weathers,
  type Piece,
  type Outfit,
  type Metrics,
} from "../lib/api";
import { GarmentCard, Pills, CypherDrawer, Timing } from "../components/UI";
import { CloudRain, ThumbsDown, ThumbsUp, Sparkles } from "lucide-react";
const SubgraphView = lazy(() => import("../components/SubgraphView"));
type Request = {
  prompt: string;
  occasion: string;
  weather: string;
  rain: boolean;
  anchorGarmentId: string | null;
};
type Response = {
  outfits: Outfit[];
  cypher: string;
  engineMetrics: Metrics;
  relaxed: string[];
};
const initial: Request = {
  prompt: "rainy autumn coffee date",
  occasion: "date_night",
  weather: "cool",
  rain: true,
  anchorGarmentId: null,
};
function OutfitCard({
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
        <button aria-label="Dislike outfit" onClick={() => setClash(!clash)}>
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
                <option key={a.id + b.id} value={JSON.stringify([a.id, b.id])}>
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
export default function RecommendPage({ pieces }: { pieces: Piece[] }) {
  const [form, set] = useState(initial),
    [used, use] = useState(initial),
    [result, show] = useState<Response>(),
    [busy, wait] = useState(true),
    [msg, say] = useState("");
  async function generate(q: Request, notice = "") {
    wait(true);
    say(notice);
    try {
      show(await api<Response>("outfits/recommend", q));
      use(q);
    } catch (e) {
      say(String(e));
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    void generate(initial);
  }, []);
  async function act(path: string, o: Outfit, extra?: object) {
    wait(true);
    try {
      await api("outfits/" + path, {
        garmentIds: o.garmentIds,
        ...(path === "log"
          ? { occasion: used.occasion, weather: used.weather }
          : extra),
      });
      await generate(
        used,
        path === "log" ? "Wear recorded." : "Preference saved.",
      );
    } catch (e) {
      say(String(e));
      wait(false);
    }
  }
  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Outfit studio</h1>
          <p>Build a look around your plans and your measurements.</p>
        </div>
        <div aria-hidden="true" className="hero-pieces">
          {["harrington", "chinos", "loafers"].map((category) => {
            const piece = pieces.find((p) => p.category === category);
            return (
              piece?.photoUrl && (
                <img key={category} src={piece.photoUrl} alt="" />
              )
            );
          })}
        </div>
      </header>
      <section className="card composer">
        <label htmlFor="prompt">What are you dressing for?</label>
        <input
          id="prompt"
          value={form.prompt}
          onChange={(e) => set({ ...form, prompt: e.target.value })}
        />
        <label>Occasion</label>
        <Pills
          values={occasions}
          selected={[form.occasion]}
          change={(occasion) => set({ ...form, occasion })}
        />
        <label>Weather</label>
        <div className="actions">
          <Pills
            values={weathers}
            selected={[form.weather]}
            change={(weather) => set({ ...form, weather })}
          />
          <button
            aria-pressed={form.rain}
            onClick={() => set({ ...form, rain: !form.rain })}
          >
            <CloudRain size={15} /> Rain
          </button>
        </div>
        <div className="row">
          <label>
            Anchor around a piece
            <select
              value={form.anchorGarmentId ?? ""}
              onChange={(e) =>
                set({ ...form, anchorGarmentId: e.target.value || null })
              }
            >
              <option value="">Any piece</option>
              {pieces.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={busy}
            className="primary"
            onClick={() => generate(form)}
          >
            <Sparkles size={16} />
            {busy ? "Finding outfits…" : "Generate outfits"}
          </button>
        </div>
      </section>
      <p role="status">{msg}</p>
      {result && (
        <>
          <div className="row">
            <h2>Your edit</h2>
            <Timing m={result.engineMetrics} />
          </div>
          {!result.outfits.length && (
            <p>
              {result.relaxed.join(". ") ||
                "No compatible outfits. Try another anchor or check availability."}
            </p>
          )}
          {result.outfits.map((o, i) => (
            <OutfitCard
              key={o.garmentIds.join("|")}
              o={o}
              index={i}
              act={act}
              busy={busy}
            />
          ))}
          <CypherDrawer query={result.cypher} m={result.engineMetrics} />
        </>
      )}
    </>
  );
}
