import { readFile } from "node:fs/promises";
import { GoogleGenAI, type Part } from "@google/genai";
import { z } from "zod";
import { config } from "../config.js";
import { GarmentDraftSchema } from "../domain/types.js";
import { colors } from "../domain/colorTheory.js";
import { normalizeVector, deterministicEmbed } from "../domain/embeddings.js";
const ai =
  config.AI_MODE !== "offline" && config.GEMINI_API_KEY
    ? new GoogleGenAI({ apiKey: config.GEMINI_API_KEY })
    : null;
function offlineDraft(filename: string) {
  const hint = filename
    .replace(/\.[^.]*$/, "")
    .toLowerCase()
    .replace(/[-_]/g, " ");
  const categories = [
    ["jacket|coat|blazer", "outerwear", "jacket"],
    ["sweater|hoodie|cardigan", "mid_layer", "sweater"],
    ["jeans|chinos|trousers|shorts|pants", "bottom", "trousers"],
    ["boots|sneakers|loafers", "footwear", "shoes"],
    ["belt|scarf", "accessory", "accessory"],
  ];
  const match = categories.find(([pattern]) => new RegExp(pattern).test(hint));
  const slot = match?.[1] ?? "base_top";
  return GarmentDraftSchema.parse({
    name: hint.trim().slice(0, 200) || "New garment",
    slot,
    category: match?.[2] ?? "t_shirt",
    primaryColor:
      colors.find((c) => hint.includes(c.replace("_", " "))) ?? "gray",
    fabric: slot === "footwear" ? "leather" : "cotton",
    fabricWeight: slot === "outerwear" ? "heavy" : "mid",
    pattern: "solid",
    fit: "regular",
    formality: 2,
    waterResistant: false,
    styleTags: ["everyday"],
    occasions: ["casual"],
    weatherBands: slot === "outerwear" ? ["cool", "cold"] : ["mild"],
    suggestedMeasurementsCm:
      slot === "bottom"
        ? { waistCm: 42, riseCm: 29, inseamCm: 78 }
        : ["footwear", "accessory"].includes(slot)
          ? {}
          : {
              pitToPitCm:
                slot === "outerwear" ? 60 : slot === "mid_layer" ? 57 : 53,
              lengthCm: 70,
            },
  });
}
export async function analyzeGarmentPhoto(
  image: Buffer,
  mimeType: string,
  filenameHint = "Garment",
) {
  if (!ai)
    return {
      ...offlineDraft(filenameHint),
      aiMode: "offline" as const,
      measurementsApproximate: true,
    };
  try {
    const result = await ai.models.generateContent({
      model: "gemini-2.5-flash",
      contents: [
        {
          text: "Describe this garment for an editable wardrobe draft. Suggest approximate defaults only, in flat centimeters.",
        },
        { inlineData: { mimeType, data: image.toString("base64") } },
      ],
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: z.toJSONSchema(GarmentDraftSchema),
      },
    });
    return {
      ...GarmentDraftSchema.parse(JSON.parse(result.text ?? "{}")),
      aiMode: "gemini" as const,
      measurementsApproximate: true,
    };
  } catch (error) {
    return {
      ...offlineDraft(filenameHint),
      aiMode: "offline" as const,
      measurementsApproximate: true,
      aiError: error instanceof Error ? error.message : "Photo analysis failed",
    };
  }
}
export async function embedText(text: string) {
  if (ai) {
    try {
      const r = await ai.models.embedContent({
        model: "gemini-embedding-001",
        contents: text,
        config: { outputDimensionality: 256 },
      });
      return normalizeVector(r.embeddings?.[0]?.values ?? []);
    } catch {
      /* Offline vectors also support transient provider failures. */
    }
  }
  return deterministicEmbed(text);
}
type Evidence = {
  nodes?: { id: string; label?: string }[];
  edges: {
    type: string;
    source?: string;
    target?: string;
    properties: Record<string, unknown>;
  }[];
};
export async function generateStylistNote(subgraph: Evidence, prompt: string) {
  if (ai) {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents:
          "Write two sentences using only the following outfit graph facts. Request: " +
          prompt +
          " Facts: " +
          JSON.stringify(subgraph),
      });
      if (response.text?.trim()) return response.text.trim();
    } catch {
      /* Use the same local explanation when the provider is unavailable. */
    }
  }
  const edge = (type: string) => subgraph.edges.find((e) => e.type === type);
  const labelOf = (id?: string) =>
    id ? subgraph.nodes?.find((n) => n.id === id)?.label : undefined;
  const scheme = String(
    edge("PAIRS_WITH")?.properties.colorScheme ?? "coordinated",
  ).replaceAll("_", " ");
  const layer = edge("LAYERS_OVER");
  const ease = layer?.properties.chestEaseCm;
  const outer = labelOf(layer?.source);
  const inner = labelOf(layer?.target);
  const silhouette = edge("PROPORTION_PAIRS")?.properties.silhouetteRule;
  const layerLine =
    ease != null
      ? outer && inner
        ? `${outer} over ${inner} leaves ${ease} cm of chest ease`
        : `The layer has ${ease} cm of chest ease`
      : silhouette
        ? `The cut gives the outfit ${silhouette}`
        : "The bottoms pair with both the top and the shoes";
  return `The colors use the ${scheme} palette. ${layerLine}.`;
}

export type Textile = {
  name: string;
  hex: string;
  swatchCode: string;
  slot: string;
};
type ImageGarment = {
  name: string;
  slot: string;
  category: string;
  fabric: string;
  fit: string;
  primaryColor: string;
  hex: string;
  swatchCode: string;
  measurements: Record<string, unknown>;
  pattern?: string;
  photoPath?: string;
};
export async function generateLookbookImage(input: {
  garments: ImageGarment[];
  swatches: Textile[];
  profile?: { buffer: Buffer; mimeType: string };
}) {
  if (!ai) return { ok: false, reason: "offline" } as const;
  try {
    const parts: Part[] = [
      {
        text: `Compose a 3:4 editorial studio lookbook portrait on a pure white studio background. Show a full-body standing figure, ${input.profile ? "matching the first reference photo's likeness" : "a neutral editorial fashion model"}. Dress the figure in these exact garments, respecting base, mid and outer LAYERS_OVER order. Behind the figure place three large overlapping tilted textile fabric swatch cards with pinked zigzag edges and crisp white borders. Use these exact hex fills and print their exact swatchCode labels: ${JSON.stringify(input.swatches)}.`,
      },
    ];
    if (input.profile)
      parts.push({
        inlineData: {
          mimeType: input.profile.mimeType,
          data: input.profile.buffer.toString("base64"),
        },
      });
    for (const { photoPath, ...garment } of input.garments) {
      parts.push({ text: JSON.stringify(garment) });
      const ext = photoPath?.split(".").pop()?.toLowerCase();
      if (photoPath && ext && ["jpg", "jpeg", "png", "webp"].includes(ext))
        parts.push({
          inlineData: {
            mimeType: "image/" + (ext === "jpg" ? "jpeg" : ext),
            data: (await readFile(photoPath)).toString("base64"),
          },
        });
    }
    const response = await ai.models.generateContent({
      model: config.geminiImageModel,
      contents: parts,
      config: {
        responseModalities: ["TEXT", "IMAGE"],
        imageConfig: { aspectRatio: "3:4" },
      },
    });
    const image = response.candidates
      ?.flatMap((c) => c.content?.parts ?? [])
      .find(
        (p) =>
          p.inlineData?.mimeType?.startsWith("image/") && p.inlineData.data,
      )?.inlineData;
    if (!image?.data) throw new Error("Gemini returned no image");
    return {
      ok: true,
      buffer: Buffer.from(image.data, "base64"),
      mimeType: image.mimeType!,
    } as const;
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "Image generation failed",
    } as const;
  }
}
