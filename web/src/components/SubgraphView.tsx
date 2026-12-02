import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import type { Graph } from "../lib/api";
const edgeColors: Record<string, string> = {
  LAYERS_OVER: "#365d91",
  PROPORTION_PAIRS: "#ac721b",
  PAIRS_WITH: "#48816a",
  WORN_WITH: "#7e5891",
  CLASHES_WITH: "#aa4546",
  HAS_COLOR: "#925d47",
  HARMONIZES_WITH: "#258390",
  SUITS: "#61713c",
  WEIGHT_FOR: "#7370a6",
  WORN_ON: "#55737a",
  INCLUDES: "#93674b",
  USER_LIKES_PAIR: "#b45587",
  CLASHES_WITH_COLOR: "#b23550",
};
const edgeColor = (type: string) => edgeColors[type] ?? "#66716b";
export default function SubgraphView({ graph }: { graph: Graph }) {
  const ref = useRef<HTMLDivElement>(null),
    [item, pick] = useState("");
  useEffect(() => {
    pick("");
    const cy = cytoscape({
      container: ref.current!,
      elements: [
        ...graph.nodes.map((n) => ({
          data: { id: "n" + n.id, label: n.label, type: n.type },
          classes: n.type,
        })),
        ...graph.edges.map((e) => ({
          data: {
            id: "e" + e.id,
            color: edgeColor(e.type),
            source: "n" + e.source,
            target: "n" + e.target,
          },
        })),
      ],
      layout: { name: "concentric", padding: 25 },
      style: [
        {
          selector: "node",
          style: {
            "background-color": "#b98f59",
            label: "data(label)",
            "font-size": 8,
            "text-max-width": "75px",
            "text-wrap": "wrap",
            width: 16,
            height: 16,
          },
        },
        {
          selector: "node.Garment",
          style: { "background-color": "#30513e", width: 24, height: 24 },
        },
        {
          selector: "edge",
          style: {
            width: 1,
            "line-color": "data(color)",
            "curve-style": "bezier",
            opacity: 0.5,
          },
        },
        {
          selector: ":selected",
          style: {
            "background-color": "#514fa3",
            "line-color": "#514fa3",
            opacity: 1,
          },
        },
      ],
    });
    cy.on("tap", "node,edge", (evt) => {
      const id = evt.target.id().slice(1);
      const e = evt.target.isEdge()
        ? graph.edges.find((x) => x.id === id)
        : graph.nodes.find((x) => x.id === id);
      if (e) pick(JSON.stringify(e, null, 2));
    });
    return () => {
      cy.destroy();
    };
  }, [graph]);
  return (
    <section>
      <p className="muted">
        Select a node or connection to inspect its properties. Pinch or scroll
        to zoom.
      </p>
      <div className="edge-legend">
        {[...new Set(graph.edges.map((e) => e.type))].map((t) => (
          <span key={t}>
            <i style={{ background: edgeColor(t) }} />
            {t.toLowerCase().replaceAll("_", " ")}
          </span>
        ))}
      </div>
      <div className="graph" ref={ref} />
      <select
        aria-label="Inspect a connection"
        value=""
        onChange={(e) =>
          pick(
            JSON.stringify(
              graph.edges.find((x) => x.id === e.target.value),
              null,
              2,
            ),
          )
        }
      >
        <option value="">
          Inspect a connection
          {graph.edges.length > 50 ? " (first 50 shown)" : "…"}{" "}
        </option>
        {graph.edges.slice(0, 50).map((e) => (
          <option key={e.id} value={e.id}>
            {e.type} · {graph.nodes.find((n) => n.id === e.source)?.label} →{" "}
            {graph.nodes.find((n) => n.id === e.target)?.label}
          </option>
        ))}
      </select>
      {item && <pre>{item}</pre>}
    </section>
  );
}
