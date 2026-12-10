import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Download,
  FolderOpen,
  ImagePlus,
  Recycle,
  ShoppingBag,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api, title, type Graph } from "../lib/api";
import { errorText, formatCell, slotLabel } from "../lib/labels";
import { formatLength, localizeCm, useUnit } from "../lib/units";

const SubgraphView = lazy(() => import("../components/SubgraphView"));

type SizeOption = {
  label: string;
  pitToPitCm?: number;
  lengthCm?: number;
  sleeveCm?: number;
  waistCm?: number;
  riseCm?: number;
  hemOpeningCm?: number;
  euSize?: number;
};

type ShopGarment = {
  name: string;
  slot: string;
  category: string;
  primaryColor: string;
  fabric: string;
  fabricWeight: string;
  pattern: string;
  fit: string;
  formality: number;
  waterResistant: boolean;
  styleTags: string[];
  occasions: string[];
  weatherBands: string[];
  pitToPitCm?: number;
  lengthCm?: number;
  sleeveCm?: number;
  waistCm?: number;
  riseCm?: number;
  hemOpeningCm?: number;
  inseamCm?: number;
  euSize?: number;
  available: boolean;
};

type ShopItem = {
  id: string;
  brand: string;
  price: string;
  pitch: string;
  slider?: {
    field: "pitToPitCm" | "waistCm";
    label: string;
    min: number;
    max: number;
    step: number;
  };
  sizes: SizeOption[];
  garment: ShopGarment;
};

type LayerMatch = {
  id: string;
  name: string;
  slot: string;
  direction: "over" | "under";
  chestEaseCm: number;
  lengthDeltaCm: number | null;
  reason: string;
};

type BlockedLayer = {
  id: string;
  name: string;
  slot: string;
  direction: "over" | "under";
  actualEaseCm: number | null;
  minEaseCm: number;
  maxEaseCm: number;
  shortfallCm: number | null;
  reason: string;
};

type BuyAdvice = {
  confidence: number;
  verdict:
    | "Strong buy"
    | "Good fit"
    | "Borderline"
    | "Skip — redundant"
    | "Skip — fit risk";
  missingPiece: boolean;
  reasons: string[];
  cautions: string[];
};

type TryOnResult = {
  garment: ShopGarment;
  summary: {
    unlockedOutfits: number;
    layerMatches: number;
    sweatersFit: number;
    totalSweaters: number;
    totalConnections: number;
    filledCells: string[];
  };
  layers: LayerMatch[];
  blockedLayers: BlockedLayer[];
  closestOwned: { id: string; name: string; similarity: number }[];
  sampleOutfits: { pieces: string[]; occasions: string[]; weathers: string[] }[];
  subgraph: Graph;
  receipt: {
    nodesBefore: number;
    nodesInside: number;
    nodesAfter: number;
    edgesBefore: number;
    edgesAfter: number;
    statements: number;
    engineMs: number;
    wallMs: number;
    vectorSeesVirtual: boolean;
    rolledBack: true;
  };
  buyAdvice?: BuyAdvice;
};

type BorrowedEvaluation = {
  garment: ShopGarment;
  unlockedOutfits: number;
  layerMatches: number;
  sweatersFit: number;
  totalSweaters: number;
  blockedCount: number;
  topBlocked: BlockedLayer[];
  filledCells: string[];
  closestOwned: { id: string; name: string; similarity: number } | null;
  engineMs: number;
};

type BorrowResult = {
  friendName: string;
  totalFriendPieces: number;
  evaluated: BorrowedEvaluation[];
  myStoreUnchanged: true;
  friendStoreUnchanged: true;
  nodesBefore: number;
  nodesAfter: number;
  edgesBefore: number;
  edgesAfter: number;
  totalWallMs: number;
};

type DeclutterCandidate = {
  id: string;
  name: string;
  slot: string;
  primaryColor: string;
  fabric: string;
  wearCount: number;
  connections: number;
  outfitsAffected: number;
  brokenCells: string[];
  overlapWith: { id: string; name: string; similarity: number } | null;
  sellConfidence: number;
  verdict:
    | "Top sell / donate candidate"
    | "Safe to let go"
    | "Keep — load-bearing";
  reasons: string[];
};

type DeclutterResult = {
  candidates: DeclutterCandidate[];
  totalGarments: number;
  totalOutfits: number;
  engineMs: number;
};

type RemoveSimulation = {
  garmentId: string;
  garmentName: string;
  outfitsBefore: number;
  outfitsAfter: number;
  outfitsLost: number;
  brokenCells: string[];
  safeToSell: boolean;
  receipt: {
    nodesBefore: number;
    nodesInside: number;
    nodesAfter: number;
    engineMs: number;
    rolledBack: true;
  };
};

const LISTING_PRESETS = [
  {
    label: "Poshmark linen trousers (gap filler)",
    text: "Poshmark charcoal lightweight pleated linen trousers, 16.5 in flat waist, 12 in rise, hot summer work and date night",
  },
  {
    label: "Depop olive waxed jacket (overlap check)",
    text: "Depop vintage olive waxed cotton chore jacket, 23.8 in pit-to-pit, 28 in length, cool rain casual and date night",
  },
  {
    label: "Depop slim navy blazer (fit risk)",
    text: "Depop slim navy wool blazer, 22.4 in pit-to-pit, 28 in length, cool work and date night",
  },
];

export default function FittingRoomPage({
  reload,
  navigate,
}: {
  reload: () => void;
  navigate: (url: string) => void;
}) {
  const [mode, setMode] = useState<"shop" | "borrow" | "declutter">("shop");
  const [unit, setUnit] = useUnit();
  const [rack, setRack] = useState<ShopItem[]>([]);
  const [activeId, setActiveId] = useState("");
  const [draft, setDraft] = useState<ShopGarment | null>(null);
  const [sizeLabel, setSizeLabel] = useState("");
  const [result, setResult] = useState<TryOnResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [buying, setBuying] = useState(false);
  const [notice, setNotice] = useState("");
  const [addedName, setAddedName] = useState("");

  // Poshmark / Depop listing checker
  const [listingText, setListingText] = useState("");
  const [listingPhoto, setListingPhoto] = useState<File | null>(null);
  const [listingPhotoUrl, setListingPhotoUrl] = useState<string | null>(null);
  const [evaluating, setEvaluating] = useState(false);

  // Borrow a closet (.rl)
  const [borrow, setBorrow] = useState<BorrowResult | null>(null);
  const [borrowing, setBorrowing] = useState(false);

  // Sell / Donate (Declutter)
  const [declutter, setDeclutter] = useState<DeclutterResult | null>(null);
  const [decluttering, setDecluttering] = useState(false);
  const [sims, setSims] = useState<Record<string, RemoveSimulation>>({});
  const [simBusy, setSimBusy] = useState<string>("");

  const reqId = useRef(0);

  useEffect(() => {
    let live = true;
    api<{ items: ShopItem[] }>("try-on/rack")
      .then((res) => {
        if (!live || !res.items.length) return;
        setRack(res.items);
        const first = res.items[0];
        setActiveId(first.id);
        setSizeLabel(first.sizes[0]?.label ?? "");
        setDraft(first.garment);
      })
      .catch((e) => live && setNotice(errorText(e)));
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    if (!draft) return;
    const myReq = ++reqId.current;
    const timer = window.setTimeout(async () => {
      setBusy(true);
      try {
        const res = await api<TryOnResult>("try-on", draft);
        if (myReq === reqId.current) {
          setResult(res);
          setNotice("");
        }
      } catch (e) {
        if (myReq === reqId.current) setNotice(errorText(e));
      } finally {
        if (myReq === reqId.current) setBusy(false);
      }
    }, 85);
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (mode !== "declutter" || declutter || decluttering) return;
    setDecluttering(true);
    api<DeclutterResult>("declutter")
      .then((res) => setDeclutter(res))
      .catch((e) => setNotice(errorText(e)))
      .finally(() => setDecluttering(false));
  }, [mode, declutter, decluttering]);

  useEffect(() => {
    if (!listingPhoto) {
      setListingPhotoUrl(null);
      return;
    }
    const url = URL.createObjectURL(listingPhoto);
    setListingPhotoUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [listingPhoto]);

  const activeItem = rack.find((x) => x.id === activeId);

  function pickRackItem(item: ShopItem) {
    setActiveId(item.id);
    setSizeLabel(item.sizes[0]?.label ?? "");
    setDraft(item.garment);
    setAddedName("");
    setMode("shop");
  }

  function pickSize(size: SizeOption) {
    if (!draft) return;
    setSizeLabel(size.label);
    const { label: _l, ...dims } = size;
    setDraft({ ...draft, ...dims });
  }

  async function evaluateFind(overrideText?: string) {
    const desc = (overrideText ?? listingText).trim();
    if (!desc && !listingPhoto) return;
    setEvaluating(true);
    setNotice("");
    setAddedName("");
    try {
      let payload: FormData | { description: string };
      if (listingPhoto) {
        const fd = new FormData();
        fd.append("photo", listingPhoto);
        if (desc) fd.append("description", desc);
        payload = fd;
      } else {
        payload = { description: desc };
      }
      const res = await api<{
        buyAdvice: BuyAdvice;
        tryOn: TryOnResult;
      }>("try-on/evaluate", payload);
      setActiveId("");
      setSizeLabel("Listing");
      setDraft(res.tryOn.garment);
      setResult({ ...res.tryOn, buyAdvice: res.buyAdvice });
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setEvaluating(false);
    }
  }

  async function buyPiece() {
    if (!draft) return;
    setBuying(true);
    setNotice("");
    try {
      await api("garments", draft);
      setAddedName(draft.name);
      setDeclutter(null);
      reload();
      setNotice(`Added ${draft.name} to your closet.`);
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBuying(false);
    }
  }

  async function openSamCloset() {
    setBorrowing(true);
    setNotice("");
    try {
      setBorrow(await api<BorrowResult>("borrow", { demo: true }));
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBorrowing(false);
    }
  }

  async function uploadFriendCloset(file: File) {
    setBorrowing(true);
    setNotice("");
    try {
      const form = new FormData();
      form.append("file", file);
      setBorrow(await api<BorrowResult>("borrow", form));
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setBorrowing(false);
    }
  }

  function inspectBorrowed(g: ShopGarment) {
    setActiveId("");
    setSizeLabel("Custom");
    setDraft(g);
    setAddedName("");
    setMode("shop");
  }

  async function runRemovalSim(id: string) {
    setSimBusy(id);
    setNotice("");
    try {
      const sim = await api<RemoveSimulation>("declutter/simulate", { id });
      setSims((prev) => ({ ...prev, [id]: sim }));
    } catch (e) {
      setNotice(errorText(e));
    } finally {
      setSimBusy("");
    }
  }

  async function deleteGarment(id: string, name: string) {
    if (!window.confirm(`Remove ${name} from your closet? This cannot be undone.`))
      return;
    try {
      await api("garments/" + id, undefined, "DELETE");
      reload();
      setNotice(`Removed ${name} from your closet.`);
      setDeclutter(null);
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  const slider =
    activeItem?.slider ??
    (draft?.pitToPitCm != null
      ? {
          field: "pitToPitCm" as const,
          label: "Chest width (laid flat)",
          min: 50,
          max: 66,
          step: 0.5,
        }
      : draft?.waistCm != null
        ? {
            field: "waistCm" as const,
            label: "Waist (laid flat)",
            min: 36,
            max: 48,
            step: 0.5,
          }
        : undefined);

  const sliderVal =
    slider && draft ? (draft[slider.field] ?? slider.min) : undefined;

  const advice = result?.buyAdvice;

  return (
    <>
      <header className="studio-head">
        <div>
          <h1>Fitting room</h1>
          <p>
            Test a Poshmark/Depop find, borrow a friend&apos;s{" "}
            <code>.rl</code> closet, or see what to sell — all via rolled-back
            Relate transactions.
          </p>
        </div>
        <div className="unit-toggle" role="group" aria-label="Units">
          <button aria-pressed={unit === "in"} onClick={() => setUnit("in")}>
            in
          </button>
          <button aria-pressed={unit === "cm"} onClick={() => setUnit("cm")}>
            cm
          </button>
        </div>
      </header>

      <div className="mode-switch" role="tablist">
        <button
          role="tab"
          aria-selected={mode === "shop"}
          aria-pressed={mode === "shop"}
          onClick={() => setMode("shop")}
        >
          <ShoppingBag size={16} />
          Check a find
        </button>
        <button
          role="tab"
          aria-selected={mode === "borrow"}
          aria-pressed={mode === "borrow"}
          onClick={() => setMode("borrow")}
        >
          <FolderOpen size={16} />
          Borrow a closet (.rl)
        </button>
        <button
          role="tab"
          aria-selected={mode === "declutter"}
          aria-pressed={mode === "declutter"}
          onClick={() => setMode("declutter")}
        >
          <Recycle size={16} />
          Sell / donate
        </button>
      </div>

      {notice && (
        <p role="status" className="toast">
          {notice}
        </p>
      )}

      {mode === "shop" && (
        <>
          <section
            className="card listing-checker"
            onPaste={(e) => {
              const file = Array.from(e.clipboardData.files).find((f) =>
                f.type.startsWith("image/"),
              );
              if (file) setListingPhoto(file);
            }}
          >
            <div className="row">
              <h2>Check a Poshmark, Depop, or store find</h2>
              <small className="muted">
                Describe it or drop/paste a screenshot — get a graph-backed Buy
                Confidence score.
              </small>
            </div>
            <div className="listing-input-row">
              <textarea
                rows={2}
                aria-label="Describe a marketplace find"
                placeholder='e.g. "Depop vintage olive jacket, 23.5 in pit-to-pit, 27 in length, cool rain casual"'
                value={listingText}
                onChange={(e) => setListingText(e.target.value)}
              />
              <div className="listing-actions">
                <label className="btn-like">
                  <ImagePlus size={16} />
                  {listingPhoto ? "Change image" : "Upload screenshot"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (f) setListingPhoto(f);
                    }}
                  />
                </label>
                <button
                  className="primary"
                  disabled={evaluating || (!listingText.trim() && !listingPhoto)}
                  onClick={() => void evaluateFind()}
                >
                  <Sparkles size={16} />
                  {evaluating ? "Checking graph…" : "Should I buy this?"}
                </button>
              </div>
            </div>
            {listingPhotoUrl && (
              <div className="listing-preview">
                <img src={listingPhotoUrl} alt="Uploaded listing preview" />
                <button
                  onClick={() => setListingPhoto(null)}
                  className="text-link"
                >
                  Remove screenshot
                </button>
              </div>
            )}
            <div className="pills">
              {LISTING_PRESETS.map((p) => (
                <button
                  key={p.label}
                  disabled={evaluating}
                  onClick={() => {
                    setListingText(p.text);
                    void evaluateFind(p.text);
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>

          {advice && draft && (
            <section
              className={
                "card buy-verdict " +
                (advice.verdict.startsWith("Skip")
                  ? "verdict-skip"
                  : advice.verdict === "Strong buy"
                    ? "verdict-strong"
                    : "verdict-mid")
              }
            >
              <div className="verdict-head">
                <div>
                  <small className="mono">
                    BUY CONFIDENCE · ROLLED-BACK RELATE VERDICT
                  </small>
                  <h2>
                    {advice.verdict}
                    {advice.missingPiece ? " · Missing piece" : ""}
                  </h2>
                </div>
                <div className="confidence-ring">
                  <strong>{advice.confidence}%</strong>
                  <span>confidence</span>
                </div>
              </div>
              <div className="verdict-lists">
                {advice.reasons.length > 0 && (
                  <ul>
                    {advice.reasons.map((r) => (
                      <li key={r}>✓ {localizeCm(r, unit)}</li>
                    ))}
                  </ul>
                )}
                {advice.cautions.length > 0 && (
                  <ul className="cautions">
                    {advice.cautions.map((c) => (
                      <li key={c}>⚠ {localizeCm(c, unit)}</li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}

          <section className="card">
            <div className="row">
              <h2>Or pick from the shop rack</h2>
              <small className="muted">
                Change size to watch edges snap on/off live.
              </small>
            </div>
            <div className="rack-grid">
              {rack.map((item) => (
                <button
                  key={item.id}
                  className={
                    "rack-card" + (item.id === activeId ? " active" : "")
                  }
                  aria-pressed={item.id === activeId}
                  onClick={() => pickRackItem(item)}
                >
                  <small className="muted">
                    {slotLabel[item.garment.slot] ?? title(item.garment.slot)} ·{" "}
                    {item.brand}
                  </small>
                  <strong>{item.garment.name}</strong>
                  <span className="rack-price">{item.price}</span>
                </button>
              ))}
            </div>
          </section>

          {draft && (
            <section className="card fitting-controls">
              <div className="row">
                <div>
                  <h2>{draft.name}</h2>
                  <p className="muted">
                    {activeItem?.pitch ??
                      `${slotLabel[draft.slot] ?? draft.slot} · ${draft.fabric} · ${title(draft.primaryColor)}`}
                  </p>
                </div>
                <div className="actions">
                  <button
                    className="primary"
                    disabled={buying}
                    onClick={buyPiece}
                  >
                    <CheckCircle2 size={16} />
                    {buying ? "Adding…" : "Buy & add to closet"}
                  </button>
                </div>
              </div>

              {addedName === draft.name && (
                <p className="card-feedback">
                  Committed to your Relate store.{" "}
                  <a
                    href="/closet"
                    className="text-link"
                    onClick={(e) => {
                      e.preventDefault();
                      navigate("/closet");
                    }}
                  >
                    View in your closet
                  </a>
                </p>
              )}

              {activeItem && activeItem.sizes.length > 0 && (
                <div>
                  <label>Size</label>
                  <div className="pills">
                    {activeItem.sizes.map((s) => {
                      const dim =
                        s.pitToPitCm != null
                          ? formatLength(s.pitToPitCm, unit)
                          : s.waistCm != null
                            ? formatLength(s.waistCm, unit)
                            : s.euSize != null
                              ? `EU ${s.euSize}`
                              : "";
                      return (
                        <button
                          key={s.label}
                          aria-pressed={sizeLabel === s.label}
                          onClick={() => pickSize(s)}
                        >
                          {s.label}
                          {dim ? ` · ${dim}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {slider && sliderVal != null && (
                <div className="slider-box">
                  <div className="row">
                    <label htmlFor="fit-slider">{slider.label}</label>
                    <strong className="mono">
                      {formatLength(sliderVal, unit)} ({sliderVal.toFixed(1)}{" "}
                      cm)
                    </strong>
                  </div>
                  <input
                    id="fit-slider"
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    step={slider.step}
                    value={sliderVal}
                    onChange={(e) => {
                      const next = Number(e.target.value);
                      setSizeLabel("Custom");
                      setDraft({ ...draft, [slider.field]: next });
                    }}
                  />
                  <div className="slider-ticks mono">
                    <span>{formatLength(slider.min, unit)}</span>
                    <span>
                      {busy
                        ? "Running rolled-back Relate transaction…"
                        : result
                          ? `Relate · ${result.receipt.engineMs.toFixed(1)} ms (rolled back)`
                          : ""}
                    </span>
                    <span>{formatLength(slider.max, unit)}</span>
                  </div>
                </div>
              )}
            </section>
          )}

          {result && (
            <>
              <section className="kpi-grid" aria-label="What-if impact">
                <div className="kpi-card highlight">
                  <small>Outfits unlocked</small>
                  <strong>{result.summary.unlockedOutfits}</strong>
                  <span>
                    {result.summary.filledCells.length
                      ? `Closes ${result.summary.filledCells.length} closet ${result.summary.filledCells.length === 1 ? "gap" : "gaps"}`
                      : `Across ${result.summary.totalConnections} connected pieces`}
                  </span>
                </div>

                <div className="kpi-card">
                  <small>
                    {result.garment.slot === "outerwear"
                      ? "Sweaters it fits over"
                      : "Layering matches"}
                  </small>
                  <strong>
                    {result.garment.slot === "outerwear"
                      ? `${result.summary.sweatersFit} of ${result.summary.totalSweaters}`
                      : result.summary.layerMatches}
                  </strong>
                  <span>
                    {result.summary.layerMatches} total measured{" "}
                    <code>LAYERS_OVER</code>{" "}
                    {result.summary.layerMatches === 1 ? "edge" : "edges"}
                  </span>
                </div>

                <div className="kpi-card">
                  <small>Closest piece you own</small>
                  <strong>
                    {result.closestOwned[0]
                      ? `${Math.round(result.closestOwned[0].similarity * 100)}%`
                      : "New"}
                  </strong>
                  <span>
                    {result.closestOwned[0]
                      ? `${result.closestOwned[0].name} (Relate vector index)`
                      : "Nothing similar in this slot"}
                  </span>
                </div>

                <div className="kpi-card">
                  <small>Relate transaction</small>
                  <strong>{result.receipt.engineMs.toFixed(0)} ms</strong>
                  <span>
                    Nodes {result.receipt.nodesBefore} →{" "}
                    {result.receipt.nodesInside} → {result.receipt.nodesAfter}{" "}
                    (rolled back)
                  </span>
                </div>
              </section>

              <section className="fit-columns">
                <article className="card">
                  <h2>Fits cleanly ({result.layers.length})</h2>
                  {!result.layers.length ? (
                    <p className="muted">
                      {result.garment.slot === "bottom" ||
                      result.garment.slot === "footwear"
                        ? "Bottoms and shoes connect through proportion and style pairings below."
                        : "Too narrow to layer cleanly over your closet pieces. Try sizing up."}
                    </p>
                  ) : (
                    <ul className="fit-list">
                      {result.layers.map((l) => (
                        <li key={l.direction + l.id} className="fit-ok">
                          <div>
                            <strong>{l.name}</strong>
                            <small className="muted">
                              {l.direction === "over"
                                ? "Layers over"
                                : "Layers under"}{" "}
                              · {slotLabel[l.slot] ?? l.slot}
                            </small>
                          </div>
                          <span className="matched">
                            +{formatLength(l.chestEaseCm, unit)} ease
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </article>

                <article className="card">
                  <h2>
                    Too tight or blocked ({result.blockedLayers.length})
                  </h2>
                  {!result.blockedLayers.length ? (
                    <p className="muted">
                      {result.garment.slot === "bottom" ||
                      result.garment.slot === "footwear"
                        ? "No layering conflicts for this slot."
                        : "Clears every compatible piece in your closet!"}
                    </p>
                  ) : (
                    <ul className="fit-list">
                      {result.blockedLayers.map((b) => (
                        <li key={b.direction + b.id} className="fit-blocked">
                          <div>
                            <strong>{b.name}</strong>
                            <small className="muted">
                              {localizeCm(b.reason, unit)}
                            </small>
                          </div>
                          {b.shortfallCm != null && (
                            <span className="relaxed">
                              Needs +{formatLength(b.shortfallCm, unit)}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </article>
              </section>

              {result.summary.filledCells.length > 0 && (
                <section className="card">
                  <h2>New occasions &amp; weather unlocked</h2>
                  <div className="constraints">
                    {result.summary.filledCells.map((cell) => (
                      <span key={cell} className="matched">
                        {formatCell(cell)}
                      </span>
                    ))}
                  </div>
                </section>
              )}

              {result.sampleOutfits.length > 0 && (
                <section className="card">
                  <h2>Sample outfits this unlocks</h2>
                  <ul className="sample-list">
                    {result.sampleOutfits.map((o, i) => (
                      <li key={i}>
                        <strong>Outfit {i + 1}:</strong> {o.pieces.join(" + ")}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="card">
                <div className="row">
                  <h2>Speculative graph preview</h2>
                  <span className="metric">
                    {result.subgraph.nodes.length} nodes ·{" "}
                    {result.subgraph.edges.length} edges
                  </span>
                </div>
                <p className="muted">
                  Live connections computed inside the rolled-back Relate
                  transaction. Drag the slider above to watch edges snap on and
                  off.
                </p>
                <Suspense fallback={<p>Loading graph…</p>}>
                  <SubgraphView graph={result.subgraph} />
                </Suspense>

                <details className="raw-data">
                  <summary>
                    Under the hood · Relate rollback receipt (
                    {result.receipt.statements} Cypher statements ·{" "}
                    {result.receipt.engineMs.toFixed(1)} ms)
                  </summary>
                  <p className="mono">
                    BEGIN → INSERT :Garment + synthesized edges →{" "}
                    {result.receipt.nodesInside} nodes inside tx → vector index
                    sees uncommitted node:{" "}
                    {result.receipt.vectorSeesVirtual ? "yes" : "no"} → ROLLBACK
                    → {result.receipt.nodesAfter} nodes /{" "}
                    {result.receipt.edgesAfter} edges (unchanged) · wall{" "}
                    {result.receipt.wallMs.toFixed(1)} ms · live WAL-following
                    MCP agents never see uncommitted writes.
                  </p>
                </details>
              </section>
            </>
          )}
        </>
      )}

      {mode === "borrow" && (
        <>
          <section className="card">
            <h2>Borrow from a friend&apos;s .rl closet</h2>
            <p className="muted">
              A Relate closet is a single portable <code>.rl</code> file. Open a
              friend&apos;s store read-only alongside yours in one process —
              Threadgraph tests every piece in rolled-back transactions and
              writes zero bytes to either file.
            </p>
            <div className="actions">
              <button
                className="primary"
                disabled={borrowing}
                onClick={openSamCloset}
              >
                <Sparkles size={16} />
                {borrowing
                  ? "Comparing closets…"
                  : "Open Sam's Closet (demo .rl)"}
              </button>
              <label className="btn-like">
                <Upload size={16} />
                Upload a friend&apos;s .rl
                <input
                  type="file"
                  accept=".rl"
                  disabled={borrowing}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    if (f) void uploadFriendCloset(f);
                  }}
                />
              </label>
              <a
                className="btn-like"
                href="/api/closet.rl"
                download="my-threadgraph-closet.rl"
              >
                <Download size={16} />
                Download my closet (.rl)
              </a>
            </div>
          </section>

          {borrow && (
            <section className="card">
              <div className="row">
                <h2>{borrow.friendName} against your closet</h2>
                <span className="metric">
                  2 Relate stores · {borrow.totalWallMs.toFixed(0)} ms
                </span>
              </div>
              <p className="muted">
                {borrow.totalFriendPieces} borrowed pieces tested · Your store:{" "}
                <strong>
                  unchanged ({borrow.nodesBefore} nodes / {borrow.edgesBefore}{" "}
                  edges)
                </strong>{" "}
                · Friend&apos;s file: <strong>opened read-only</strong>.
              </p>

              <div className="borrow-list">
                {borrow.evaluated.map((item) => (
                  <article className="borrow-row" key={item.garment.name}>
                    <div className="borrow-main">
                      <small className="muted">
                        {slotLabel[item.garment.slot] ?? item.garment.slot} ·{" "}
                        {title(item.garment.primaryColor)} ·{" "}
                        {item.garment.fabric}
                        {item.garment.pitToPitCm != null
                          ? ` · Chest ${formatLength(item.garment.pitToPitCm, unit)}`
                          : item.garment.waistCm != null
                            ? ` · Waist ${formatLength(item.garment.waistCm, unit)}`
                            : item.garment.euSize != null
                              ? ` · EU ${item.garment.euSize}`
                              : ""}
                      </small>
                      <h3>{item.garment.name}</h3>
                      <div className="constraints">
                        <span className="matched">
                          {item.unlockedOutfits} outfits in your closet
                        </span>
                        {item.garment.slot === "outerwear" && (
                          <span
                            className={
                              item.sweatersFit > 0 ? "matched" : "relaxed"
                            }
                          >
                            Fits {item.sweatersFit} of {item.totalSweaters}{" "}
                            sweaters
                          </span>
                        )}
                        {item.filledCells.length > 0 && (
                          <span className="matched">
                            Fills {item.filledCells.length} closet{" "}
                            {item.filledCells.length === 1 ? "gap" : "gaps"}
                          </span>
                        )}
                        {item.closestOwned &&
                          item.closestOwned.similarity >= 0.8 && (
                            <span className="relaxed">
                              Similar to your {item.closestOwned.name} (
                              {Math.round(item.closestOwned.similarity * 100)}%)
                            </span>
                          )}
                      </div>
                      {item.topBlocked.length > 0 && (
                        <small className="muted">
                          Blocked over {item.topBlocked[0].name}:{" "}
                          {localizeCm(item.topBlocked[0].reason, unit)}
                        </small>
                      )}
                    </div>
                    <button onClick={() => inspectBorrowed(item.garment)}>
                      Try on slider
                    </button>
                  </article>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {mode === "declutter" && (
        <section className="card">
          <div className="row">
            <h2>Pieces you could sell or donate</h2>
            {declutter && (
              <span className="metric">
                Relate · {declutter.engineMs.toFixed(0)} ms
              </span>
            )}
          </div>
          <p className="muted">
            Ranked by Relate vector overlap with other pieces you own, zero
            broken weather/occasion coverage, and low wear history. Test any
            piece with a rolled-back <code>DETACH DELETE</code> before you let
            it go.
          </p>

          {decluttering && <p>Analyzing closet overlap in Relate…</p>}

          {declutter && (
            <div className="borrow-list">
              {declutter.candidates.slice(0, 12).map((c) => {
                const sim = sims[c.id];
                return (
                  <article className="borrow-row" key={c.id}>
                    <div className="borrow-main">
                      <small className="muted">
                        {slotLabel[c.slot] ?? c.slot} · {title(c.primaryColor)}{" "}
                        · {c.fabric} · {c.connections} graph links
                      </small>
                      <h3>{c.name}</h3>
                      <div className="constraints">
                        <span
                          className={
                            c.verdict === "Top sell / donate candidate"
                              ? "relaxed"
                              : c.verdict === "Safe to let go"
                                ? "matched"
                                : "matched"
                          }
                        >
                          {c.sellConfidence}% · {c.verdict}
                        </span>
                        {c.overlapWith && (
                          <span className="relaxed">
                            {Math.round(c.overlapWith.similarity * 100)}%
                            overlap with {c.overlapWith.name}
                          </span>
                        )}
                      </div>
                      <ul className="declutter-reasons">
                        {c.reasons.map((r) => (
                          <li key={r}>{r}</li>
                        ))}
                      </ul>
                      {sim && (
                        <div className="sim-receipt mono">
                          Rolled-back Relate DELETE (Nodes{" "}
                          {sim.receipt.nodesBefore} → {sim.receipt.nodesInside}{" "}
                          → {sim.receipt.nodesAfter} in{" "}
                          {sim.receipt.engineMs.toFixed(1)} ms):{" "}
                          <strong>
                            {sim.outfitsBefore} → {sim.outfitsAfter} outfits
                          </strong>{" "}
                          ·{" "}
                          {sim.safeToSell
                            ? "0 coverage gaps broken (safe to sell)"
                            : `Breaks ${sim.brokenCells.map(formatCell).join(", ")}`}
                        </div>
                      )}
                    </div>
                    <div className="declutter-actions">
                      <button
                        disabled={simBusy === c.id}
                        onClick={() => void runRemovalSim(c.id)}
                      >
                        {simBusy === c.id
                          ? "Simulating…"
                          : "Simulate removing"}
                      </button>
                      <button
                        className="danger-btn"
                        onClick={() => void deleteGarment(c.id, c.name)}
                      >
                        <Trash2 size={14} />
                        Sell / remove
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}
    </>
  );
}
