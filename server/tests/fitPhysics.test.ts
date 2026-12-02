import { expect, it } from "vitest";
import {
  layersOver,
  proportionPairs,
  pairsWith,
} from "../src/domain/fitPhysics.js";
import { deterministicEmbed } from "../src/domain/embeddings.js";
import type { GarmentInput } from "../src/domain/types.js";
const g: GarmentInput = {
  name: "tee",
  category: "tee",
  slot: "base_top",
  primaryColor: "cream",
  fit: "regular",
  fabric: "cotton",
  fabricWeight: "mid",
  formality: 2,
  waterResistant: false,
  available: true,
  styleTags: [],
  weatherBands: [],
  occasions: [],
  pattern: "solid",
  pitToPitCm: 52,
};
it.each([
  [1.49, false],
  [1.5, true],
  [10, true],
  [10.1, false],
])("checks mid-layer ease %s", (ease, valid) =>
  expect(
    !!layersOver({ ...g, slot: "mid_layer", pitToPitCm: 52 + Number(ease) }, g),
  ).toBe(valid),
);
it("rejects a tight jacket and scores high-rise balance", () => {
  expect(
    layersOver(
      { ...g, slot: "outerwear", pitToPitCm: 58.5 },
      { ...g, slot: "mid_layer", pitToPitCm: 58 },
    ),
  ).toBeNull();
  expect(
    proportionPairs(
      { ...g, lengthCm: 66 },
      { ...g, slot: "bottom", riseCm: 29 },
    )?.score,
  ).toBe(0.95);
});
it("rejects bold patterns and formality gaps", () => {
  expect(
    pairsWith(
      { ...g, pattern: "graphic" },
      { ...g, slot: "bottom", pattern: "plaid" },
    ),
  ).toBeNull();
  expect(pairsWith(g, { ...g, slot: "bottom", formality: 5 })).toBeNull();
});
it("produces repeatable unit vectors", () => {
  const v = deterministicEmbed("olive jacket");
  expect(v).toEqual(deterministicEmbed("olive jacket"));
  expect(v.length).toBe(256);
  expect(Math.hypot(...v)).toBeCloseTo(1);
});

it("rounds ease and hem measurements for display", () => {
  expect(
    layersOver(
      { ...g, slot: "mid_layer", pitToPitCm: 56.24, lengthCm: 70.17 },
      { ...g, lengthCm: 69 },
    ),
  ).toMatchObject({ chestEaseCm: 4.2, lengthDeltaCm: 1.2 });
});
