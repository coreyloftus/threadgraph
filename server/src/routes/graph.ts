import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { normalize, type RelateStore } from "../db/relate.js";
import { graph } from "../db/graph.js";
const blocked =
  /\b(create|delete|detach|set|remove|merge|drop|alter|grant|deny|revoke|insert|transactions?|load|copy|use|begin|commit|rollback|start|stop|terminate|rename|enable|disable|foreach)\b/i;
export function graphRoutes(store: RelateStore) {
  const app = new Hono();
  app.get("/overview", async (c) =>
    c.json(
      await store.transaction((conn) => {
        const data = graph(conn);
        return {
          ...data,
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
    if (
      blocked.test(statement) ||
      /\bcall\b(?!\s*[(\{])/i.test(statement) ||
      statement.includes(";") ||
      !/^\s*(match|optional\s+match|with|return|unwind|show|explain|call|profile)\b/i.test(
        statement,
      )
    )
      throw new HTTPException(400, {
        message: "Use one read-only Cypher statement.",
      });
    try {
      const data = await store.transaction(
        (conn) => {
          const r = conn.query(statement, params);
          if (r.queryType !== "r") throw new Error("Read queries only");
          const { elapsedMs, parseMs, planMs, executeMs } = r.consume();
          return {
            columns: r.columns,
            rows: normalize(r.rows),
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
