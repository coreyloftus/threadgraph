export const slotLabel: Record<string, string> = {
  base_top: "Top",
  mid_layer: "Sweater or layer",
  outerwear: "Jacket or coat",
  bottom: "Bottoms",
  footwear: "Shoes",
  accessory: "Accessory",
};

// Aligned with WeatherBand minC/maxC ranges in server/src/db/schema.ts.
export const weatherHint: Record<string, string> = {
  cold: "4°C / 40°F and below",
  cool: "5–14°C / 41–57°F",
  mild: "15–21°C / 59–70°F",
  warm: "22–28°C / 72–82°F",
  hot: "29°C / 84°F and up",
};

export const formalityLabel: Record<string, string> = {
  "1": "1 · Very casual",
  "2": "2 · Casual",
  "3": "3 · Smart casual",
  "4": "4 · Dressy",
  "5": "5 · Formal",
};

export const weightLabel: Record<string, string> = {
  light: "Light",
  mid: "Mid-weight",
  heavy: "Heavy",
};

export const gapSlotNoun: Record<string, string> = {
  base_top: "top",
  mid_layer: "sweater",
  outerwear: "jacket",
  bottom: "trousers or shorts",
  footwear: "shoes",
  accessory: "accessory",
};

export type RelationInfo = {
  label: string;
  description: string;
  group: "fit" | "context";
  color: string;
};

export const relationMeta: Record<string, RelationInfo> = {
  LAYERS_OVER: {
    label: "Layers over",
    description: "Fits comfortably over another piece by chest & length",
    group: "fit",
    color: "#365d91",
  },
  PROPORTION_PAIRS: {
    label: "Silhouette balance",
    description: "Top length and bottom rise/fit balance well",
    group: "fit",
    color: "#ac721b",
  },
  PAIRS_WITH: {
    label: "Goes well together",
    description: "Color, formality, and style match",
    group: "fit",
    color: "#48816a",
  },
  USER_LIKES_PAIR: {
    label: "Liked pairs",
    description: "Combinations you gave a thumbs-up",
    group: "fit",
    color: "#b45587",
  },
  WORN_WITH: {
    label: "Worn together",
    description: "Pieces you have logged in the same outfit",
    group: "fit",
    color: "#7e5891",
  },
  CLASHES_WITH: {
    label: "Do not pair",
    description: "Combinations you marked as a clash",
    group: "fit",
    color: "#aa4546",
  },
  HAS_COLOR: {
    label: "Piece colors",
    description: "Connects each piece to its primary color",
    group: "context",
    color: "#925d47",
  },
  HARMONIZES_WITH: {
    label: "Color harmony",
    description: "Colors that complement each other",
    group: "context",
    color: "#258390",
  },
  CLASHES_WITH_COLOR: {
    label: "Clashing colors",
    description: "Color pairs that tend to clash",
    group: "context",
    color: "#b23550",
  },
  SUITS: {
    label: "Occasions",
    description: "Events this piece works for, like work or date night",
    group: "context",
    color: "#61713c",
  },
  WEIGHT_FOR: {
    label: "Weather",
    description: "Temperature bands suited to the fabric weight",
    group: "context",
    color: "#7370a6",
  },
  INCLUDES: {
    label: "Saved outfits",
    description: "Links logged outfits to the pieces in them",
    group: "context",
    color: "#93674b",
  },
  WORN_ON: {
    label: "Wear dates",
    description: "When an outfit was worn",
    group: "context",
    color: "#55737a",
  },
  DEPICTS: {
    label: "Lookbooks",
    description: "Links lookbook previews to the pieces shown",
    group: "context",
    color: "#6a7562",
  },
};

export const capitalize = (s: string) =>
  s ? s[0].toUpperCase() + s.slice(1) : s;

export const getRelation = (type: string): RelationInfo =>
  relationMeta[type] ?? {
    label: capitalize(type.toLowerCase().replaceAll("_", " ")),
    description: "Graph connection",
    group: "context",
    color: "#66716b",
  };

export const formatCell = (cell: string) => {
  const [occasion, weather] = cell.split("/");
  if (!weather) return cell.replaceAll("_", " ");
  return `${occasion.replaceAll("_", " ")} in ${weather} weather`;
};

export const errorText = (e: unknown) =>
  e instanceof Error ? e.message : String(e);
