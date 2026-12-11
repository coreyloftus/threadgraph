# Threadgraph

Threadgraph builds outfits from the clothes you own and their flat measurements — powered solely by embedded **Relate by Neo4j**. Try a rainy autumn coffee date, open **Outfits → Your outfits → See the scores and connections → Inspect a connection**, and select a **Layers over** edge to see the exact chest ease behind the pick.

**Demo video (1:57):** [Watch on YouTube](https://youtu.be/wtTh8QEY75A)

![Threadgraph Outfit Studio with selected Relate Layers over edge](docs/hero-outfit.png)

## 30-second quickstart

Tested on Node.js 24 (Node 22+ supported) and npm. From the repository root:

```sh
npm install && npm run seed && npm run dev
```

Open **http://localhost:5173**. Vite proxies the API and garment photos to Hono on port 3001. For a single process, run `npm start` and open **http://localhost:3001**. Start builds the frontend and auto-seeds a 24-garment demo wardrobe when ./data/wardrobe is empty. No API key is required. The app has no authentication and is intended for local use or a trusted LAN. The explicit seed command replaces the local demo wardrobe, so stop the server before reseeding.

The offline mode includes photo drafts, deterministic 256-dimensional hashed attribute vectors, and stylist notes derived from graph properties. Copy your optional Google Gemini `GEMINI_API_KEY` into a root `.env` to enable online AI via `@google/genai` (`gemini-2.5-flash` for garment intake and stylist notes, `gemini-embedding-001` for 256-dim embeddings, and configurable `gemini-2.5-flash-image` for optional try-on lookbooks). Seed with the same AI settings you use for recommendations. Set `AI_MODE=offline` to force local processing.

## Architecture

```text
React 19 + Vite + Tailwind       Cytoscape inspector
            |                          |
            +--------- JSON API -------+
                          |
                      Hono / Node
                          |
      +-------------------+-------------------+
      |                   |                   |
   Garment intake     Outfit ranking      Closet insights
   Photo + tags       Wear + feedback     Gaps + capsule
      |                   |                   |
      +-------------------+-------------------+
                          |
                  Embedded Relate store
                    data/wardrobe/
                     /          \
           clone to .rl       read-only MCP
```

### Graph data model

```text
Garment --HAS_COLOR--> Color --HARMONIZES_WITH--> Color
        --SUITS------> Occasion
        --WEIGHT_FOR-> WeatherBand
        --LAYERS_OVER / PROPORTION_PAIRS / PAIRS_WITH--> Garment
        --WORN_WITH / USER_LIKES_PAIR / CLASHES_WITH---> Garment
Outfit  --INCLUDES---> Garment
        --WORN_ON----> WearEvent
```

The 58.5 cm Harrington and 58 cm zip hoodie leave only 0.5 cm of flat chest ease. That pair misses the 2.5 cm outer-over-mid minimum. The same jacket’s 64 cm length earns a high-rise proportion match with the 31 cm-rise olive chinos.

## How it uses Relate

**Storage mode (persistent directory + single-file `.rl` bundles).** Threadgraph runs on an embedded local Relate directory store (`data/wardrobe/`) at runtime so the web app and live read-only MCP follower (`relate serve --read-only=live --mcp`) share one WAL with zero external server. It also exports portable single-file `.rl` bundles (`data/demo-wardrobe.rl` and `data/friend-closet.rl`) so judges can inspect the 66-node / 763-relationship graph directly and users can borrow or share a closet as one file.

**Outfit ranking.** The vector index retrieves available bases. The same query traverses measured layers, checks trouser and footwear compatibility, excludes clashes, and scores the remaining paths. This executable fragment accepts the app’s 256-dimensional `$queryVector`. Each result page exposes the full executed query and engine timings.

```cypher
MATCH (base:Garment)
SEARCH base IN (VECTOR INDEX garment_embed FOR $queryVector
  WHERE base.available = true AND base.slot = 'base_top' LIMIT 30)
SCORE AS similarity
MATCH path=(base)<-[:LAYERS_OVER*0..2]-(shell:Garment)
WHERE all(n IN nodes(path) WHERE n.available)
RETURN base.name, shell.name, similarity, length(path)
ORDER BY similarity DESC LIMIT 10
```

**Mix & Match Flipbook (`POST /api/outfits/flipbook`).** Switch to **Mix & Match Flipbook** on **Outfits** to flip horizontal garment bands — hat on top, **outer Coat arrows + inner Shirt arrows** (plus inline **Sweater** and **Tie / Scarf** steppers) on the torso, pants in the middle, and shoes on the bottom. With **Graph-matched only** locked on, every arrow cycles only pieces Relate proves fit and harmonize (`LAYERS_OVER`, `PROPORTION_PAIRS`, `PAIRS_WITH`, zero `CLASHES_WITH`) in ~1–2 ms; unlock **Free mix** to experiment freely and see live chest-ease or clash warnings.

![Threadgraph Mix and Match Flipbook Studio](docs/flipbook-studio.png)

**Fitting room (Poshmark/Depop buy checker + live size slider).** Open **Try on** (`/try`) to paste/upload a Poshmark or Depop screenshot or describe a find in plain English (with flat measurements in inches or cm). `POST /api/try-on/evaluate` extracts the garment, runs a rolled-back Relate transaction (~65–97 ms), and returns a graph-backed **Buy Confidence (0–100%)** verdict showing whether it is a missing piece, how many pieces and outfits it maps to, any physical fit conflicts, and vector similarity against pieces you already own. Or pick the Navy Unstructured Blazer from the shop rack and slide from Size S (57 cm) to XL (60.5 cm) to watch unlocked outfits jump from **54 to 288** with zero bytes written.

![Threadgraph Fitting Room rolled-back Relate what-if](docs/fitting-room.png)

**Sell / donate overlap advisor (rolled-back `DETACH DELETE`).** Switch to **Sell / donate** on `/try` (`GET /api/declutter`). Relate scores every garment you own by vector similarity overlap with siblings in the same slot, zero broken occasion–weather coverage, and wear history. Click **Simulate removing** (`POST /api/declutter/simulate`) to run a rolled-back `DETACH DELETE` (`Nodes 66 → 65 → 66`) that proves exactly how many outfits remain and confirms zero coverage gaps before you sell or donate anything.

**Borrow a closet (`.rl` portability).** Switch to **Borrow a closet (.rl)** on `/try` and click **Open Sam's Closet (demo .rl)** (backed by the committed `data/friend-closet.rl`) or upload any `.rl` file. Threadgraph opens both embedded Relate stores in one process (the friend's file read-only), runs each borrowed piece in a rolled-back transaction against your closet, and leaves both `.rl` files unchanged. Click **Download my closet (.rl)** (`GET /api/closet.rl`) to share your own closet as a single file.

**Gap finder.** The service runs `UNWIND $items AS item CREATE (g:Garment:Virtual) SET g += item` inside a rolled-back transaction. It computes the candidate’s real edges, enumerates complete paths that include it, and counts distinct outfits before returning its measurements.

**Capsule packing.** The catalog query gets full compatible paths for the requested occasion and weather cells. Its per-path score includes this subquery:

```cypher
CALL (pieces) {
  UNWIND pieces AS a
  MATCH (a)-[r:PAIRS_WITH]->(b) WHERE b IN pieces
  RETURN sum(r.score) AS pairStrength
}
```

A greedy set-cover pass uses those paths to cover trip conditions within the item budget. The packing list includes a schedule, distinct outfits per garment, and any uncovered conditions.

## For judges: inspect the persistent Relate store

The committed single-file store (`data/demo-wardrobe.rl`) contains 66 nodes and 763 relationships (24 garments, six wear events, three example lookbooks, 60 `LAYERS_OVER` edges, and one explicit pair clash). The 24 local illustrations work without image hosting. The following commands use the Relate CLI:

```sh
curl -sSfL https://relatedb.ai/install.sh | bash
export PATH="$HOME/.local/bin:$PATH"
relate --read-only -d ./data/demo-wardrobe.rl "MATCH (n) WITH count(n) AS nodes MATCH ()-[r]->() RETURN nodes, count(r) AS edges"
relate --read-only -d ./data/demo-wardrobe.rl "MATCH (g:Garment) RETURN g.slot,count(*) ORDER BY g.slot"
relate --read-only -d ./data/demo-wardrobe.rl "MATCH ()-[r:LAYERS_OVER]->() RETURN count(r) AS edges,avg(r.chestEaseCm) AS avgEaseCm"
relate --read-only -d ./data/demo-wardrobe.rl "MATCH (o:Garment {category:'harrington'})-[r:PROPORTION_PAIRS]->(b:Garment {category:'chinos'}) RETURN o.name,b.name,r.reason"
```

Run `npm run seed && npm run export-bundle` before committing `data/demo-wardrobe.rl`. The exporter writes through the embedded `@relate/relate` SDK so the bundle opens cleanly in both the pinned SDK and newer Relate CLIs.

### Connect an MCP client (live laundry demo)

Run the one-command live two-process replay (requires the Relate CLI installed above):

```sh
npm run demo:mcp
```

It queries `relate serve --read-only=live --mcp`, sends the Black Packable Rain Shell to laundry via Threadgraph's API, waits for the WAL follower, runs the exact same MCP query again to confirm the flip to the Olive Waxed Chore Jacket (`+4.5 cm` ease), and restores the closet. Full manual steps and Claude Code setup live in **[docs/judge-mcp.md](docs/judge-mcp.md)**.

With the seeded app running on the default store path (`./data/wardrobe`), use a second terminal:

```sh
npm run mcp
```

The CLI follows commits on the live store in read-only mode and serves streamable HTTP on loopback port 7475. The script prints the client configuration. With default Relate authentication, export the generated credential in the shell that launches your MCP client:

```sh
export THREADGRAPH_BASIC="$(tr -d '\n' < data/wardrobe.auth-token | base64 | tr -d '\n')"
```

Register the live server with Claude Code from that shell:

```sh
claude mcp add --transport http threadgraph http://127.0.0.1:7475/mcp --header "Authorization: Basic ${THREADGRAPH_BASIC}"
```

Use `Basic ${THREADGRAPH_BASIC}` as the Authorization header in clients supporting environment substitution. If you supplied `RELATE_AUTH`, encode that credential instead.

## Verification

```sh
npm test
npm --workspace server run typecheck
npm --workspace web run typecheck
npm run build
```

## Assets, licenses, and AI assistance

The demo wardrobe and flat-lay SVGs were created for Threadgraph. The generator is in `server/src/services/flatLay.ts`. Third-party packages retain their respective licenses, including Cytoscape.js (MIT) and Lucide icons (ISC). AI coding assistants contributed substantially to implementation, illustration generation code, tests, UX refinements, and documentation. Google Gemini (`@google/genai`, requiring a user- or judge-supplied `GEMINI_API_KEY`) is optional at runtime.

### Editorial lookbooks

Each recommendation includes a zero-key fabric swatch board with textile codes and colors from Relate. Three pre-generated example portraits in `data/photos/lookbooks/` illustrate the default rainy coffee date outfits. Seeding links each example portrait to its garments.

Optionally upload a try-on reference in Outfit Studio (stored on this local server). With `GEMINI_API_KEY` and online AI enabled, Generate Lookbook sends the uploaded reference and garment details/photos to Google Gemini (`gemini-2.5-flash-image`, overridable via `GEMINI_IMAGE_MODEL`). Generated portraits stay on disk and Relate caches them by garment set and reference photo version. Remove deletes the reference photo; previously generated portraits remain on disk.
