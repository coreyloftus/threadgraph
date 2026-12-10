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
import { errorText, formalityLabel, slotLabel } from "../lib/labels";
import { Select, Pills } from "../components/UI";
import MeasurementGuide from "../components/MeasurementGuide";

type Draft = Omit<Piece, "id">;
type Analyzed = Draft & {
  aiMode: string;
  aiError?: string;
  measurementsApproximate: boolean;
  suggestedMeasurementsCm: Partial<Draft>;
};
type SavedSummary = {
  name: string;
  connectedGarments: number;
  links: number;
  elapsedMs: number;
};

const CAMERA_FILENAME_RE = /^(img|image|dsc|pxl|photo)?[\s\d]*$/i;

const blankDraft = (): Draft => ({
  name: "",
  category: "",
  fabric: "",
  slot: "base_top",
  primaryColor: "gray",
  fabricWeight: "mid",
  pattern: "solid",
  fit: "regular",
  formality: 2,
  waterResistant: false,
  styleTags: [],
  occasions: ["casual"],
  weatherBands: ["mild"],
  available: true,
});

export default function AddGarmentPage({
  reload,
  navigate,
}: {
  reload: () => void;
  navigate: (url: string) => void;
}) {
  const [g, G] = useState<Draft>(),
    [mode, M] = useState(""),
    [aiWarning, setAiWarning] = useState(""),
    [msg, S] = useState(""),
    [saved, setSaved] = useState<SavedSummary | null>(null),
    [busy, B] = useState(false);

  async function analyze(f?: File) {
    if (!f || busy) return;
    B(true);
    S("Analyzing photo…");
    setSaved(null);
    setAiWarning("");
    try {
      const data = new FormData();
      data.append("photo", f);
      const {
        aiMode,
        aiError,
        measurementsApproximate: _approx,
        suggestedMeasurementsCm,
        ...draft
      } = await api<Analyzed>("garments/analyze", data);
      const cleanName =
        aiMode !== "gemini" && CAMERA_FILENAME_RE.test(draft.name.trim())
          ? ""
          : draft.name;
      G({ ...draft, ...suggestedMeasurementsCm, name: cleanName });
      M(aiMode);
      setAiWarning(
        aiError
          ? "The AI could not read the photo, so the details are guesses."
          : "",
      );
      S("");
    } catch (e) {
      S(errorText(e));
    } finally {
      B(false);
    }
  }

  function startManual() {
    setSaved(null);
    setAiWarning("");
    S("");
    M("manual");
    G(blankDraft());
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
    if (!g) return;
    B(true);
    S("");
    try {
      const { edges, engineMetrics } = await api<{
        edges: Record<string, number>;
        engineMetrics: Metrics;
      }>("garments", g);
      setSaved({
        name: g.name,
        connectedGarments: edges.connectedGarments,
        links: edges.layersOver + edges.proportionPairs + edges.pairsWith,
        elapsedMs: engineMetrics.elapsedMs,
      });
      setAiWarning("");
      G(undefined);
      reload();
    } catch (e) {
      S(errorText(e));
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
        <Upload /> Take or choose a photo
        <input
          type="file"
          disabled={busy}
          accept="image/*"
          onChange={(e) => analyze(e.target.files?.[0])}
        />
      </label>
      <p className="manual-entry">
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={startManual}
        >
          No photo? Enter the details by hand
        </button>
      </p>
      {msg && (
        <p className="card" role="status">
          {msg}
        </p>
      )}
      {saved && (
        <section className="card success-card" role="status">
          <p>
            <strong>
              Added {saved.name}. It goes with {saved.connectedGarments}{" "}
              {saved.connectedGarments === 1 ? "piece" : "pieces"} in your
              closet.
            </strong>
          </p>
          <p>
            <a
              href="/closet"
              className="text-link"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey) return;
                e.preventDefault();
                navigate("/closet");
              }}
            >
              See your closet
            </a>
          </p>
          <p className="mono">
            {saved.links} graph links · {saved.elapsedMs.toFixed(1)} ms
          </p>
        </section>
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
            {mode !== "manual" && (
              <span
                className="metric"
                title={mode === "gemini" ? "Gemini Vision" : "Offline demo mode"}
              >
                {mode === "gemini"
                  ? "Filled in by AI. Check each field."
                  : "Filled in from the file name. Check each field."}
              </span>
            )}
          </div>
          {aiWarning && (
            <p className="relaxed inline-banner" role="status">
              {aiWarning}
            </p>
          )}
          {g.photoUrl && (
            <img className="preview" src={g.photoUrl} alt="Uploaded garment" />
          )}

          <fieldset className="form-group">
            <legend>The basics</legend>
            <div className="filters">
              <label>
                Name
                <input
                  required
                  placeholder="For example: navy merino crewneck"
                  value={g.name}
                  onChange={(e) => change("name", e.target.value)}
                />
              </label>
              <Select
                label="Type"
                value={g.slot}
                values={slots}
                labels={slotLabel}
                change={(v) => change("slot", v)}
              />
              <label>
                Kind (for example t-shirt, chinos)
                <input
                  required
                  placeholder="t-shirt, chinos, sneakers"
                  value={g.category}
                  onChange={(e) => change("category", e.target.value)}
                />
              </label>
            </div>
            <label>Primary color · {title(g.primaryColor)}</label>
            <div className="pills color-pills">
              {colors.map((c, i) => (
                <button
                  aria-label={title(c)}
                  title={title(c)}
                  className="swatch-pill"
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
          </fieldset>

          <fieldset className="form-group">
            <legend>When you wear it</legend>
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
            <div className="filters">
              <Select
                label="Formality"
                value={String(g.formality ?? 2)}
                values={["1", "2", "3", "4", "5"]}
                labels={formalityLabel}
                change={(v) => change("formality", Number(v))}
              />
            </div>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={g.waterResistant}
                onChange={(e) => change("waterResistant", e.target.checked)}
              />{" "}
              Water resistant
            </label>
          </fieldset>

          <fieldset className="form-group">
            <legend>Fabric and fit</legend>
            <div className="filters">
              <label>
                Fabric
                <input
                  required
                  placeholder="cotton, wool, denim"
                  value={g.fabric}
                  onChange={(e) => change("fabric", e.target.value)}
                />
              </label>
              <Select
                label="Fabric weight"
                value={g.fabricWeight}
                values={["light", "mid", "heavy"]}
                change={(v) => change("fabricWeight", v)}
              />
              <Select
                label="Pattern"
                value={g.pattern}
                values={["solid", "striped", "plaid", "textured", "graphic"]}
                change={(v) => change("pattern", v)}
              />
              <Select
                label="Fit"
                value={g.fit}
                values={["slim", "regular", "relaxed", "oversized", "cropped"]}
                change={(v) => change("fit", v)}
              />
            </div>
            <MeasurementGuide g={g} set={change} />
          </fieldset>

          <button className="primary" disabled={busy}>
            Save garment
          </button>
        </form>
      )}
    </>
  );
}
