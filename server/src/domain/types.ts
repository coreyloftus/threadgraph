import { z } from "zod";
import { colors } from "./colorTheory.js";
export const occasions = [
  "casual",
  "smart_casual",
  "work",
  "date_night",
  "athletic",
  "formal",
] as const;
export const weathers = ["cold", "cool", "mild", "warm", "hot"] as const;
export const slots = [
  "base_top",
  "mid_layer",
  "outerwear",
  "bottom",
  "footwear",
  "accessory",
] as const;
const text = z.string().trim().min(1).max(200);
const cm = z.number().positive().max(400).optional();
export const MeasurementsSchema = z.strictObject({
  pitToPitCm: cm,
  shoulderCm: cm,
  lengthCm: cm,
  sleeveCm: cm,
  waistCm: cm,
  riseCm: cm,
  inseamCm: cm,
  hemOpeningCm: cm,
  euSize: cm,
  shaftHeight: z.enum(["low", "mid", "high"]).optional(),
});
const attrs = {
  name: text,
  slot: z.enum(slots),
  category: text,
  primaryColor: z.enum(colors),
  secondaryColor: z.enum(colors).optional(),
  fabric: text,
  fabricWeight: z.enum(["light", "mid", "heavy"]),
  pattern: z.enum(["solid", "striped", "plaid", "textured", "graphic"]),
  fit: z.enum(["slim", "regular", "relaxed", "oversized", "cropped"]),
  formality: z.number().int().min(1).max(5),
  waterResistant: z.boolean(),
  styleTags: z.array(text).max(40),
  occasions: z.array(z.enum(occasions)).max(6),
  weatherBands: z.array(z.enum(weathers)).max(5),
};
export const GarmentDraftSchema = z.strictObject({
  ...attrs,
  suggestedMeasurementsCm: MeasurementsSchema,
});
export const GarmentInputSchema = z.strictObject({
  ...attrs,
  ...MeasurementsSchema.shape,
  brand: text.optional(),
  notes: z.string().max(4000).optional(),
  available: z.boolean().default(true),
  photoUrl: z
    .string()
    .regex(/^\/photos\/[a-zA-Z0-9_-]+\.(jpeg|jpg|webp|png|svg)$/)
    .optional(),
});
export type GarmentInput = z.infer<typeof GarmentInputSchema>;
export type Garment = GarmentInput & { id: string; embedding: number[] };
