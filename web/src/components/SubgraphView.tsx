import { useEffect, useRef, useState } from "react";
import cytoscape from "cytoscape";
import { title, type Graph } from "../lib/api";
import { capitalize, getRelation, slotLabel } from "../lib/labels";
import { formatLength, localizeCm, useUnit } from "../lib/units";

type Selected =
  | { kind: "node"; item: Graph["nodes"][number] }
  | { kind: "edge"; item: Graph["edges"][number] }
  | null;

const nodeTypeLabel: Record<string, string> = {
  Garment: "Piece",
  Color: "Color",
  Occasion: "Occasion",
  WeatherBand: "Weather",
  Outfit: "Saved outfit",
  WearEvent: "Wear date",
  Lookbook: "Lookbook",
};

const slotOrder = [
  "base_top",
  "mid_layer",
  "outerwear",
  "bottom",
  "footwear",
  "accessory",
];

function radialLabelClass(angle: number): string {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  if (Math.abs(s) > 0.98) return s < 0 ? "lbl-top" : "lbl-bottom";
  return c >= 0 ? "lbl-right" : "lbl-left";
}

function buildPositions(graph: Graph, tall: boolean) {
  const garments = graph.nodes
    .filter((n) => n.type === "Garment")
    .sort((a, b) => {
      const sa = slotOrder.indexOf(String(a.properties?.slot ?? ""));
      const sb = slotOrder.indexOf(String(b.properties?.slot ?? ""));
      return sa - sb || a.label.localeCompare(b.label);
    });
  const others = graph.nodes
    .filter((n) => n.type !== "Garment")
    .sort((a, b) => a.type.localeCompare(b.type) || a.label.localeCompare(b.label));

  const positions = new Map<string, { x: number; y: number; cls: string }>();

  const hasOthers = others.length > 0;
  const gCount = Math.max(garments.length, 1);
  // Keep outer ring generously sized so radial labels never collide.
  const gRx = tall
    ? hasOthers
      ? 350
      : Math.max(430, gCount * 19)
    : hasOthers
      ? 185
      : 220;
  const gRy = tall
    ? hasOthers
      ? 210
      : Math.max(260, gCount * 11.5)
    : hasOthers
      ? 110
      : 135;

  garments.forEach((n, i) => {
    const angle = -Math.PI / 2 + (2 * Math.PI * i) / gCount;
    positions.set(n.id, {
      x: Math.cos(angle) * gRx,
      y: Math.sin(angle) * gRy,
      cls: hasOthers && tall ? "lbl-bottom" : radialLabelClass(angle),
    });
  });

  if (hasOthers) {
    const oCount = others.length;
    const oRx = tall ? Math.max(520, oCount * 22) : Math.max(320, oCount * 18);
    const oRy = tall ? Math.max(310, oCount * 13) : Math.max(195, oCount * 11);
    others.forEach((n, i) => {
      const angle = -Math.PI / 2 + (2 * Math.PI * i) / oCount;
      positions.set(n.id, {
        x: Math.cos(angle) * oRx,
        y: Math.sin(angle) * oRy,
        cls: radialLabelClass(angle),
      });
    });
  }

  return positions;
}

export default function SubgraphView({
  graph,
  tall = false,
}: {
  graph: Graph;
  tall?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null),
    cyRef = useRef<cytoscape.Core | null>(null),
    [selected, setSelected] = useState<Selected>(null);
  const [unit] = useUnit();

  useEffect(() => {
    setSelected(null);
    const positions = buildPositions(graph, tall);
    const cy = cytoscape({
      container: ref.current!,
      elements: [
        ...graph.nodes.map((n) => {
          const pos = positions.get(n.id) ?? { x: 0, y: 0, cls: "lbl-bottom" };
          return {
            data: { id: "n" + n.id, label: n.label, type: n.type },
            position: { x: pos.x, y: pos.y },
            classes: `${n.type} ${pos.cls}`,
          };
        }),
        ...graph.edges.map((e) => ({
          data: {
            id: "e" + e.id,
            color: getRelation(e.type).color,
            source: "n" + e.source,
            target: "n" + e.target,
          },
        })),
      ],
      layout: {
        name: "preset",
        fit: true,
        padding: 36,
      },
      style: [
        {
          selector: "node",
          style: {
            "background-color": "#b98f59",
            label: "data(label)",
            color: "#1f2421",
            "font-size": 11,
            "text-max-width": "120px",
            "text-wrap": "wrap",
            "text-background-color": "#f8f7f1",
            "text-background-opacity": 0.9,
            "text-background-padding": "2px",
            "text-background-shape": "roundrectangle",
            width: 14,
            height: 14,
          },
        },
        {
          selector: "node.Garment",
          style: {
            "background-color": "#30513e",
            width: 18,
            height: 18,
            "font-weight": 600,
          },
        },
        {
          selector: "node.lbl-right",
          style: {
            "text-halign": "right",
            "text-valign": "center",
            "text-margin-x": 7,
            "text-justification": "left",
          },
        },
        {
          selector: "node.lbl-left",
          style: {
            "text-halign": "left",
            "text-valign": "center",
            "text-margin-x": -7,
            "text-justification": "right",
          },
        },
        {
          selector: "node.lbl-top",
          style: {
            "text-halign": "center",
            "text-valign": "top",
            "text-margin-y": -6,
          },
        },
        {
          selector: "node.lbl-bottom",
          style: {
            "text-halign": "center",
            "text-valign": "bottom",
            "text-margin-y": 6,
          },
        },
        {
          selector: "edge",
          style: {
            width: 1.15,
            "line-color": "data(color)",
            "curve-style": "bezier",
            opacity: 0.36,
          },
        },
        {
          selector: ".dimmed",
          style: {
            opacity: 0.12,
          },
        },
        {
          selector: "node.highlighted",
          style: {
            opacity: 1,
            "border-width": 2,
            "border-color": "#1f3629",
          },
        },
        {
          selector: "edge.highlighted",
          style: {
            opacity: 0.95,
            width: 2.3,
          },
        },
        {
          selector: ":selected",
          style: {
            "background-color": "#284737",
            "line-color": "#284737",
            "border-width": 3,
            "border-color": "#182b20",
            opacity: 1,
          },
        },
      ],
    });
    cyRef.current = cy;

    function clearHighlight() {
      cy.elements().removeClass("dimmed highlighted");
    }

    cy.on("tap", "node", (evt) => {
      const target = evt.target;
      const id = target.id().slice(1);
      const node = graph.nodes.find((x) => x.id === id);
      clearHighlight();
      cy.elements().addClass("dimmed");
      target.closedNeighborhood().removeClass("dimmed").addClass("highlighted");
      if (node) setSelected({ kind: "node", item: node });
    });

    cy.on("tap", "edge", (evt) => {
      const target = evt.target;
      const id = target.id().slice(1);
      const edge = graph.edges.find((x) => x.id === id);
      clearHighlight();
      cy.elements().addClass("dimmed");
      target.removeClass("dimmed").addClass("highlighted");
      target.connectedNodes().removeClass("dimmed").addClass("highlighted");
      if (edge) setSelected({ kind: "edge", item: edge });
    });

    cy.on("tap", (evt) => {
      if (evt.target === cy) {
        clearHighlight();
        setSelected(null);
      }
    });

    return () => {
      cyRef.current = null;
      cy.destroy();
    };
  }, [graph, tall]);

  function selectEdgeById(edgeId: string) {
    const edge = graph.edges.find((x) => x.id === edgeId);
    if (!edge) return;
    setSelected({ kind: "edge", item: edge });
    const cy = cyRef.current;
    if (cy) {
      cy.elements().removeClass("dimmed highlighted");
      const el = cy.getElementById("e" + edge.id);
      if (el.length) {
        cy.elements().addClass("dimmed");
        el.removeClass("dimmed").addClass("highlighted");
        el.connectedNodes().removeClass("dimmed").addClass("highlighted");
      }
    }
  }

  const nodeLabel = (id: string) =>
    graph.nodes.find((n) => n.id === id)?.label ?? id;

  const edgeTypes = [...new Set(graph.edges.map((e) => e.type))];

  return (
    <section>
      <p className="muted">
        Tap a piece or line to see why they connect. Pinch or scroll to zoom.
      </p>
      <div className="edge-legend">
        {edgeTypes.map((t) => {
          const info = getRelation(t);
          return (
            <span key={t} title={`${t} — ${info.description}`}>
              <i style={{ background: info.color }} />
              {info.label}
            </span>
          );
        })}
      </div>
      <div className={"graph" + (tall ? " graph-tall" : "")} ref={ref} />
      <select
        aria-label="Inspect a connection"
        value={selected?.kind === "edge" ? selected.item.id : ""}
        onChange={(e) => {
          if (e.target.value) selectEdgeById(e.target.value);
        }}
      >
        <option value="">
          Inspect a connection
          {graph.edges.length > 50 ? " (first 50 shown)" : "…"}
        </option>
        {graph.edges.slice(0, 50).map((e) => (
          <option key={e.id} value={e.id}>
            {nodeLabel(e.source)} · {getRelation(e.type).label} ·{" "}
            {nodeLabel(e.target)}
          </option>
        ))}
      </select>
      {selected && (
        <div className="graph-inspector">
          {selected.kind === "edge" ? (
            <EdgeSummary
              edge={selected.item}
              sourceLabel={nodeLabel(selected.item.source)}
              targetLabel={nodeLabel(selected.item.target)}
              unit={unit}
            />
          ) : (
            <NodeSummary
              node={selected.item}
              connectionCount={
                graph.edges.filter(
                  (e) =>
                    e.source === selected.item.id ||
                    e.target === selected.item.id,
                ).length
              }
            />
          )}
        </div>
      )}
    </section>
  );
}

function EdgeSummary({
  edge,
  sourceLabel,
  targetLabel,
  unit,
}: {
  edge: Graph["edges"][number];
  sourceLabel: string;
  targetLabel: string;
  unit: "cm" | "in";
}) {
  const info = getRelation(edge.type);
  const props = edge.properties ?? {};
  const details: string[] = [];

  if (typeof props.chestEaseCm === "number") {
    details.push(`Chest ease: ${formatLength(props.chestEaseCm, unit)}`);
  }
  if (typeof props.lengthDeltaCm === "number") {
    const dir =
      props.lengthDeltaCm > 0
        ? "longer outer hem"
        : props.lengthDeltaCm < 0
          ? "shorter outer hem"
          : "matched hem";
    details.push(
      `Length difference: ${props.lengthDeltaCm > 0 ? "+" : props.lengthDeltaCm < 0 ? "−" : ""}${formatLength(Math.abs(props.lengthDeltaCm), unit)} (${dir})`,
    );
  }
  if (typeof props.reason === "string" && props.reason) {
    details.push(`Why: ${localizeCm(props.reason.replaceAll("_", " "), unit)}`);
  }
  if (Array.isArray(props.reasons) && props.reasons.length) {
    details.push(
      `Why: ${props.reasons.map((r) => localizeCm(String(r).replaceAll("_", " "), unit)).join(", ")}`,
    );
  }
  if (typeof props.scheme === "string" && props.scheme) {
    details.push(`Color pairing: ${props.scheme.replaceAll("_", " ")}`);
  }
  if (typeof props.score === "number") {
    details.push(`Match score: ${props.score.toFixed(1)}`);
  }
  if (typeof props.count === "number") {
    details.push(`Count: ${props.count}`);
  }

  return (
    <>
      <div className="row">
        <strong>
          {sourceLabel} → {targetLabel}
        </strong>
        <span className="relation-badge">
          <i style={{ background: info.color }} />
          {info.label}
        </span>
      </div>
      <p className="muted">{info.description}</p>
      {details.length > 0 && (
        <ul className="inspector-list">
          {details.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      <details className="raw-data">
        <summary>Raw graph data</summary>
        <pre>{JSON.stringify(edge, null, 2)}</pre>
      </details>
    </>
  );
}

function NodeSummary({
  node,
  connectionCount,
}: {
  node: Graph["nodes"][number];
  connectionCount: number;
}) {
  const props = node.properties ?? {};
  const subtitleParts: string[] = [];

  if (node.type === "Garment") {
    if (typeof props.slot === "string") {
      subtitleParts.push(slotLabel[props.slot] ?? title(props.slot));
    }
    if (typeof props.primaryColor === "string") {
      subtitleParts.push(capitalize(title(props.primaryColor)));
    }
    if (typeof props.fabric === "string" && props.fabric) {
      subtitleParts.push(props.fabric);
    }
    if (typeof props.fit === "string") {
      subtitleParts.push(`${title(props.fit)} fit`);
    }
  } else {
    subtitleParts.push(nodeTypeLabel[node.type] ?? node.type);
  }

  return (
    <>
      <div className="row">
        <strong>{node.label}</strong>
        <span className="relation-badge">
          {nodeTypeLabel[node.type] ?? node.type}
        </span>
      </div>
      <p className="muted">
        {subtitleParts.join(" · ")} — connected to {connectionCount}{" "}
        {connectionCount === 1 ? "link" : "links"} in this view.
      </p>
      <details className="raw-data">
        <summary>Raw graph data</summary>
        <pre>{JSON.stringify(node, null, 2)}</pre>
      </details>
    </>
  );
}
