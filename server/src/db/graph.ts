import type { Connection, NodeValue, RelationshipValue } from "@relate/relate";
export function graph(c: Connection, ids?: string[], colors = false) {
  const select = ids
    ? `WHERE n.id IN $ids ${colors ? "OR EXISTS { MATCH (g:Garment)-[:HAS_COLOR]->(n) WHERE g.id IN $ids }" : ""}`
    : "";
  const raw = c
    .query(`MATCH (n) ${select} RETURN n`, { ids: ids ?? [] })
    .rows.map((row) => row.n as NodeValue);
  const keys = new Map(
    raw.map((n) => [n.elementId, String(n.properties.id ?? n.elementId)]),
  );
  const nodes = raw.map((n) => {
    const { embedding, ...properties } = n.properties;
    return {
      id: keys.get(n.elementId)!,
      type: n.labels[0],
      label: String(properties.name ?? properties.date ?? properties.id),
      properties,
    };
  });
  const edges = c
    .query(
      `MATCH (a)-[r]->(b) ${ids ? "WHERE elementId(a) IN $keys AND elementId(b) IN $keys" : ""} RETURN r`,
      { keys: [...keys.keys()] },
    )
    .rows.map((row) => {
      const r = row.r as RelationshipValue;
      return {
        id: r.elementId,
        source: keys.get(r.startElementId)!,
        target: keys.get(r.endElementId)!,
        type: r.type,
        properties: r.properties,
      };
    });
  return { nodes, edges };
}
