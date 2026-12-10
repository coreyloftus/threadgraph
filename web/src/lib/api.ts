import { useEffect, useRef, useState } from "react";
import { palette } from "../../../server/src/domain/colorTheory";
import type { GarmentInput } from "../../../server/src/domain/types";
export type Piece = GarmentInput & { id: string };
export const slots = [
  "base_top",
  "mid_layer",
  "outerwear",
  "bottom",
  "footwear",
  "accessory",
];
export const occasions = [
  "casual",
  "smart_casual",
  "work",
  "date_night",
  "athletic",
  "formal",
];
export const weathers = ["cold", "cool", "mild", "warm", "hot"];
export const colors = palette.map((c) => c.name);
export const hex = palette.map((c) => c.hex);
export const title = (s: string) => s.replaceAll("_", " ");
export async function api<T>(
  path: string,
  body?: unknown,
  method = body ? "POST" : "GET",
): Promise<T> {
  const form = body instanceof FormData;
  const r = await fetch("/api/" + path, {
    method,
    headers: body && !form ? { "Content-Type": "application/json" } : undefined,
    body: form ? body : JSON.stringify(body),
  });
  if (!r.ok) {
    const e = await r.json().catch(() => ({}));
    throw new Error(e.details || e.error || r.statusText);
  }
  return r.status === 204 ? (undefined as T) : r.json();
}
export function useData<T>(path: string, revision = 0) {
  const [data, set] = useState<T>();
  const [error, fail] = useState("");
  const lastPath = useRef(path);
  useEffect(() => {
    let alive = true;
    if (lastPath.current !== path) {
      set(undefined);
      lastPath.current = path;
    }
    fail("");
    api<T>(path)
      .then((v) => alive && set(v))
      .catch((e) => alive && fail(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [path, revision]);
  return { data, error };
}
export type Metrics = {
  elapsedMs: number;
  parseMs: number;
  planMs: number;
  executeMs: number;
};
export type Graph = {
  nodes: {
    id: string;
    label: string;
    type: string;
    properties: Record<string, unknown>;
  }[];
  edges: {
    id: string;
    source: string;
    target: string;
    type: string;
    properties: Record<string, unknown>;
  }[];
};
export type Outfit = {
  swatches: Swatch[];
  lookbookUrl: string | null;
  garments: Piece[];
  garmentIds: string[];
  score: Record<string, number>;
  constraints: {
    matched: string[];
    relaxed: string[];
    occasionMatches: number;
    weatherMatches: number;
    layerMatch: number;
  };
  stylistNote: string;
  subgraph: Graph;
};
export const measurementNames = {
  pitToPitCm: "Chest (armpit to armpit)",
  shoulderCm: "Shoulder",
  lengthCm: "Length",
  sleeveCm: "Sleeve",
  waistCm: "Waist",
  riseCm: "Front rise",
  inseamCm: "Inseam",
  hemOpeningCm: "Leg opening",
};

export type Swatch = {
  name: string;
  hex: string;
  swatchCode: string;
  slot: string;
};
type Profile = { hasPhoto: boolean; photoUrl: string | null };
export const getProfilePhoto = () =>
  api<Profile & { updatedAt: string | null }>("profile/photo");
export function uploadProfilePhoto(file: File) {
  const data = new FormData();
  data.set("photo", file);
  return api<Profile>("profile/photo", data);
}
export const deleteProfilePhoto = () =>
  api<Profile>("profile/photo", undefined, "DELETE");
export const generateLookbook = (
  garmentIds: string[],
  forceRegenerate = false,
) =>
  api<{
    lookbookUrl: string | null;
    cached: boolean;
    source: string;
    swatches: Swatch[];
    message?: string;
    engineMetrics: Metrics;
  }>("outfits/lookbook", { garmentIds, forceRegenerate });
