import { z } from "zod";
import { getStore, measured } from "../db/relate.js";
import { layerEaseBounds } from "../domain/fitPhysics.js";
import type { Garment } from "../domain/types.js";

export const flipbookRequest = z.strictObject({
  selected: z
    .object({
      base_top: z.string().nullable().optional(),
      mid_layer: z.string().nullable().optional(),
      outerwear: z.string().nullable().optional(),
      bottom: z.string().nullable().optional(),
      footwear: z.string().nullable().optional(),
      headwear: z.string().nullable().optional(),
      neckwear: z.string().nullable().optional(),
    })
    .default({}),
  shuffle: z.boolean().default(false),
});

export type FlipbookSelected = z.infer<typeof flipbookRequest>["selected"];

type EdgeRow = {
  source: string;
  target: string;
  type: string;
  props: Record<string, unknown>;
};

export function classifyAccessory(
  g: Pick<Garment, "name" | "category">,
): "headwear" | "neckwear" | "belt" {
  const txt = `${g.name} ${g.category}`.toLowerCase();
  if (/\b(hat|cap|beanie|fedora|beret|bucket|visor)\b/.test(txt))
    return "headwear";
  if (/\b(tie|bowtie|bow tie|scarf|bandana|ascot|neck)\b/.test(txt))
    return "neckwear";
  return "belt";
}

export class FlipbookService {
  constructor(readonly store = getStore()) {}

  async evaluate(input: z.infer<typeof flipbookRequest>) {
    return this.store.read((conn) => {
      const c = measured(conn);
      const garments = c
        .query(
          "MATCH (g:Garment {available:true}) RETURN properties(g) AS g ORDER BY g.slot, g.name",
        )
        .rows.map((r) => {
          const { embedding: _e, ...rest } = r.g as Garment;
          return rest;
        });

      const edges = c
        .query(
          "MATCH (a:Garment {available:true})-[r:LAYERS_OVER|PROPORTION_PAIRS|PAIRS_WITH|CLASHES_WITH|USER_LIKES_PAIR|WORN_WITH]->(b:Garment {available:true}) RETURN a.id AS source, b.id AS target, type(r) AS type, properties(r) AS props",
        )
        .rows as EdgeRow[];

      const byId = new Map(garments.map((g) => [g.id, g]));
      const layersMap = new Map<string, EdgeRow>();
      const propMap = new Map<string, EdgeRow>();
      const pairSet = new Map<string, EdgeRow>();
      const clashSet = new Map<string, EdgeRow>();
      const likedSet = new Set<string>();

      for (const e of edges) {
        const dirKey = `${e.source}->${e.target}`;
        const undirA = `${e.source}|${e.target}`;
        const undirB = `${e.target}|${e.source}`;
        if (e.type === "LAYERS_OVER") layersMap.set(dirKey, e);
        if (e.type === "PROPORTION_PAIRS") {
          propMap.set(undirA, e);
          propMap.set(undirB, e);
        }
        if (e.type === "PAIRS_WITH") {
          pairSet.set(undirA, e);
          pairSet.set(undirB, e);
        }
        if (e.type === "CLASHES_WITH") {
          clashSet.set(undirA, e);
          clashSet.set(undirB, e);
        }
        if (e.type === "USER_LIKES_PAIR") {
          likedSet.add(undirA);
          likedSet.add(undirB);
        }
      }

      const bySlot = {
        base_top: garments.filter((g) => g.slot === "base_top"),
        mid_layer: garments.filter((g) => g.slot === "mid_layer"),
        outerwear: garments.filter((g) => g.slot === "outerwear"),
        bottom: garments.filter((g) => g.slot === "bottom"),
        footwear: garments.filter((g) => g.slot === "footwear"),
        headwear: garments.filter(
          (g) => g.slot === "accessory" && classifyAccessory(g) === "headwear",
        ),
        neckwear: garments.filter(
          (g) => g.slot === "accessory" && classifyAccessory(g) === "neckwear",
        ),
      };

      const pairCompatible = (aId: string, bId: string): boolean => {
        if (aId === bId) return true;
        if (clashSet.has(`${aId}|${bId}`)) return false;
        const a = byId.get(aId);
        const b = byId.get(bId);
        if (!a || !b) return false;

        // Check physical layering whenever two top-half slots interact
        if (layerEaseBounds(a.slot, b.slot)) {
          if (!layersMap.has(`${aId}->${bId}`)) return false;
        }
        if (layerEaseBounds(b.slot, a.slot)) {
          if (!layersMap.has(`${bId}->${aId}`)) return false;
        }

        // Check color/formality pairing for top+bottom, bottom+footwear, accessory+core
        const slots = [a.slot, b.slot];
        const needsPair =
          (slots.includes("bottom") &&
            (slots.includes("base_top") ||
              slots.includes("mid_layer") ||
              slots.includes("outerwear") ||
              slots.includes("footwear"))) ||
          slots.includes("accessory");
        if (needsPair && !pairSet.has(`${aId}|${bId}`)) return false;
        return true;
      };

      let selected: FlipbookSelected = { ...input.selected };

      // Pick a verified coordinated look when shuffling or when empty
      const hasAny = Object.values(selected).some(Boolean);
      if (input.shuffle || !hasAny) {
        const candidates: FlipbookSelected[] = [];
        for (const base of bySlot.base_top) {
          for (const bottom of bySlot.bottom) {
            if (!pairCompatible(base.id, bottom.id)) continue;
            for (const shoe of bySlot.footwear) {
              if (!pairCompatible(bottom.id, shoe.id)) continue;
              const mids: (string | null)[] = [
                null,
                ...bySlot.mid_layer
                  .filter(
                    (m) =>
                      pairCompatible(m.id, base.id) &&
                      pairCompatible(m.id, bottom.id),
                  )
                  .map((m) => m.id),
              ];
              for (const midId of mids) {
                const outers: (string | null)[] = [
                  null,
                  ...bySlot.outerwear
                    .filter(
                      (o) =>
                        pairCompatible(o.id, base.id) &&
                        pairCompatible(o.id, bottom.id) &&
                        (!midId || pairCompatible(o.id, midId)),
                    )
                    .map((o) => o.id),
                ];
                for (const outerId of outers) {
                  if (!midId && !outerId) continue;
                  const neck =
                    bySlot.neckwear.find(
                      (n) =>
                        pairCompatible(n.id, base.id) &&
                        (!outerId || pairCompatible(n.id, outerId)),
                    )?.id ?? null;
                  candidates.push({
                    base_top: base.id,
                    mid_layer: midId,
                    outerwear: outerId,
                    bottom: bottom.id,
                    footwear: shoe.id,
                    headwear: bySlot.headwear[0]?.id ?? null,
                    neckwear: Math.random() > 0.65 ? neck : null,
                  });
                }
              }
            }
          }
        }
        const currentKey = JSON.stringify([
          selected.base_top,
          selected.mid_layer,
          selected.outerwear,
          selected.bottom,
          selected.footwear,
        ]);
        const fresh = candidates.filter(
          (cand) =>
            JSON.stringify([
              cand.base_top,
              cand.mid_layer,
              cand.outerwear,
              cand.bottom,
              cand.footwear,
            ]) !== currentKey,
        );
        const pool = fresh.length ? fresh : candidates;
        if (pool.length) {
          selected = pool[Math.floor(Math.random() * pool.length)];
        } else {
          selected = {
            base_top: bySlot.base_top[0]?.id ?? null,
            mid_layer: bySlot.mid_layer[0]?.id ?? null,
            outerwear: bySlot.outerwear[0]?.id ?? null,
            bottom: bySlot.bottom[0]?.id ?? null,
            footwear: bySlot.footwear[0]?.id ?? null,
            headwear: null,
            neckwear: null,
          };
        }
      }

      // Compute compatible candidate IDs for each band given all OTHER active slots
      const slotKeys = [
        "base_top",
        "mid_layer",
        "outerwear",
        "bottom",
        "footwear",
        "headwear",
        "neckwear",
      ] as const;

      const compatible: Record<(typeof slotKeys)[number], string[]> = {
        base_top: [],
        mid_layer: [],
        outerwear: [],
        bottom: [],
        footwear: [],
        headwear: [],
        neckwear: [],
      };

      for (const key of slotKeys) {
        const otherIds = slotKeys
          .filter((k) => k !== key)
          .map((k) => selected[k])
          .filter((v): v is string => Boolean(v && byId.has(v)));
        compatible[key] = bySlot[key]
          .filter((cand) =>
            otherIds.every((oid) => pairCompatible(cand.id, oid)),
          )
          .map((cand) => cand.id);
      }

      // Evaluate current combination's real Relate graph highlights & issues
      const activeIds = slotKeys
        .map((k) => selected[k])
        .filter((v): v is string => Boolean(v && byId.has(v)));
      const highlights: string[] = [];
      const issues: string[] = [];
      let score = 60;

      for (let i = 0; i < activeIds.length; i++) {
        for (let j = i + 1; j < activeIds.length; j++) {
          const a = byId.get(activeIds[i])!;
          const b = byId.get(activeIds[j])!;
          const clash = clashSet.get(`${a.id}|${b.id}`);
          if (clash) {
            score -= 35;
            issues.push(
              `${a.name} + ${b.name}: marked as a clash (${String(clash.props.reason ?? "preference")}).`,
            );
          }
          for (const [outer, inner] of [
            [a, b],
            [b, a],
          ] as const) {
            const bounds = layerEaseBounds(outer.slot, inner.slot);
            if (!bounds) continue;
            const edge = layersMap.get(`${outer.id}->${inner.id}`);
            if (edge) {
              score += 10;
              highlights.push(
                `${outer.name} over ${inner.name}: +${edge.props.chestEaseCm} cm chest ease.`,
              );
            } else {
              score -= 22;
              const diff =
                outer.pitToPitCm != null && inner.pitToPitCm != null
                  ? Math.round((outer.pitToPitCm - inner.pitToPitCm) * 10) / 10
                  : null;
              issues.push(
                diff != null
                  ? `${outer.name} over ${inner.name}: ${diff} cm chest ease (needs ${bounds[0]} cm minimum).`
                  : `${outer.name} over ${inner.name}: layering fit not verified.`,
              );
            }
          }
          const prop = propMap.get(`${a.id}|${b.id}`);
          if (prop && typeof prop.props.reason === "string") {
            score += 6;
            if (highlights.length < 4) {
              highlights.push(`${a.name} + ${b.name}: ${prop.props.reason}.`);
            }
          }
          const pair = pairSet.get(`${a.id}|${b.id}`);
          if (pair && typeof pair.props.colorScheme === "string") {
            score += 4;
          }
          if (likedSet.has(`${a.id}|${b.id}`)) {
            score += 5;
            highlights.push(`You previously liked ${a.name} with ${b.name}.`);
          }
        }
      }

      const finalScore = Math.max(10, Math.min(99, score));
      const coordinated = issues.length === 0 && activeIds.length >= 3;

      return {
        selected,
        compatible,
        counts: Object.fromEntries(
          slotKeys.map((k) => [
            k,
            { compatible: compatible[k].length, total: bySlot[k].length },
          ]),
        ),
        verdict: {
          coordinated,
          score: finalScore,
          label: coordinated
            ? "Graph-coordinated look"
            : issues.length
              ? "Fit or pairing conflict"
              : "Incomplete look",
          highlights: highlights.slice(0, 4),
          issues,
        },
        engineMetrics: c.engineMetrics,
      };
    });
  }
}
