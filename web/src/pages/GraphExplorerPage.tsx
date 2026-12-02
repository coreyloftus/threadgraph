import { useMemo, useState } from "react";
import { api, useData, type Graph, type Metrics } from "../lib/api";
import { Pills, CypherDrawer } from "../components/UI";
import SubgraphView from "../components/SubgraphView";
const presets = {
  "Winter layering":
    "MATCH (o:Garment {slot:'outerwear'})-[a:LAYERS_OVER]->(m:Garment {slot:'mid_layer'})-[b:LAYERS_OVER]->(t:Garment) RETURN o.name AS outerwear,m.name AS mid,t.name AS base,a.chestEaseCm AS outerEase,b.chestEaseCm AS midEase ORDER BY outerEase DESC LIMIT 30",
  "Most versatile":
    "MATCH (g:Garment)-[r:LAYERS_OVER|PAIRS_WITH]-() RETURN g.name AS garment,count(r) AS connections ORDER BY connections DESC LIMIT 12",
  "Rain shell neighbors":
    "MATCH (shell:Garment {name:'Black Packable Rain Shell'}) WITH shell, shell.embedding AS vector MATCH (g:Garment) SEARCH g IN (VECTOR INDEX garment_embed FOR vector LIMIT 9) SCORE AS similarity WITH shell,g,similarity WHERE g.id <> shell.id RETURN similarity,g.name AS garment,g.waterResistant AS rainReady ORDER BY similarity DESC LIMIT 8",
  "Color harmonies":
    "MATCH (a:Color)-[h:HARMONIZES_WITH]->(b:Color) RETURN a.name AS color,b.name AS partner,h.scheme AS harmony ORDER BY color LIMIT 40",
  "Recent wear":
    "MATCH (g:Garment)<-[:INCLUDES]-(o:Outfit)-[:WORN_ON]->(w:WearEvent) RETURN w.date AS date,w.occasion AS occasion,collect(g.name) AS garments ORDER BY date DESC LIMIT 10",
};
type Result = Metrics & {
  rows: Record<string, unknown>[];
  columns: string[];
  truncated: boolean;
};
export default function GraphExplorerPage() {
  const { data, error } = useData<Graph & { relationshipTypes: string[] }>(
    "graph/overview",
  );
  const [enabled, S] = useState<string[]>([
      "LAYERS_OVER",
      "PROPORTION_PAIRS",
      "PAIRS_WITH",
      "WORN_WITH",
      "CLASHES_WITH",
    ]),
    [q, Q] = useState(presets["Winter layering"]),
    [result, R] = useState<Result>(),
    [executed, X] = useState(""),
    [msg, M] = useState("");
  const graph = useMemo(() => {
    if (!data) return;
    const edges = data.edges.filter((e) => enabled.includes(e.type));
    const connected = new Set(edges.flatMap((e) => [e.source, e.target]));
    return {
      edges,
      nodes: data.nodes.filter(
        (n) => n.type === "Garment" || connected.has(n.id),
      ),
    };
  }, [data, enabled]);
  async function run(query: string) {
    M("Running query…");
    Q(query);
    try {
      R(await api<Result>("graph/query", { cypher: query }));
      X(query);
      M("");
    } catch (e) {
      R(undefined);
      M(String(e));
    }
  }
  return (
    <>
      <header>
        <h1>Graph explorer</h1>
        <p>Inspect the relationships behind your wardrobe.</p>
      </header>
      <section className="card">
        <h2>Closet graph</h2>
        {error}
        {data && graph && (
          <>
            <Pills
              values={data.relationshipTypes}
              selected={data.relationshipTypes.filter((x) =>
                enabled.includes(x),
              )}
              change={(x) =>
                S(
                  enabled.includes(x)
                    ? enabled.filter((v) => v !== x)
                    : [...enabled, x],
                )
              }
            />
            <SubgraphView graph={graph} />
          </>
        )}
      </section>
      <section className="card">
        <h2>Live Cypher console</h2>
        <div className="pills">
          {Object.entries(presets).map(([label, v]) => (
            <button
              disabled={msg === "Running query…"}
              onClick={() => run(v)}
              key={label}
            >
              {label}
            </button>
          ))}
        </div>
        <textarea
          aria-label="Cypher query"
          value={q}
          onChange={(e) => Q(e.target.value)}
        />
        <button
          className="primary"
          disabled={msg === "Running query…"}
          onClick={() => run(q)}
        >
          Run query
        </button>
        <p role="status">{msg}</p>
        {result && (
          <>
            <div className="tablewrap">
              <table>
                <thead>
                  <tr>
                    {result.columns.map((c) => (
                      <th key={c}>{c}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((row, i) => (
                    <tr key={i}>
                      {result.columns.map((c) => (
                        <td key={c}>
                          {typeof row[c] === "object"
                            ? JSON.stringify(row[c])
                            : String(row[c] ?? "")}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p>
              {result.rows.length} rows{result.truncated ? " (truncated)" : ""}
            </p>
            <CypherDrawer query={executed} m={result} />
          </>
        )}
      </section>
    </>
  );
}
