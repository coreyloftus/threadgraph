import { useState } from "react";
import { Upload } from "lucide-react";
import {
  api,
  type Piece,
  type Metrics,
  slots,
  colors,
  hex,
  weathers,
  occasions,
  title,
  measurementNames,
} from "../lib/api";
import { Select, Pills } from "../components/UI";
import MeasurementGuide from "../components/MeasurementGuide";
type Draft = Omit<Piece, "id">;
type Analyzed = Draft & {
  aiMode: string;
  aiError?: string;
  measurementsApproximate: boolean;
  suggestedMeasurementsCm: Partial<Draft>;
};
export default function AddGarmentPage({ reload }: { reload: () => void }) {
  const [g, G] = useState<Draft>(),
    [mode, M] = useState(""),
    [msg, S] = useState(""),
    [busy, B] = useState(false);
  async function analyze(f?: File) {
    if (!f || busy) return;
    B(true);
    S("Analyzing photo…");
    try {
      const data = new FormData();
      data.append("photo", f);
      const {
        aiMode,
        aiError,
        measurementsApproximate,
        suggestedMeasurementsCm,
        ...draft
      } = await api<Analyzed>("garments/analyze", data);
      G({ ...draft, ...suggestedMeasurementsCm });
      M(aiMode);
      S("");
    } catch (e) {
      S(String(e));
    } finally {
      B(false);
    }
  }
  function change(k: keyof Draft, v: unknown) {
    if (!g) return;
    const next = { ...g, [k]: v };
    if (k === "slot") {
      for (const field of Object.keys(measurementNames))
        delete next[field as keyof Draft];
      delete next.euSize;
      delete next.shaftHeight;
    }
    G(next);
  }
  async function save() {
    B(true);
    try {
      const { edges, engineMetrics } = await api<{
        edges: Record<string, number>;
        engineMetrics: Metrics;
      }>("garments", g);
      S(
        "Connected " +
          g?.name +
          " to " +
          edges.connectedGarments +
          " garments via " +
          (edges.layersOver + edges.proportionPairs + edges.pairsWith) +
          " edges in " +
          engineMetrics.elapsedMs.toFixed(1) +
          " ms.",
      );
      G(undefined);
      reload();
    } catch (e) {
      S(String(e));
    } finally {
      B(false);
    }
  }
  return (
    <>
      <header>
        <h1>Add a garment</h1>
        <p>
          Photograph one piece laid flat, then check its details and
          measurements.
        </p>
      </header>
      <label
        className="drop"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void analyze(e.dataTransfer.files[0]);
        }}
      >
        <Upload /> Take a photo or drop an image
        <input
          type="file"
          disabled={busy}
          accept="image/*"
          capture="environment"
          onChange={(e) => analyze(e.target.files?.[0])}
        />
      </label>
      {msg && (
        <p className="card" role="status">
          {msg}
        </p>
      )}
      {g && (
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="row">
            <h2>Review garment</h2>
            <span className="metric">
              {mode === "gemini" ? "Gemini Vision" : "Offline demo mode"}
            </span>
          </div>
          <img className="preview" src={g.photoUrl} alt="Uploaded garment" />
          <div className="filters">
            {(["name", "category", "fabric"] as const).map((k) => (
              <label key={k}>
                {k}
                <input
                  required
                  value={g[k]}
                  onChange={(e) => change(k, e.target.value)}
                />
              </label>
            ))}
            {Object.entries({
              slot: slots,
              fabricWeight: ["light", "mid", "heavy"],
              pattern: ["solid", "striped", "plaid", "textured", "graphic"],
              fit: ["slim", "regular", "relaxed", "oversized", "cropped"],
            }).map(([k, values]) => (
              <Select
                key={k}
                label={k === "fabricWeight" ? "Weight" : k}
                value={String(g[k as keyof Draft])}
                values={values}
                change={(v) => change(k as keyof Draft, v)}
              />
            ))}
            <label>
              Formality (1–5)
              <input
                type="number"
                min="1"
                max="5"
                required
                value={g.formality ?? ""}
                onChange={(e) =>
                  change(
                    "formality",
                    e.target.value ? e.target.valueAsNumber : undefined,
                  )
                }
              />
            </label>
          </div>
          <label>Primary color · {title(g.primaryColor)}</label>
          <div className="pills">
            {colors.map((c, i) => (
              <button
                aria-label={title(c)}
                type="button"
                key={c}
                aria-pressed={g.primaryColor === c}
                onClick={() => change("primaryColor", c)}
              >
                <i style={{ background: hex[i] }} />
              </button>
            ))}
          </div>
          <Select
            label="Secondary color"
            all="None"
            value={g.secondaryColor || ""}
            values={colors}
            change={(v) => change("secondaryColor", v || undefined)}
          />
          <label>
            <input
              type="checkbox"
              checked={g.waterResistant}
              onChange={(e) => change("waterResistant", e.target.checked)}
            />{" "}
            Water resistant
          </label>
          {(["occasions", "weatherBands"] as const).map((k) => (
            <div key={k}>
              <label>{k === "weatherBands" ? "Weather" : "Occasions"}</label>
              <Pills
                values={k === "occasions" ? occasions : weathers}
                selected={g[k]}
                change={(v) => {
                  const selected: string[] = g[k];
                  change(
                    k,
                    selected.includes(v)
                      ? selected.filter((s) => s !== v)
                      : [...selected, v],
                  );
                }}
              />
            </div>
          ))}
          <MeasurementGuide g={g} set={change} />
          <button className="primary" disabled={busy}>
            Save garment
          </button>
        </form>
      )}
    </>
  );
}
