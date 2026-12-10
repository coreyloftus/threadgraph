import { spawn, type ChildProcess } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { root } from "../config.js";
import { relateBin } from "./relateCli.js";

const APP_PORT = Number(process.env.DEMO_APP_PORT ?? 3001);
const MCP_PORT = Number(process.env.DEMO_MCP_PORT ?? 7475);
const APP_URL = `http://127.0.0.1:${APP_PORT}`;
const MCP_URL = `http://127.0.0.1:${MCP_PORT}/mcp`;
const DB_PATH = join(root, "data/wardrobe");
const TOKEN_PATH = join(root, "data/wardrobe.auth-token");

const QUERY = `MATCH (o:Garment {slot:'outerwear', waterResistant:true, available:true})
      -[r:LAYERS_OVER]->(m:Garment {name:'Burgundy Quarter-Zip', available:true})
      -[s:LAYERS_OVER]->(b:Garment {slot:'base_top', available:true})
WHERE all(g IN [o,m,b] WHERE
  EXISTS { MATCH (g)-[:SUITS]->(:Occasion {name:'date_night'}) }
  AND EXISTS { MATCH (g)-[:WEIGHT_FOR]->(:WeatherBand {name:'cool'}) })
RETURN o.name AS coat, b.name AS base,
       r.chestEaseCm AS outerEase, s.chestEaseCm AS midEase
ORDER BY outerEase DESC, midEase DESC, coat, base
LIMIT 1`;

async function appReady() {
  try {
    const r = await fetch(`${APP_URL}/api/garments`);
    return r.ok;
  } catch {
    return false;
  }
}

async function mcpHeaders() {
  const raw = (await readFile(TOKEN_PATH, "utf8")).trim();
  const auth = Buffer.from(raw, "utf8").toString("base64");
  return {
    Authorization: `Basic ${auth}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

async function mcpCall(method: string, params: Record<string, unknown>) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: await mcpHeaders(),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`MCP HTTP ${res.status}`);
  return (await res.json()) as {
    result?: { content?: { text?: string }[]; tools?: { name: string }[] };
    error?: { message?: string };
  };
}

async function mcpReady() {
  try {
    const r = await mcpCall("tools/list", {});
    return Boolean(r.result?.tools?.length);
  } catch {
    return false;
  }
}

type LayerRow = {
  coat: string;
  base: string;
  outerEase: number;
  midEase: number;
};

async function runLayerQuery(): Promise<{ row?: LayerRow; elapsedMs?: number }> {
  const res = await mcpCall("tools/call", {
    name: "read_cypher",
    arguments: { statement: QUERY },
  });
  const text = res.result?.content?.[0]?.text;
  if (!text) throw new Error("Empty MCP response");
  const parsed = JSON.parse(text) as {
    rows?: LayerRow[];
    elapsed_ms?: number;
  };
  return { row: parsed.rows?.[0], elapsedMs: parsed.elapsed_ms };
}

async function waitFor(check: () => Promise<boolean>, label: string, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check()) return;
    await delay(200);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

const spawned: ChildProcess[] = [];
function cleanup() {
  for (const child of spawned) {
    try {
      child.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
}
process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});

async function main() {
  const bin = relateBin();
  if (!bin) {
    throw new Error(
      "Install the Relate CLI first (curl -sSfL https://relatedb.ai/install.sh | bash).",
    );
  }

  if (!(await appReady())) {
    const app = spawn(process.execPath, [join(root, "server/dist/index.js")], {
      cwd: root,
      env: { ...process.env, PORT: String(APP_PORT), AI_MODE: "offline" },
      stdio: "ignore",
    });
    spawned.push(app);
    await waitFor(appReady, `Threadgraph server on ${APP_URL}`);
  }

  if (!(await mcpReady())) {
    const mcp = spawn(
      bin,
      [
        "serve",
        "--database",
        DB_PATH,
        "--read-only=live",
        "--mcp",
        String(MCP_PORT),
      ],
      { cwd: root, stdio: "ignore" },
    );
    spawned.push(mcp);
    await waitFor(mcpReady, `Relate MCP server on ${MCP_URL}`);
  }

  const body = (await (await fetch(`${APP_URL}/api/garments`)).json()) as
    | { garments?: { id: string; name: string; available: boolean }[] }
    | { id: string; name: string; available: boolean }[];
  const garments = Array.isArray(body) ? body : (body.garments ?? []);
  const shell = garments.find((g) => g.name === "Black Packable Rain Shell");
  if (!shell) {
    throw new Error(
      "Black Packable Rain Shell not found. Run `npm run seed` first.",
    );
  }
  const initiallyAvailable = shell.available;

  try {
    if (!initiallyAvailable) {
      await fetch(`${APP_URL}/api/garments/${shell.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ available: true }),
      });
      await delay(300);
    }

    const before = await runLayerQuery();
    console.log("\n=== Threadgraph Live Two-Process Relate MCP Demo ===");
    console.log(`Writer:   ${APP_URL} (Hono + @relate/relate)`);
    console.log(`Follower: ${MCP_URL} (relate serve --read-only=live --mcp)\n`);
    console.log(
      `1. BEFORE (fresh closet)  -> ${before.row?.coat} (+${before.row?.outerEase} cm) + ${before.row?.base} (+${before.row?.midEase} cm)  [${before.elapsedMs?.toFixed(2)} ms]`,
    );

    const t0 = performance.now();
    const patch = await fetch(`${APP_URL}/api/garments/${shell.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ available: false }),
    });
    if (!patch.ok) throw new Error(`PATCH failed: HTTP ${patch.status}`);
    console.log(
      "2. ACTION (web app API)   -> Sent Black Packable Rain Shell to laundry (WAL commit)",
    );

    let after = before;
    for (let i = 0; i < 25; i++) {
      await delay(150);
      after = await runLayerQuery();
      if (after.row?.coat && after.row.coat !== before.row?.coat) break;
    }
    const walMs = Math.round(performance.now() - t0);
    console.log(
      `3. AFTER  (same MCP call) -> ${after.row?.coat} (+${after.row?.outerEase} cm) + ${after.row?.base} (+${after.row?.midEase} cm)  [${after.elapsedMs?.toFixed(2)} ms, WAL synced in ${walMs} ms]\n`,
    );

    if (after.row?.coat !== "Olive Waxed Chore Jacket") {
      throw new Error(
        `Expected Olive Waxed Chore Jacket after laundry toggle, got ${after.row?.coat}`,
      );
    }
  } finally {
    await fetch(`${APP_URL}/api/garments/${shell.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ available: initiallyAvailable }),
    }).catch(() => {});
    cleanup();
  }
}

main().catch((err) => {
  cleanup();
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
