import { rename, rm, access } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { randomUUID } from "node:crypto";
import { root } from "../config.js";
import type { ParamValue } from "@relate/relate";
import { RelateStore } from "../db/relate.js";
import { initSchema } from "../db/schema.js";
import { relate } from "./relateCli.js";
export async function exportBundle(source: string, destination: string) {
  await access(source);
  const temp = destination + "-" + randomUUID() + ".rl";
  try {
    if (!relate(["clone", source, temp])) {
      const src = new RelateStore(source, { readOnly: true }),
        dst = new RelateStore(temp);
      try {
        await initSchema(dst);
        await src.read((c) =>
          dst.transaction((d) => {
            d.query("MATCH (n) DETACH DELETE n");
            const ident = (s: string) => "`" + s.replaceAll("`", "``") + "`";
            const nodes = c.query(
              "MATCH (n) RETURN elementId(n) AS id,labels(n) AS labels,properties(n) AS p",
            ).rows;
            for (const n of nodes)
              d.query(
                "CREATE (n:" +
                  (n.labels as string[]).map(ident).join(":") +
                  ") SET n=$p,n._exportId=$id",
                { p: n.p as ParamValue, id: String(n.id) },
              );
            const edges = c.query(
              "MATCH (a)-[r]->(b) RETURN elementId(a) AS a,elementId(b) AS b,type(r) AS t,properties(r) AS p",
            ).rows;
            for (const e of edges)
              d.query(
                "MATCH (a {_exportId:$a}),(b {_exportId:$b}) CREATE (a)-[r:" +
                  ident(String(e.t)) +
                  "]->(b) SET r=$p",
                { a: String(e.a), b: String(e.b), p: e.p as ParamValue },
              );
            d.query("MATCH (n) REMOVE n._exportId");
          }),
        );
      } finally {
        await src.close();
        await dst.close();
      }
    }
    await rename(temp, destination);
  } finally {
    await rm(temp, { force: true });
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  await exportBundle(
    join(root, "data/wardrobe"),
    join(root, "data/demo-wardrobe.rl"),
  );
