import { useEffect, useState } from "react";
import {
  api,
  occasions,
  weathers,
  type Piece,
  type Outfit,
  type Metrics,
} from "../lib/api";
import { Pills, CypherDrawer, Timing } from "../components/UI";
import { CloudRain, Sparkles } from "lucide-react";
import OutfitCard from "../components/OutfitCard";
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
