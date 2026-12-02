import { GarmentInputSchema } from "../domain/types.js";
const catalog = [
  ["White Heavyweight Tee", "tee", "white", "cotton", "base_top", 1, 53, 68],
  ["Charcoal Merino Tee", "tee", "charcoal", "merino", "base_top", 2, 52, 69],
  ["Cream Oxford Shirt", "oxford", "cream", "cotton", "base_top", 3, 55, 73],
  [
    "Light Blue Chambray Shirt",
    "chambray",
    "light_blue",
    "chambray",
    "base_top",
    2,
    54,
    72,
  ],
  [
    "Black Mock-Neck Long Sleeve",
    "mockneck",
    "black",
    "jersey",
    "base_top",
    3,
    52.5,
    68,
  ],
  [
    "Navy Striped Breton Tee",
    "breton",
    "navy",
    "cotton",
    "base_top",
    2,
    54,
    69,
  ],
  [
    "Oatmeal Fisherman Crewneck",
    "fisherman",
    "cream",
    "wool",
    "mid_layer",
    2,
    57,
    67,
  ],
  [
    "Forest Green Merino Cardigan",
    "cardigan",
    "forest",
    "merino",
    "mid_layer",
    3,
    56.5,
    68,
  ],
  [
    "Heather Gray Zip Hoodie",
    "hoodie",
    "gray",
    "fleece",
    "mid_layer",
    1,
    58,
    70,
  ],
  [
    "Burgundy Quarter-Zip",
    "quarterzip",
    "burgundy",
    "merino",
    "mid_layer",
    3,
    56,
    67,
  ],
  [
    "Olive Waxed Chore Jacket",
    "chore",
    "olive",
    "waxed-canvas",
    "outerwear",
    2,
    60.5,
    73,
  ],
  ["Navy Wool Topcoat", "topcoat", "navy", "wool", "outerwear", 4, 61.5, 98],
  [
    "Tan Cropped Harrington Jacket",
    "harrington",
    "tan",
    "twill",
    "outerwear",
    3,
    58.5,
    64,
  ],
  [
    "Black Packable Rain Shell",
    "shell",
    "black",
    "nylon",
    "outerwear",
    2,
    61,
    73,
  ],
  ["Dark Indigo Selvedge Jeans", "jeans", "indigo", "denim", "bottom", 2],
  ["Olive Pleated Chinos", "chinos", "olive", "twill", "bottom", 3],
  ["Charcoal Wool Trousers", "trousers", "charcoal", "wool", "bottom", 4],
  ["Tan Relaxed Fatigue Pants", "fatigue", "tan", "canvas", "bottom", 2],
  ["Black Athletic Tech Shorts", "shorts", "black", "nylon", "bottom", 1],
  [
    "White Leather Minimal Sneakers",
    "sneakers",
    "white",
    "leather",
    "footwear",
    2,
  ],
  [
    "Dark Brown Goodyear Chelsea Boots",
    "boots",
    "brown",
    "leather",
    "footwear",
    3,
  ],
  ["Black Penny Loafers", "loafers", "black", "leather", "footwear", 4],
  [
    "Dark Brown Bridle Leather Belt",
    "belt",
    "brown",
    "leather",
    "accessory",
    3,
  ],
  ["Camel Cashmere Scarf", "scarf", "camel", "cashmere", "accessory", 3],
] as const;
const bottoms = [
  [42, 29.5, 78, 19.5],
  [42, 31, 77, 21],
  [41.5, 30, 78, 19],
  [42.5, 30, 76, 22],
  [41, 28, 18, 28],
];
export const demoGarments = catalog.map(
  (
    [name, category, primaryColor, fabric, slot, formality, chest, length],
    i,
  ) => {
    const [waistCm, riseCm, inseamCm, hemOpeningCm] = bottoms[i - 14] ?? [];
    const athletic = [0, 1, 8, 13, 18, 19].includes(i);
    return GarmentInputSchema.parse({
      name,
      category,
      primaryColor,
      fabric,
      slot,
      formality,
      fabricWeight: [0, 6, 8, 10, 11, 14].includes(i)
        ? "heavy"
        : [1, 2, 3, 13, 18, 23].includes(i)
          ? "light"
          : "mid",
      pattern:
        i === 5
          ? "striped"
          : [6, 7, 8, 14, 23].includes(i)
            ? "textured"
            : "solid",
      ...(i === 5 ? { secondaryColor: "cream" } : {}),
      fit:
        i === 12
          ? "cropped"
          : [6, 8, 15, 17].includes(i)
            ? "relaxed"
            : "regular",
      occasions: [
        ...(formality <= 3 ? ["casual", "smart_casual"] : ["formal"]),
        ...(formality >= 2 ? ["date_night", "work"] : []),
        ...(athletic ? ["athletic"] : []),
      ],
      weatherBands:
        i === 18
          ? ["warm", "hot"]
          : slot === "outerwear" || slot === "mid_layer" || i === 23
            ? ["cold", "cool", "mild"]
            : [
                "cool",
                "mild",
                "warm",
                ...(i < 4 || i === 19 ? ["hot"] : ["cold"]),
              ],
      waterResistant: [10, 13, 20].includes(i),
      styleTags: [
        athletic ? "sport" : "classic",
        formality >= 3 ? "tailored" : "everyday",
      ],
      ...(chest
        ? {
            pitToPitCm: chest,
            lengthCm: length,
            shoulderCm: Math.round(chest * 0.84),
            sleeveCm: i < 2 ? 22 : i < 6 ? 60 : 63,
          }
        : {}),
      ...(slot === "bottom" ? { waistCm, riseCm, inseamCm, hemOpeningCm } : {}),
      ...(slot === "footwear"
        ? { euSize: 43, shaftHeight: i === 20 ? "mid" : "low" }
        : {}),
      ...(i === 22 ? { lengthCm: 105 } : i === 23 ? { lengthCm: 170 } : {}),
      photoUrl: "/photos/demo-" + category + "-" + i + ".svg",
    });
  },
);
