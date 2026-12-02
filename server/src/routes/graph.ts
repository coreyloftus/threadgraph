import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { measured, type RelateStore } from "../db/relate.js";
import { graph } from "../db/graph.js";
const blocked =
  /\b(create|delete|detach|set|remove|merge|drop|alter|grant|deny|revoke|insert|transactions?|load|copy|use|begin|commit|rollback|start|stop|terminate|rename|enable|disable|foreach)\b/i;
function stripEmbeddings(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripEmbeddings);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k, v]) => k !== "embedding" || !Array.isArray(v))
        .map(([k, v]) => [k, stripEmbeddings(v)]),
    );
  return value;
}
export function graphRoutes(store: RelateStore) {
  const app = new Hono();
  app.get("/overview", async (c) =>
    c.json(
      await store.read((conn) => {
        const session = measured(conn);
        const data = graph(session);
        return {
          ...data,
          engineMetrics: session.engineMetrics,
          relationshipTypes: [...new Set(data.edges.map((e) => e.type))].sort(),
        };
      }),
    ),
  );
  app.post("/query", async (c) => {
    const { cypher, params } = z
      .strictObject({
        cypher: z.string().trim().min(1).max(20000),
        params: z.record(z.string(), z.json()).default({}),
      })
      .parse(await c.req.json());
    const statement = cypher.replace(/;\s*$/, "");
    const code = statement.replace(
      /'(?:\\[\s\S]|[^'\\])*'|"(?:\\[\s\S]|[^"\\])*"|`(?:``|[^`])*`|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g,
      " ",
    );
    if (
      blocked.test(code) ||
      /\bcall\b(?!\s*[(\{])/i.test(code) ||
      code.includes(";") ||
      !/^\s*(match|optional\s+match|with|return|unwind|show|explain|call|profile)\b/i.test(
        code,
      )
    )
      throw new HTTPException(400, {
        message: "Use one read-only Cypher statement.",
      });
    try {
      const data = await store.transaction(
        async (conn) => {
          conn.setStatementTimeout(3000);
          const r = await conn.queryAsync(statement, params);
          if (r.queryType !== "r") throw new Error("Read queries only");
          const { elapsedMs, parseMs, planMs, executeMs } = r.consume();
          return {
            columns: r.columns,
            rows: r.rows
              .slice(0, 500)
              .map((row) =>
                Object.fromEntries(
                  r.columns.map((column) => [
                    column,
                    stripEmbeddings(row[column]),
                  ]),
                ),
              ),
            truncated: r.rows.length > 500,
            elapsedMs,
            parseMs,
            planMs,
            executeMs,
            queryType: r.queryType,
          };
        },
        { rollback: true },
      );
      return c.json(data);
    } catch (error) {
      throw new HTTPException(400, {
        message: error instanceof Error ? error.message : "Invalid Cypher",
      });
    }
  });
  return app;
}
