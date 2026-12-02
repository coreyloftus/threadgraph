import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import type { Graph } from "../lib/api";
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
            "line-color": "#929b93",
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
        <option value="">Inspect a connection…</option>
        {graph.edges.map((e) => (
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
