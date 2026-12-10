import { GoogleGenAI } from "@google/genai";
import { z } from "zod";
import { config } from "../config.js";
import { colors, type Color } from "../domain/colorTheory.js";
import {
  GarmentDraftSchema,
  GarmentInputSchema,
  type GarmentInput,
} from "../domain/types.js";

const ai =
  config.AI_MODE !== "offline" && config.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: config.GEMINI_API_KEY })
    : null;

const COLOR_ALIASES: [RegExp, Color][] = [
  [/\b(navy|midnight|indigo)\b/i, "navy"],
  [/\b(olive|sage|army green|moss)\b/i, "olive"],
  [/\b(forest|emerald|hunter|dark green|green)\b/i, "forest"],
  [/\b(charcoal|slate|graphite|dark gray|dark grey)\b/i, "charcoal"],
  [/\b(black|jet|onyx)\b/i, "black"],
  [/\b(cream|ivory|ecru|off[- ]?white|oatmeal|stone|sand|natural)\b/i, "cream"],
  [/\b(white)\b/i, "white"],
  [/\b(camel|cognac|tobacco|caramel|rust|terracotta)\b/i, "camel"],
  [/\b(tan|khaki|beige|taupe)\b/i, "tan"],
  [/\b(brown|espresso|chocolate|walnut|chestnut)\b/i, "brown"],
  [/\b(burgundy|maroon|wine|oxblood|plum)\b/i, "burgundy"],
  [/\b(light blue|sky blue|powder blue|chambray|pale blue|blue)\b/i, "light_blue"],
  [/\b(gray|grey|heather|silver)\b/i, "gray"],
];

const FABRICS = [
  "suede",
  "linen",
  "merino",
  "cashmere",
  "wool",
  "corduroy",
  "denim",
  "selvedge",
  "leather",
  "waxed cotton",
  "flannel",
  "chambray",
  "twill",
  "fleece",
  "nylon",
  "polyester",
  "cotton",
];

function toCm(value: number, unit?: string) {
  if (unit && /^in/i.test(unit)) return Math.round(value * 2.54 * 10) / 10;
  return Math.round(value * 10) / 10;
}

function extractMeasurements(text: string, slot: GarmentInput["slot"]) {
  const out: Partial<GarmentInput> = {};

  const p2p =
    text.match(
      /(?:pit[- ]?to[- ]?pit|p2p|chest)\s*(?:is|of|:|~)?\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)?/i,
    ) ??
    text.match(
      /(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)\s*(?:pit[- ]?to[- ]?pit|p2p|chest)/i,
    );
  if (p2p) {
    const val = Number(p2p[1]);
    const u = p2p[2];
    const isIn = u ? /in|"|”/i.test(u) : val < 35;
    out.pitToPitCm = toCm(val, isIn ? "in" : "cm");
  }

  const len =
    text.match(
      /(?:length|len)\s*(?:is|of|:|~)?\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)?/i,
    ) ??
    text.match(
      /(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)\s*(?:length|long)/i,
    );
  if (len) {
    const val = Number(len[1]);
    const u = len[2];
    const isIn = u ? /in|"|”/i.test(u) : val < 40;
    out.lengthCm = toCm(val, isIn ? "in" : "cm");
  }

  const sleeve = text.match(
    /(?:sleeve)\s*(?:is|of|:|~)?\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)?/i,
  );
  if (sleeve) {
    const val = Number(sleeve[1]);
    const u = sleeve[2];
    const isIn = u ? /in|"|”/i.test(u) : val < 35;
    out.sleeveCm = toCm(val, isIn ? "in" : "cm");
  }

  const flatWaist =
    text.match(
      /(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)\s*(?:flat\s*)?waist/i,
    ) ??
    text.match(
      /(?:flat\s*)?waist\s*(?:is|of|:|~)?\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)?/i,
    );
  if (flatWaist) {
    const val = Number(flatWaist[1]);
    const u = flatWaist[2];
    if (u && /cm/i.test(u)) {
      out.waistCm = toCm(val, "cm");
    } else if (u && /in|"|”/i.test(u)) {
      // Tag waist (e.g. "32 in waist") vs flat waist (e.g. "16.5 in flat waist")
      out.waistCm = val >= 25 ? toCm(val / 2, "in") : toCm(val, "in");
    } else if (val >= 26 && val <= 44 && !/flat/i.test(flatWaist[0])) {
      out.waistCm = toCm(val / 2, "in");
    } else {
      out.waistCm = val < 25 ? toCm(val, "in") : toCm(val, "cm");
    }
  }

  const rise =
    text.match(
      /(?:rise)\s*(?:is|of|:|~)?\s*(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)?/i,
    ) ??
    text.match(/(\d+(?:\.\d+)?)\s*(cm|in(?:ch(?:es)?)?|"|”)\s*(?:high[- ]?)?rise/i);
  if (rise) {
    const val = Number(rise[1]);
    const u = rise[2];
    const isIn = u ? /in|"|”/i.test(u) : val < 18;
    out.riseCm = toCm(val, isIn ? "in" : "cm");
  }

  const eu = text.match(/\bEU\s*(\d{2})\b/i);
  const us = text.match(/\bUS\s*(?:size\s*)?(\d{1,2}(?:\.5)?)\b/i);
  if (eu) {
    out.euSize = Number(eu[1]);
  } else if (us && slot === "footwear") {
    out.euSize = Math.round(Number(us[1]) + 33);
  }

  // Size letter fallback when no explicit chest/waist was provided
  const sizeMatch = text.match(/\bsize\s*(xs|s|small|m|medium|l|large|xl|xxl)\b/i);
  if (sizeMatch && out.pitToPitCm == null && ["outerwear", "mid_layer", "base_top"].includes(slot)) {
    const s = sizeMatch[1].toLowerCase();
    const base =
      slot === "outerwear" ? 58.5 : slot === "mid_layer" ? 56 : 53;
    const delta =
      s === "xs"
        ? -3
        : s === "s" || s === "small"
          ? -1.5
          : s === "l" || s === "large"
            ? 1.5
            : s === "xl"
              ? 3
              : s === "xxl"
                ? 5
                : 0;
    out.pitToPitCm = Math.round((base + delta) * 10) / 10;
  }

  return out;
}

export function deterministicParseListing(
  rawText: string,
  filenameHint = "",
): GarmentInput {
  const combined = `${rawText} ${filenameHint.replace(/\.[^.]*$/, "").replace(/[-_]/g, " ")}`.trim();
  const lower = combined.toLowerCase();

  const slotRules: [RegExp, GarmentInput["slot"], string][] = [
    [
      /\b(jacket|coat|blazer|vest|overshirt|bomber|parka|trench|chore|trucker|shell|anorak|raincoat)\b/i,
      "outerwear",
      "jacket",
    ],
    [
      /\b(sweater|crewneck|hoodie|cardigan|fleece|turtleneck|quarter[- ]?zip|pullover|knit|sweatshirt)\b/i,
      "mid_layer",
      "sweater",
    ],
    [
      /\b(jeans|chinos|trousers|pants|shorts|cargos|slacks|sweatpants)\b/i,
      "bottom",
      "trousers",
    ],
    [
      /\b(boots?|chelsea|sneakers?|loafers?|derbies|derby|oxfords?|shoes?|trainers?|runners?)\b/i,
      "footwear",
      "shoes",
    ],
    [/\b(belt|scarf|hat|beanie|cap|tie)\b/i, "accessory", "accessory"],
    [
      /\b(tee|t-shirt|shirt|oxford|polo|chambray|henley|flannel|tank)\b/i,
      "base_top",
      "shirt",
    ],
  ];

  const matchedRule = slotRules.find(([re]) => re.test(lower));
  const slot: GarmentInput["slot"] = matchedRule?.[1] ?? "outerwear";
  const categoryMatch = matchedRule?.[0].exec(lower)?.[1];
  const category = (categoryMatch ?? matchedRule?.[2] ?? "jacket").replace(
    /s$/,
    "",
  );

  const primaryColor: Color =
    COLOR_ALIASES.find(([re]) => re.test(lower))?.[1] ??
    colors.find((c) => lower.includes(c.replace("_", " "))) ??
    "navy";

  const fabric =
    FABRICS.find((f) => lower.includes(f)) ??
    (slot === "footwear" ? "leather" : "cotton");

  const fabricWeight: GarmentInput["fabricWeight"] =
    /\b(light|lightweight|linen|tropical|summer|thin|breathable|tech|running)\b/i.test(
      lower,
    )
      ? "light"
      : /\b(heavy|heavyweight|thick|chunky|wool coat|topcoat|parka|puffer|shearling|quilted)\b/i.test(
            lower,
          )
        ? "heavy"
        : "mid";

  const fit: GarmentInput["fit"] = /\b(cropped|boxy)\b/i.test(lower)
    ? "cropped"
    : /\b(oversized)\b/i.test(lower)
      ? "oversized"
      : /\b(relaxed|wide|loose|pleated)\b/i.test(lower)
        ? "relaxed"
        : /\b(slim|skinny|fitted|tailored)\b/i.test(lower)
          ? "slim"
          : "regular";

  const waterResistant =
    /\b(waterproof|water[- ]?resistant|rain|waxed|gore[- ]?tex|shell|storm)\b/i.test(
      lower,
    );

  const occasions = new Set<GarmentInput["occasions"][number]>();
  if (/\b(formal|tuxedo|wedding|black tie|dressy|patent|suit)\b/i.test(lower))
    occasions.add("formal");
  if (/\b(work|office|blazer|trousers|oxford|derby|loafer|tailored)\b/i.test(lower))
    occasions.add("work");
  if (/\b(date|dinner|night out|suede|chelsea|blazer|smart)\b/i.test(lower))
    occasions.add("date_night");
  if (/\b(athletic|gym|run|running|tech|workout|sport|training|shorts)\b/i.test(lower))
    occasions.add("athletic");
  if (/\b(smart|chinos|knit|polo|sweater|overshirt|bomber|cardigan|trousers)\b/i.test(lower))
    occasions.add("smart_casual");
  if (!occasions.size || /\b(casual|everyday|vintage|depop|poshmark|denim|tee|hoodie|jacket)\b/i.test(lower))
    occasions.add("casual");
  if (occasions.has("work") || occasions.has("date_night"))
    occasions.add("smart_casual");

  const weatherBands = new Set<GarmentInput["weatherBands"][number]>();
  if (/\b(cold|winter|heavy|wool|cashmere|puffer|parka|quilted)\b/i.test(lower))
    weatherBands.add("cold");
  if (/\b(cool|fall|autumn|jacket|sweater|bomber|blazer|vest|boots?|hoodie)\b/i.test(lower))
    weatherBands.add("cool");
  if (/\b(mild|spring|overshirt|chinos|trousers|loafers?|derb|shirt|tee)\b/i.test(lower))
    weatherBands.add("mild");
  if (/\b(warm|summer|linen|tropical|light|lightweight|polo|shorts|camp|tee|sneakers?)\b/i.test(lower))
    weatherBands.add("warm");
  if (/\b(hot|summer|linen|shorts|tank|running|athletic|camp)\b/i.test(lower))
    weatherBands.add("hot");
  if (!weatherBands.size) {
    if (fabricWeight === "light") {
      weatherBands.add("mild");
      weatherBands.add("warm");
    } else if (fabricWeight === "heavy") {
      weatherBands.add("cold");
      weatherBands.add("cool");
    } else {
      weatherBands.add("cool");
      weatherBands.add("mild");
    }
  }

  const formality = occasions.has("formal")
    ? 5
    : occasions.has("work") && /\b(blazer|trousers|derby|oxford|suit)\b/i.test(lower)
      ? 4
      : occasions.has("date_night") || occasions.has("smart_casual")
        ? 3
        : occasions.has("athletic")
          ? 1
          : 2;

  const explicit = extractMeasurements(combined, slot);

  // Sensible defaults for omitted dimensions so Relate can evaluate fit edges
  const defaults: Partial<GarmentInput> =
    slot === "bottom"
      ? {
          waistCm: 41.5,
          riseCm: /\bhigh[- ]?rise|pleated\b/i.test(lower) ? 31 : 29,
          hemOpeningCm: fit === "relaxed" ? 21 : fit === "slim" ? 17.5 : 19.5,
          inseamCm: 77,
        }
      : slot === "footwear"
        ? { euSize: 43 }
        : slot === "accessory"
          ? {}
          : {
              pitToPitCm:
                slot === "outerwear" ? 59.5 : slot === "mid_layer" ? 56 : 53,
              lengthCm: fit === "cropped" ? 64 : slot === "outerwear" ? 72 : 68,
              sleeveCm: /\b(short sleeve|tee|polo|vest|tank)\b/i.test(lower)
                ? 23
                : 63,
            };

  const cleanTitle =
    rawText
      .replace(/\b(poshmark|depop|ebay|grailed|listing|on|for sale|found)\b/gi, "")
      .replace(/[,.;].*$/, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 72) ||
    `${primaryColor.replace("_", " ")} ${fabric} ${category}`
      .replace(/\b\w/g, (m) => m.toUpperCase());

  return GarmentInputSchema.parse({
    name: cleanTitle.replace(/\b\w/g, (m) => m.toUpperCase()),
    slot,
    category,
    primaryColor,
    fabric,
    fabricWeight,
    pattern: /\b(stripe|striped|plaid|check|herringbone|textured|ribbed|cable|quilted)\b/i.test(
      lower,
    )
      ? "textured"
      : "solid",
    fit,
    formality,
    waterResistant,
    styleTags: [...occasions].slice(0, 3),
    occasions: [...occasions],
    weatherBands: [...weatherBands],
    ...defaults,
    ...explicit,
    available: true,
  });
}

export async function parseMarketplaceListing(input: {
  description?: string;
  image?: Buffer;
  mimeType?: string;
  filename?: string;
}): Promise<{
  garment: GarmentInput;
  source: "gemini" | "local";
  explicitMeasurements: boolean;
}> {
  const desc = (input.description ?? "").trim();
  const base = deterministicParseListing(desc, input.filename ?? "");
  const explicit = extractMeasurements(desc, base.slot);
  const explicitMeasurements = Object.keys(explicit).length > 0;

  if (!ai) {
    return { garment: base, source: "local", explicitMeasurements };
  }

  try {
    const contents: unknown[] = [
      {
        text: `Extract a structured garment draft from this marketplace listing (Poshmark/Depop/store). Use flat measurements in cm. Listing notes: ${desc || "(none)"}`,
      },
    ];
    if (input.image && input.mimeType) {
      contents.push({
        inlineData: {
          mimeType: input.mimeType,
          data: input.image.toString("base64"),
        },
      });
    }
    const res = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: contents as never,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(GarmentDraftSchema),
      },
    });
    const draft = GarmentDraftSchema.parse(JSON.parse(res.text ?? "{}"));
    const { suggestedMeasurementsCm, ...rest } = draft;
    const merged = GarmentInputSchema.parse({
      ...base,
      ...rest,
      ...(suggestedMeasurementsCm ?? {}),
      ...explicit,
      available: true,
    });
    return { garment: merged, source: "gemini", explicitMeasurements };
  } catch {
    return { garment: base, source: "local", explicitMeasurements };
  }
}
