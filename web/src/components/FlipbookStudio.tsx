import { useEffect, useMemo, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  Shuffle,
  Sparkles,
  ThumbsUp,
  Unlock,
} from "lucide-react";
import { api, colors, hex, type Piece } from "../lib/api";
import { errorText } from "../lib/labels";
import { localizeCm, useUnit } from "../lib/units";

type SelectedMap = {
  base_top: string | null;
  mid_layer: string | null;
  outerwear: string | null;
  bottom: string | null;
  footwear: string | null;
  headwear: string | null;
  neckwear: string | null;
};

type FlipbookResponse = {
  selected: SelectedMap;
  compatible: Record<keyof SelectedMap, string[]>;
  counts: Record<keyof SelectedMap, { compatible: number; total: number }>;
  verdict: {
    coordinated: boolean;
    score: number;
    label: string;
    highlights: string[];
    issues: string[];
  };
  engineMetrics: { elapsedMs: number; queries: number };
};

type StyleProp = {
  id: string;
  name: string;
  colorHex: string;
  kind: "cap" | "beanie" | "fedora" | "tie" | "knit_tie";
  isPreview: true;
};

const PREVIEW_HATS: StyleProp[] = [
  { id: "prop:cap-navy", name: "Navy Wool Cap (preview)", colorHex: "#24344c", kind: "cap", isPreview: true },
  { id: "prop:beanie-charcoal", name: "Charcoal Ribbed Beanie (preview)", colorHex: "#3a3d42", kind: "beanie", isPreview: true },
  { id: "prop:fedora-tan", name: "Tan Felt Fedora (preview)", colorHex: "#b8956a", kind: "fedora", isPreview: true },
];

const PREVIEW_TIES: StyleProp[] = [
  { id: "prop:tie-burgundy", name: "Burgundy Silk Tie (preview)", colorHex: "#6f2534", kind: "tie", isPreview: true },
  { id: "prop:tie-navy", name: "Navy Knit Tie (preview)", colorHex: "#1f3047", kind: "knit_tie", isPreview: true },
  { id: "prop:tie-forest", name: "Forest Wool Tie (preview)", colorHex: "#284635", kind: "tie", isPreview: true },
];

function colorHexOf(name?: string) {
  if (!name) return "#6b726c";
  const idx = (colors as readonly string[]).indexOf(name);
  return idx >= 0 ? hex[idx] : "#6b726c";
}

function classifyAccessory(p: Piece): "headwear" | "neckwear" | "belt" {
  const txt = `${p.name} ${p.category}`.toLowerCase();
  if (/\b(hat|cap|beanie|fedora|beret|bucket|visor)\b/.test(txt))
    return "headwear";
  if (/\b(tie|bowtie|bow tie|scarf|bandana|ascot|neck)\b/.test(txt))
    return "neckwear";
  return "belt";
}

function shade(hexColor: string, delta: number) {
  const clean = hexColor.replace("#", "");
  if (clean.length !== 6) return hexColor;
  const num = parseInt(clean, 16);
  const clamp = (v: number) => Math.max(0, Math.min(255, v));
  const r = clamp((num >> 16) + delta);
  const g = clamp(((num >> 8) & 0xff) + delta);
  const b = clamp((num & 0xff) + delta);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

export default function FlipbookStudio({ pieces }: { pieces: Piece[] }) {
  const [unit] = useUnit();
  const [graphOnly, setGraphOnly] = useState(true);
  const [selected, setSelected] = useState<SelectedMap>({
    base_top: null,
    mid_layer: null,
    outerwear: null,
    bottom: null,
    footwear: null,
    headwear: null,
    neckwear: null,
  });
  const [hatProp, setHatProp] = useState<string | null>(null);
  const [tieProp, setTieProp] = useState<string | null>(null);
  const [data, setData] = useState<FlipbookResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [worn, setWorn] = useState(false);
  const [liked, setLiked] = useState(false);

  const available = useMemo(
    () => pieces.filter((p) => p.available),
    [pieces],
  );
  const byId = useMemo(
    () => new Map(available.map((p) => [p.id, p])),
    [available],
  );

  const slots = useMemo(
    () => ({
      base_top: available.filter((p) => p.slot === "base_top"),
      mid_layer: available.filter((p) => p.slot === "mid_layer"),
      outerwear: available.filter((p) => p.slot === "outerwear"),
      bottom: available.filter((p) => p.slot === "bottom"),
      footwear: available.filter((p) => p.slot === "footwear"),
      headwear: available.filter(
        (p) => p.slot === "accessory" && classifyAccessory(p) === "headwear",
      ),
      neckwear: available.filter(
        (p) => p.slot === "accessory" && classifyAccessory(p) === "neckwear",
      ),
    }),
    [available],
  );

  async function sync(next: SelectedMap, shuffle = false) {
    setBusy(true);
    try {
      const res = await api<FlipbookResponse>("outfits/flipbook", {
        selected: next,
        shuffle,
      });
      setData(res);
      setSelected(res.selected);
      setWorn(false);
      setLiked(false);
    } catch (e) {
      setToast(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (available.length && !data) {
      void sync(selected, true);
    }
  }, [available.length]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 3500);
    return () => window.clearTimeout(t);
  }, [toast]);

  function poolFor(key: keyof SelectedMap, allowNone: boolean): (string | null)[] {
    const allIds = slots[key].map((p) => p.id);
    const ids =
      graphOnly && data && data.compatible[key]?.length
        ? data.compatible[key]
        : allIds;
    const unique = [...new Set(ids)];
    return allowNone ? [null, ...unique] : unique;
  }

  function stepSlot(key: keyof SelectedMap, dir: -1 | 1, allowNone: boolean) {
    const pool = poolFor(key, allowNone);
    if (!pool.length) return;
    const cur = selected[key];
    const idx = pool.indexOf(cur);
    const nextIdx =
      idx < 0 ? 0 : (idx + dir + pool.length) % pool.length;
    const nextVal = pool[nextIdx];
    const next = { ...selected, [key]: nextVal };
    if (key === "neckwear" && nextVal) setTieProp(null);
    if (key === "headwear" && nextVal) setHatProp(null);
    setSelected(next);
    void sync(next, false);
  }

  function stepHat(dir: -1 | 1) {
    const realIds = poolFor("headwear", false);
    const items: (string | null)[] = [
      null,
      ...realIds,
      ...PREVIEW_HATS.map((h) => h.id),
    ];
    const cur = selected.headwear ?? hatProp;
    const idx = items.indexOf(cur);
    const nextVal = items[(idx < 0 ? 0 : idx + dir + items.length) % items.length];
    if (!nextVal) {
      setHatProp(null);
      if (selected.headwear) {
        const next = { ...selected, headwear: null };
        setSelected(next);
        void sync(next, false);
      }
    } else if (nextVal.startsWith("prop:")) {
      setHatProp(nextVal);
      if (selected.headwear) {
        const next = { ...selected, headwear: null };
        setSelected(next);
        void sync(next, false);
      }
    } else {
      setHatProp(null);
      const next = { ...selected, headwear: nextVal };
      setSelected(next);
      void sync(next, false);
    }
  }

  function stepNeckwear(dir: -1 | 1) {
    const realIds = poolFor("neckwear", false);
    const items: (string | null)[] = [
      null,
      ...realIds,
      ...PREVIEW_TIES.map((t) => t.id),
    ];
    const cur = selected.neckwear ?? tieProp;
    const idx = items.indexOf(cur);
    const nextVal = items[(idx < 0 ? 0 : idx + dir + items.length) % items.length];
    if (!nextVal) {
      setTieProp(null);
      if (selected.neckwear) {
        const next = { ...selected, neckwear: null };
        setSelected(next);
        void sync(next, false);
      }
    } else if (nextVal.startsWith("prop:")) {
      setTieProp(nextVal);
      if (selected.neckwear) {
        const next = { ...selected, neckwear: null };
        setSelected(next);
        void sync(next, false);
      }
    } else {
      setTieProp(null);
      const next = { ...selected, neckwear: nextVal };
      setSelected(next);
      void sync(next, false);
    }
  }

  const basePiece = selected.base_top ? byId.get(selected.base_top) : undefined;
  const midPiece = selected.mid_layer ? byId.get(selected.mid_layer) : undefined;
  const outerPiece = selected.outerwear ? byId.get(selected.outerwear) : undefined;
  const bottomPiece = selected.bottom ? byId.get(selected.bottom) : undefined;
  const shoePiece = selected.footwear ? byId.get(selected.footwear) : undefined;
  const neckPiece = selected.neckwear ? byId.get(selected.neckwear) : undefined;
  const headPiece = selected.headwear ? byId.get(selected.headwear) : undefined;
  const activeHatProp = hatProp ? PREVIEW_HATS.find((h) => h.id === hatProp) : undefined;
  const activeTieProp = tieProp ? PREVIEW_TIES.find((t) => t.id === tieProp) : undefined;

  const activeGarmentIds = [
    selected.base_top,
    selected.mid_layer,
    selected.outerwear,
    selected.bottom,
    selected.footwear,
    selected.headwear,
    selected.neckwear,
  ].filter((v): v is string => Boolean(v && byId.has(v)));

  async function logWear() {
    if (activeGarmentIds.length < 2) return;
    try {
      await api("outfits/log", {
        garmentIds: activeGarmentIds,
        occasion: "smart_casual",
        weather: "cool",
      });
      setWorn(true);
      setToast("Logged this flipbook look to your wear history.");
    } catch (e) {
      setToast(errorText(e));
    }
  }

  async function likeLook() {
    if (activeGarmentIds.length < 2) return;
    try {
      await api("outfits/feedback", {
        garmentIds: activeGarmentIds,
        verdict: "like",
      });
      setLiked(true);
      setToast("Saved! Relate boosted these pairings in your graph.");
    } catch (e) {
      setToast(errorText(e));
    }
  }

  const baseColor = colorHexOf(basePiece?.primaryColor);
  const midColor = midPiece ? colorHexOf(midPiece.primaryColor) : null;
  const outerColor = outerPiece ? colorHexOf(outerPiece.primaryColor) : null;
  const bottomColor = colorHexOf(bottomPiece?.primaryColor);
  const shoeColor = colorHexOf(shoePiece?.primaryColor);
  const neckColor = neckPiece
    ? colorHexOf(neckPiece.primaryColor)
    : activeTieProp?.colorHex ?? null;
  const hatColor = headPiece
    ? colorHexOf(headPiece.primaryColor)
    : activeHatProp?.colorHex ?? null;

  const isShorts = bottomPiece?.category?.toLowerCase().includes("short");
  const isStripedBase =
    basePiece?.pattern === "striped" ||
    basePiece?.name.toLowerCase().includes("striped");
  const isMockNeck = basePiece?.name.toLowerCase().includes("mock");
  const isCardigan = midPiece?.name.toLowerCase().includes("cardigan");
  const isHoodie = midPiece?.name.toLowerCase().includes("hoodie");
  const isCroppedOuter =
    outerPiece?.fit === "cropped" ||
    outerPiece?.name.toLowerCase().includes("harrington");
  const isTopcoat = outerPiece?.name.toLowerCase().includes("topcoat");
  const isBoot = shoePiece?.name.toLowerCase().includes("boot");
  const isSneaker = shoePiece?.name.toLowerCase().includes("sneaker");

  return (
    <section className="flipbook-wrap">
      {toast && (
        <p role="status" className="toast">
          {toast}
        </p>
      )}

      <div className="card flipbook-bar">
        <div className="row">
          <div>
            <h2>Mix &amp; Match Flipbook</h2>
            <p className="muted">
              Flip each horizontal band — outer arrows swap jackets, inner arrows
              swap shirts — using real clothes from your Relate closet graph.
            </p>
          </div>
          <div className="actions">
            <button
              aria-pressed={graphOnly}
              onClick={() => setGraphOnly(!graphOnly)}
              title="When locked, arrows only cycle pieces Relate verifies fit and harmonize with the rest of the outfit"
            >
              {graphOnly ? <Lock size={15} /> : <Unlock size={15} />}
              {graphOnly ? "Graph-matched only" : "Free mix (all closet)"}
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => void sync(selected, true)}
            >
              <Shuffle size={15} />
              Shuffle coordinated look
            </button>
          </div>
        </div>
      </div>

      <div className="flipbook-layout">
        {/* LEFT: 4-BAND CHILDREN'S FLIPBOOK MANNEQUIN */}
        <div className="card flipbook-stage" aria-label="Interactive outfit flipbook">
          {/* BAND 1: HEAD & HAT */}
          <div className="flip-band band-head">
            <button
              className="flip-arrow"
              aria-label="Previous hat"
              onClick={() => stepHat(-1)}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="band-frame">
              <span className="band-tag">
                HAT · {headPiece?.name ?? activeHatProp?.name ?? "None"}
              </span>
              <svg viewBox="0 0 260 96" className="band-svg" aria-hidden="true">
                {/* Neck & head */}
                <rect x="118" y="68" width="24" height="28" rx="8" fill="#e5c7a8" />
                <ellipse cx="130" cy="48" rx="22" ry="26" fill="#edd2b6" stroke="#c9a888" strokeWidth="1.5" />
                {/* Subtle hair */}
                <path d="M108 42c2-18 42-18 44 0-6-8-14-11-22-11s-16 3-22 11z" fill="#3a332d" />
                {/* Minimal face accents */}
                <circle cx="122" cy="47" r="1.7" fill="#3b332c" />
                <circle cx="138" cy="47" r="1.7" fill="#3b332c" />
                <path d="M125 58q5 3 10 0" stroke="#9e7a60" strokeWidth="1.6" fill="none" strokeLinecap="round" />
                {/* Optional Hat */}
                {hatColor && (
                  activeHatProp?.kind === "fedora" ? (
                    <g>
                      <ellipse cx="130" cy="30" rx="38" ry="7" fill={shade(hatColor, -15)} />
                      <path d="M104 30l6-18q20-6 40 0l6 18z" fill={hatColor} />
                      <rect x="108" y="23" width="44" height="4.5" fill="#2c2520" opacity="0.7" />
                    </g>
                  ) : activeHatProp?.kind === "beanie" ? (
                    <g>
                      <path d="M106 36c0-20 48-20 48 0z" fill={hatColor} />
                      <rect x="104" y="29" width="52" height="9" rx="4" fill={shade(hatColor, 14)} stroke={shade(hatColor, -20)} strokeWidth="1" />
                    </g>
                  ) : (
                    <g>
                      <path d="M107 34c2-17 44-17 46 0z" fill={hatColor} />
                      <path d="M106 34h58q4 0 2 4l-14 2h-46z" fill={shade(hatColor, -18)} />
                    </g>
                  )
                )}
              </svg>
            </div>
            <button
              className="flip-arrow"
              aria-label="Next hat"
              onClick={() => stepHat(1)}
            >
              <ChevronRight size={20} />
            </button>
          </div>

          {/* BAND 2: TORSO — OUTER JACKET ARROWS + INNER SHIRT ARROWS + TIE/SWEATER RAILS */}
          <div className="flip-band band-torso">
            <button
              className="flip-arrow outer-arrow"
              aria-label="Previous jacket or coat"
              title="Change jacket / coat"
              onClick={() => stepSlot("outerwear", -1, true)}
            >
              <ChevronLeft size={20} />
              <span>Coat</span>
            </button>

            <button
              className="flip-arrow inner-arrow"
              aria-label="Previous shirt or top"
              title="Change shirt / top"
              onClick={() => stepSlot("base_top", -1, false)}
            >
              <ChevronLeft size={18} />
              <span>Shirt</span>
            </button>

            <div className="band-frame torso-frame">
              <div className="torso-top-bar">
                <span className="band-tag">
                  COAT · {outerPiece?.name ?? "No jacket"}
                </span>
                <span className="band-tag">
                  SHIRT · {basePiece?.name ?? "None"}
                </span>
              </div>

              <svg viewBox="0 0 260 228" className="band-svg torso-svg" aria-hidden="true">
                {/* Base hands/forearms */}
                <rect x="46" y="168" width="22" height="44" rx="10" fill="#edd2b6" />
                <rect x="192" y="168" width="22" height="44" rx="10" fill="#edd2b6" />

                {/* Base Shirt / Top */}
                <path
                  d="M84 22 L114 14 Q130 24 146 14 L176 22 L206 54 L208 174 L182 174 L176 82 L176 212 L84 212 L84 82 L78 174 L52 174 L54 54 Z"
                  fill={baseColor}
                  stroke={shade(baseColor, -28)}
                  strokeWidth="1.6"
                />
                {isStripedBase && (
                  <g stroke="#24344c" strokeWidth="3.5" opacity="0.72">
                    <line x1="86" y1="54" x2="174" y2="54" />
                    <line x1="86" y1="74" x2="174" y2="74" />
                    <line x1="86" y1="94" x2="174" y2="94" />
                    <line x1="86" y1="114" x2="174" y2="114" />
                    <line x1="86" y1="134" x2="174" y2="134" />
                    <line x1="86" y1="154" x2="174" y2="154" />
                    <line x1="86" y1="174" x2="174" y2="174" />
                    <line x1="86" y1="194" x2="174" y2="194" />
                  </g>
                )}
                {isMockNeck ? (
                  <rect x="114" y="6" width="32" height="16" rx="4" fill={shade(baseColor, 10)} stroke={shade(baseColor, -25)} strokeWidth="1.2" />
                ) : (
                  <path d="M114 14 L128 32 L130 22 L132 32 L146 14" fill="none" stroke={shade(baseColor, -34)} strokeWidth="1.6" />
                )}

                {/* Mid-Layer Sweater / Cardigan / Hoodie */}
                {midColor && (
                  <g>
                    {isCardigan ? (
                      <>
                        <path
                          d="M80 22 L112 16 L124 88 L124 210 L82 210 L82 84 L74 176 L50 176 L52 52 Z"
                          fill={midColor}
                          stroke={shade(midColor, -28)}
                          strokeWidth="1.6"
                        />
                        <path
                          d="M180 22 L148 16 L136 88 L136 210 L178 210 L178 84 L186 176 L210 176 L208 52 Z"
                          fill={midColor}
                          stroke={shade(midColor, -28)}
                          strokeWidth="1.6"
                        />
                      </>
                    ) : (
                      <>
                        <path
                          d="M80 22 L112 14 Q130 34 148 14 L180 22 L209 52 L211 176 L184 176 L178 84 L178 210 L82 210 L82 84 L76 176 L49 176 L51 52 Z"
                          fill={midColor}
                          stroke={shade(midColor, -28)}
                          strokeWidth="1.6"
                        />
                        {isHoodie && (
                          <path d="M104 20 Q130 38 156 20" fill="none" stroke={shade(midColor, -32)} strokeWidth="3" />
                        )}
                      </>
                    )}
                  </g>
                )}

                {/* Neckwear: Real Closet Scarf OR Tie */}
                {neckColor && (
                  neckPiece ? (
                    <g>
                      <path d="M105 16 Q130 36 155 16 L151 32 Q130 48 109 32 Z" fill={neckColor} stroke={shade(neckColor, -25)} strokeWidth="1.2" />
                      <rect x="115" y="34" width="14" height="72" rx="4" fill={neckColor} stroke={shade(neckColor, -22)} strokeWidth="1.2" />
                      <rect x="131" y="32" width="14" height="54" rx="4" fill={shade(neckColor, 10)} stroke={shade(neckColor, -22)} strokeWidth="1.2" />
                    </g>
                  ) : (
                    <g>
                      {/* Tie knot + blade */}
                      <polygon points="124,22 136,22 133,34 127,34" fill={shade(neckColor, -15)} />
                      {activeTieProp?.kind === "knit_tie" ? (
                        <rect x="125.5" y="34" width="9" height="84" rx="1.5" fill={neckColor} stroke={shade(neckColor, -24)} strokeWidth="1" />
                      ) : (
                        <polygon points="127,34 133,34 137,114 130,126 123,114" fill={neckColor} stroke={shade(neckColor, -24)} strokeWidth="1" />
                      )}
                    </g>
                  )
                )}

                {/* Outer Jacket / Coat (open front so inner shirt + sweater + tie stay visible!) */}
                {outerColor && (
                  <g>
                    {/* Left jacket panel + sleeve */}
                    <path
                      d={`M76 20 L110 14 L118 82 L116 ${isCroppedOuter ? 190 : isTopcoat ? 224 : 212} L76 ${isCroppedOuter ? 190 : isTopcoat ? 224 : 212} L76 86 L68 182 L42 182 L46 50 Z`}
                      fill={outerColor}
                      stroke={shade(outerColor, -30)}
                      strokeWidth="1.8"
                    />
                    {/* Right jacket panel + sleeve */}
                    <path
                      d={`M184 20 L150 14 L142 82 L144 ${isCroppedOuter ? 190 : isTopcoat ? 224 : 212} L184 ${isCroppedOuter ? 190 : isTopcoat ? 224 : 212} L184 86 L192 182 L218 182 L214 50 Z`}
                      fill={outerColor}
                      stroke={shade(outerColor, -30)}
                      strokeWidth="1.8"
                    />
                    {/* Lapels */}
                    <polygon points="110,14 96,56 118,82" fill={shade(outerColor, 14)} stroke={shade(outerColor, -25)} strokeWidth="1.2" />
                    <polygon points="150,14 164,56 142,82" fill={shade(outerColor, 14)} stroke={shade(outerColor, -25)} strokeWidth="1.2" />
                    {/* Patch pockets */}
                    <rect x="82" y="138" width="24" height="24" rx="3" fill={shade(outerColor, -10)} opacity="0.55" />
                    <rect x="154" y="138" width="24" height="24" rx="3" fill={shade(outerColor, -10)} opacity="0.55" />
                  </g>
                )}
              </svg>

              {/* Inline mini-steppers for Sweater + Tie/Scarf inside Torso band */}
              <div className="torso-sub-controls">
                <div className="mini-stepper">
                  <button
                    aria-label="Previous sweater or mid-layer"
                    onClick={() => stepSlot("mid_layer", -1, true)}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>
                    <b>Sweater:</b> {midPiece?.name ?? "None"}
                  </span>
                  <button
                    aria-label="Next sweater or mid-layer"
                    onClick={() => stepSlot("mid_layer", 1, true)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
                <div className="mini-stepper">
                  <button
                    aria-label="Previous tie or scarf"
                    onClick={() => stepNeckwear(-1)}
                  >
                    <ChevronLeft size={14} />
                  </button>
                  <span>
                    <b>Tie / Scarf:</b>{" "}
                    {neckPiece?.name ?? activeTieProp?.name ?? "None"}
                  </span>
                  <button
                    aria-label="Next tie or scarf"
                    onClick={() => stepNeckwear(1)}
                  >
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            </div>

            <button
              className="flip-arrow inner-arrow"
              aria-label="Next shirt or top"
              title="Change shirt / top"
              onClick={() => stepSlot("base_top", 1, false)}
            >
              <ChevronRight size={18} />
              <span>Shirt</span>
            </button>

            <button
              className="flip-arrow outer-arrow"
              aria-label="Next jacket or coat"
              title="Change jacket / coat"
              onClick={() => stepSlot("outerwear", 1, true)}
            >
              <ChevronRight size={20} />
              <span>Coat</span>
            </button>
          </div>

          {/* BAND 3: PANTS / BOTTOMS */}
          <div className="flip-band band-legs">
            <button
              className="flip-arrow"
              aria-label="Previous pants"
              onClick={() => stepSlot("bottom", -1, false)}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="band-frame">
              <span className="band-tag">
                PANTS · {bottomPiece?.name ?? "None"}
              </span>
              <svg viewBox="0 0 260 190" className="band-svg" aria-hidden="true">
                {/* Belt line */}
                <rect x="82" y="6" width="96" height="10" rx="2" fill="#4f3524" />
                <rect x="124" y="5" width="12" height="12" rx="2" fill="#c7a96b" />
                {isShorts ? (
                  <g>
                    <path
                      d="M82 16 H178 L184 96 H136 L130 62 L124 96 H76 Z"
                      fill={bottomColor}
                      stroke={shade(bottomColor, -28)}
                      strokeWidth="1.6"
                    />
                    <rect x="86" y="96" width="28" height="84" rx="8" fill="#edd2b6" />
                    <rect x="146" y="96" width="28" height="84" rx="8" fill="#edd2b6" />
                  </g>
                ) : (
                  <path
                    d="M82 16 H178 L182 182 H140 L130 64 L120 182 H78 Z"
                    fill={bottomColor}
                    stroke={shade(bottomColor, -28)}
                    strokeWidth="1.6"
                  />
                )}
                {/* Center seam / crease */}
                <line x1="130" y1="16" x2="130" y2="62" stroke={shade(bottomColor, -34)} strokeWidth="1.4" />
              </svg>
            </div>
            <button
              className="flip-arrow"
              aria-label="Next pants"
              onClick={() => stepSlot("bottom", 1, false)}
            >
              <ChevronRight size={20} />
            </button>
          </div>

          {/* BAND 4: SHOES */}
          <div className="flip-band band-shoes">
            <button
              className="flip-arrow"
              aria-label="Previous shoes"
              onClick={() => stepSlot("footwear", -1, false)}
            >
              <ChevronLeft size={20} />
            </button>
            <div className="band-frame">
              <span className="band-tag">
                SHOES · {shoePiece?.name ?? "None"}
              </span>
              <svg viewBox="0 0 260 76" className="band-svg" aria-hidden="true">
                {/* Left shoe */}
                <path
                  d={
                    isBoot
                      ? "M84 8 H114 V40 L118 54 Q118 62 106 62 H70 Q62 62 66 50 L82 40 Z"
                      : "M84 26 H114 V44 L118 54 Q118 62 106 62 H70 Q62 62 68 50 L84 42 Z"
                  }
                  fill={shoeColor}
                  stroke={shade(shoeColor, -32)}
                  strokeWidth="1.6"
                />
                {/* Right shoe */}
                <path
                  d={
                    isBoot
                      ? "M146 8 H176 V40 L194 50 Q198 62 190 62 H154 Q142 62 142 54 L146 40 Z"
                      : "M146 26 H176 V42 L192 50 Q198 62 190 62 H154 Q142 62 142 54 L146 44 Z"
                  }
                  fill={shoeColor}
                  stroke={shade(shoeColor, -32)}
                  strokeWidth="1.6"
                />
                {/* Soles */}
                <rect x="66" y="60" width="52" height="5" rx="2" fill={isSneaker ? "#f1efe9" : "#221d1a"} stroke="#bdb8ae" strokeWidth="0.6" />
                <rect x="142" y="60" width="52" height="5" rx="2" fill={isSneaker ? "#f1efe9" : "#221d1a"} stroke="#bdb8ae" strokeWidth="0.6" />
              </svg>
            </div>
            <button
              className="flip-arrow"
              aria-label="Next shoes"
              onClick={() => stepSlot("footwear", 1, false)}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        {/* RIGHT: LIVE RELATE COORDINATION READOUT */}
        <div className="flipbook-sidebar">
          {data && (
            <section
              className={
                "card flip-verdict " +
                (data.verdict.coordinated ? "ok" : "warn")
              }
            >
              <div className="row">
                <div>
                  <small className="mono">
                    RELATE GRAPH · {data.engineMetrics.elapsedMs.toFixed(1)} ms
                  </small>
                  <h2>{data.verdict.label}</h2>
                </div>
                <span className="flip-score">{data.verdict.score}</span>
              </div>

              {data.verdict.highlights.length > 0 && (
                <ul className="flip-proofs">
                  {data.verdict.highlights.map((h) => (
                    <li key={h}>✓ {localizeCm(h, unit)}</li>
                  ))}
                </ul>
              )}
              {data.verdict.issues.length > 0 && (
                <ul className="flip-issues">
                  {data.verdict.issues.map((iss) => (
                    <li key={iss}>⚠ {localizeCm(iss, unit)}</li>
                  ))}
                </ul>
              )}

              <div className="actions" style={{ marginTop: 14 }}>
                <button
                  className="primary"
                  disabled={worn || busy}
                  onClick={() => void logWear()}
                >
                  <Sparkles size={15} />
                  {worn ? "Worn today ✓" : "Wear this today"}
                </button>
                <button
                  aria-pressed={liked}
                  disabled={busy}
                  onClick={() => void likeLook()}
                >
                  <ThumbsUp size={15} />
                  {liked ? "Liked" : "Like look"}
                </button>
              </div>
            </section>
          )}

          <section className="card">
            <h3>Wearing from your closet</h3>
            <ul className="flip-wearing">
              {[
                ["Jacket / Coat", outerPiece, data?.counts.outerwear],
                ["Sweater / Layer", midPiece, data?.counts.mid_layer],
                ["Shirt / Top", basePiece, data?.counts.base_top],
                [
                  "Tie / Scarf",
                  neckPiece ?? (activeTieProp ? { name: activeTieProp.name, primaryColor: "burgundy" } : undefined),
                  data?.counts.neckwear,
                ],
                ["Pants", bottomPiece, data?.counts.bottom],
                ["Shoes", shoePiece, data?.counts.footwear],
              ].map(([label, item, count]) => {
                const p = item as { name: string; primaryColor?: string } | undefined;
                const c = count as { compatible: number; total: number } | undefined;
                return (
                  <li key={String(label)}>
                    <div>
                      <small className="muted">{String(label)}</small>
                      <strong>{p?.name ?? "None"}</strong>
                    </div>
                    {c && c.total > 0 && (
                      <span className="metric">
                        {c.compatible}/{c.total} fit
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      </div>
    </section>
  );
}
