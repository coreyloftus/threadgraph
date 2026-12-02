# ThreadGraph — Personal Wardrobe & Outfit Graph App (Relate by Neo4j Hackathon)

## 1. Instructions to the Executing Agent

- **Read this entire document before writing any code.** Every architecture call, graph schema detail, Relate engine constraint, and verification gate is self-contained here.
- **Work autonomously.** Make reasonable engineering decisions without stopping to ask the user. Items labeled **Locked** are non-negotiable (do not relitigate); items labeled **Recommended** may be overridden with a documented reason in code comments or the final PR description.
- **Conductor / Coder workflow (Neon + Astra):** Execute the Implementation Plan strictly in step order (Steps 1 → 7). Each step must leave the workspace building and passing checks before advancing to the next step. Keep commits scoped cleanly per step or logical milestone.
- **Git & PR finish:** Initialize a git repository if none exists (initial commit on `main` if bootstrapping from an empty directory), then do feature work on a fresh branch (e.g. `feat/threadgraph-mvp`) branched from `dev` if a `dev` branch exists, otherwise `main`. Use Conventional Commits (`feat:`, `fix:`, `docs:`, `test:`, `chore:`). When all Verification checks pass, open a PR (or report the ready branch and commit SHA if no git remote is configured yet).
- **Relate engine rule:** Install the `relate` CLI (`curl -sSfL https://relatedb.ai/install.sh | bash`) if not present in `PATH`, and consult `@relate/relate`'s bundled TypeScript definitions / `relate skill install` whenever verifying Cypher 25 or vector syntax. Never introduce Neo4j Server, Docker, Postgres, or SQLite — **Relate is the sole database**.

---

## 2. Goal

Build **ThreadGraph**, a local-first, mobile-friendly wardrobe and outfit recommendation PWA backed by **Relate by Neo4j** (`@relate/relate`), targeting the **Relate by Neo4j Hackathon ("Context, Connected" — submission deadline Friday, December 11, 2026)**. Users photograph garments from their phone or desktop, let Gemini Vision auto-extract structured attributes and style embeddings while recording exact garment measurements (pit-to-pit chest, length, waist, inseam, rise, sleeve, shoulder), and query a connected wardrobe graph that computes physical layering fit (`LAYERS_OVER`), silhouette proportions (`PROPORTION_PAIRS`), color-theory harmony (`HARMONIZES_WITH`), wear cooldowns, and feedback edges. Every outfit recommendation is assembled by **hybrid vector + multi-hop Cypher traversal inside Relate** — never by dumping the closet JSON into an LLM prompt — and ships with an explainable subgraph view, a Wardrobe Gap Finder, a Trip Capsule Packer, a live `relate serve --read-only=live --mcp` endpoint for external AI agents, and a pre-seeded persistent `data/demo-wardrobe.rl` bundle that hackathon judges can inspect immediately without an API key.

---

## 3. Context & Constraints

### Hackathon Judging Alignment (Locked)
Devpost judges score equally across five criteria: **Creativity, Usefulness, Completeness, Clarity, and Use of Connected Context**.
- **Connected Context must do the real work:** Candidate outfits, layering validity, proportion matching, capsule packing, and gap analysis MUST execute as Cypher queries in Relate. Gemini only handles (a) multimodal photo extraction + text/style embedding generation at intake, and (b) optional short natural-language styling commentary grounded strictly in the returned Cypher subgraph paths.
- **Zero-key judgeability:** The app MUST run end-to-end out of the box with no API keys set, backed by a pre-seeded 24-garment demo wardrobe (`data/wardrobe` and `data/demo-wardrobe.rl`) and a deterministic local fallback extractor/embedder.
- **Inspectable persistent Relate store:** Commit `data/demo-wardrobe.rl` (single-file bundle) plus a deterministic seed script (`npm run seed`) that populates `data/wardrobe/` (native directory store) and exports `data/demo-wardrobe.rl`.
- **Submission checklist:** README must document setup, architecture, Cypher queries, `relate` CLI inspection commands, data/asset licenses, disclosure of AI-assisted development, and a reminder to add the required GitHub topic tag **`relate`**.

### Tech Stack
| Layer | Choice | Status | Notes |
| --- | --- | --- | --- |
| Graph Database | `@relate/relate` (Node.js native C ABI v2 binding) | **Locked** | Single embedded database. No Docker, no Neo4j Server, no SQLite/Postgres. |
| Storage Layout | Native directory `./data/wardrobe` at runtime + exported `./data/demo-wardrobe.rl` bundle | **Locked** | Directory layout enables `relate serve --database ./data/wardrobe --read-only=live --mcp 7475` concurrently while the app runs. |
| Backend Runtime | Node.js 20+ + TypeScript + Hono (`@hono/node-server`) | **Recommended** | Single-process HTTP server. Do **not** use Next.js App Router/dev workers (multi-process/HMR reloads conflict with Relate's single-process WAL). |
| Frontend | React 19 + Vite + TypeScript + Tailwind CSS v4 + PWA manifest | **Recommended** | Mobile-first responsive UI (`capture="environment"` camera input on phones over LAN, rich desktop split-pane). |
| Graph Visualization | Cytoscape.js (`cytoscape`) or lightweight React Flow / custom SVG force layout | **Recommended** | Must render both the per-outfit "Why this works" mini-subgraph and the full interactive closet graph. |
| AI Vision / Embeddings / Stylist | `@google/genai` (Gemini `gemini-2.5-flash` for vision + stylist copy, `gemini-embedding-001` or `text-embedding-004` reduced/sliced to 256 dims) with deterministic offline fallback | **Recommended** | Configured via `GEMINI_API_KEY`. When unset (or `AI_MODE=offline`), fallback produces deterministic color/tag extraction + normalized 256-dim attribute vector so all vector+graph queries still work identically. |
| Validation & Testing | `zod`, `vitest`, `tsx`, Playwright (for E2E verification) | **Recommended** | Strict runtime validation on all API payloads and Gemini JSON outputs. |

### Relate Engine Constraints (Locked — verified against Relate `1.5.1`)
1. **Single-process writer:** A directory-backed Relate store is opened by **one process** for writes. Create a single process-wide `Database.open(storePath)` instance in `server/src/db/relate.ts` and wrap all write transactions in a serialized async mutex (`withWriteLock`) so concurrent HTTP requests never trigger a WAL `write-write conflict`.
2. **Concurrent live MCP/CLI reads:** External agents or judges read the live app store via `relate serve --database ./data/wardrobe --read-only=live --mcp 7475` (follows WAL without taking write ownership).
3. **JavaScript client API (`@relate/relate`):**
   - `import { Database } from "@relate/relate"`
   - `const db = Database.open(uri)` (or `Database.open(uri, { readOnly: true })` / `Database.open(":memory:")`)
   - `const conn = db.connect()`
   - `conn.query(cypher, params)` / `await conn.queryAsync(cypher, params)`
   - Read engine timing via `const summary = result.consume(); summary.elapsedMs` (`parseMs`, `planMs`, `executeMs`) — expose this in every query response so the UI displays live Relate engine timing!
   - `Int64` policy: integers within `±2^53 - 1` decode to JS `number`, larger ones to `bigint`. Convert any `bigint` cleanly before JSON serialization.
   - `elementId` is the stable entity identifier (`WHERE elementId(g) = $id`); also store an explicit UUID `g.id` with a uniqueness constraint for portable references across `.rl` clones.
4. **Vector Search syntax:**
   - Store `embedding` as a plain float array (`number[]`, fixed length `256`) on `:Garment` nodes.
   - Index DDL:
     ```cypher
     CREATE VECTOR INDEX garment_embed FOR (g:Garment) ON g.embedding WITH [g.slot, g.available];
     ```
   - Indexed query syntax (note `SCORE AS` is required; filter properties MUST appear in `WITH [...]`):
     ```cypher
     MATCH (g:Garment)
     SEARCH g IN (VECTOR INDEX garment_embed FOR $queryVector WHERE g.available = true LIMIT 20)
     SCORE AS similarity
     RETURN g, similarity;
     ```
   - Fallback / non-indexed scoring: `vector.similarity.cosine(g.embedding, $queryVector)` (rebounded to `[0, 1]`).
   - Verify exact `CREATE VECTOR INDEX` DDL support on the installed `@relate/relate` version in Step 1's test suite; if `IF NOT EXISTS` is unsupported on vector indexes, check `SHOW INDEXES` before creating.

### Architecture Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│  Browser / Phone PWA (Vite + React + Tailwind)                          │
│  • Camera / Photo Upload + Guided Measurements (cm / in)                │
│  • "What to Wear" Builder + Explainable Subgraph + Cypher Inspector     │
│  • Wardrobe Insights (Gap Finder, Capsule Packer, Wear History)         │
│  • Interactive Full Closet Graph Explorer                               │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ REST JSON + Multipart (/api/*)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Single-Process Node/TS API Server (Hono, port 3001)                    │
│  • Photo Store (./data/photos/<uuid>.webp)                              │
│  • AI Service (Gemini Vision + Embeddings | Deterministic Offline Mode) │
│  • Measurement & Compatibility Synthesizer (ease, hem, silhouette, color)│
│  • Outfit Recommendation Engine (Hybrid Vector + Multi-Hop Cypher)      │
│  • Write Mutex around singleton @relate/relate Database                 │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ In-process C ABI v2 (zero network hop)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Relate Embedded Graph Store (./data/wardrobe)                          │
│  • WAL + Parquet checkpoints  ──►  exported ./data/demo-wardrobe.rl     │
└───────────────────────────────┬─────────────────────────────────────────┘
                                │ --read-only=live (WAL follower)
┌───────────────────────────────▼─────────────────────────────────────────┐
│  Optional MCP Sidecar: `relate serve --database ./data/wardrobe         │
│                         --read-only=live --mcp 7475`                    │
│  (External AI agents query the live closet graph directly)              │
└─────────────────────────────────────────────────────────────────────────┘
```

### What NOT to Touch / Avoid
- Do **not** add external database servers (Docker, Neo4j Server, Postgres, SQLite, Redis, Pinecone).
- Do **not** build multi-user auth, login screens, OAuth, or cloud storage buckets — ThreadGraph is local-first single-owner by design.
- Do **not** call an LLM with a raw dump of all garments to pick outfits; outfits must be scored and constrained by Cypher queries in Relate.
- Do **not** require `GEMINI_API_KEY` to boot the app, run tests, or run the seeded demo.

---

## 4. Non-Goals

- **No computer-vision ruler / ARKit / LiDAR measurement inference in v1.** Measurements are entered via a fast guided measurement UI with clear flat-lay SVG diagrams (optional AI *size-label / fit guess* pre-fill is fine, clearly marked as editable estimates, never pretending pixel math is millimeter-accurate).
- **No e-commerce scraping, affiliate links, or brand catalogs.** Gap Finder recommends *structured garment specs* (slot, color family, weight, target chest/waist measurements, formality) computed from the user's own graph, not shopping ads.
- **No live third-party weather API key requirement.** Weather conditions (`cold`, `cool`, `mild`, `warm`, `hot`, plus `rain`) are selected directly in the UI (with a quick 1-click preset bar); optional Open-Meteo (keyless) autofill is allowed only if gracefully optional and never relied upon in tests.
- **No social sharing, multi-tenant closets, or cloud sync.** Portability is handled by the local `.rl` graph file.
- **No native iOS/Android binaries.** Mobile camera intake works via the responsive PWA (`<input type="file" accept="image/*" capture="environment">`) over local Wi-Fi or localhost.

---

## 5. Implementation Plan

### Project Directory Layout

```text
threadgraph/                     # Repo root (or current workspace root)
├── package.json                 # npm workspaces: ["server", "web"] + root scripts
├── .env.example                 # GEMINI_API_KEY=, RELATE_DB_PATH=, PORT=
├── README.md                    # Hackathon submission README + judge guide
├── data/
│   ├── photos/                  # Uploaded + demo garment images (.webp / .svg)
│   ├── wardrobe/                # Live Relate native directory store (gitignored or seeded)
│   └── demo-wardrobe.rl         # Committed persistent single-file Relate bundle for judges
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts             # Hono HTTP server + static web/photo serving
│       ├── config.ts            # Env parsing (RELATE_DB_PATH, GEMINI_API_KEY, AI_MODE)
│       ├── db/
│       │   ├── relate.ts        # Singleton Database, write mutex, query runner + timings
│       │   ├── schema.ts        # Constraints, vector index, reference taxonomy seed
│       │   └── queries.ts       # Parameterized Cypher query builders
│       ├── domain/
│       │   ├── types.ts         # Zod schemas + TS types for garments, measurements, outfits
│       │   ├── colorTheory.ts   # Color taxonomy + harmony graph rules (analogous, comp, neutral)
│       │   ├── fitPhysics.ts    # Measurement-based LAYERS_OVER + PROPORTION_PAIRS engine
│       │   └── embeddings.ts    # Deterministic 256-dim fallback vector + cosine helpers
│       ├── services/
│       │   ├── aiService.ts     # Gemini Vision extraction, embeddings, grounded stylist copy
│       │   ├── garmentService.ts# CRUD, photo persistence, automatic graph edge synthesis
│       │   ├── outfitService.ts # Hybrid Vector + Multi-Hop Cypher recommender + subgraph builder
│       │   ├── insightsService.ts # Gap Finder, Trip Capsule Packer, Orphan & Wear stats
│       │   └── seedService.ts   # 24-garment realistic closet + wear history seeder + .rl export
│       ├── routes/
│       │   ├── garments.ts      # /api/garments (list, get, create/photo, analyze, patch, delete)
│       │   ├── outfits.ts       # /api/outfits/recommend, /api/outfits/log, /api/outfits/feedback
│       │   ├── insights.ts      # /api/insights/gaps, /api/insights/capsule, /api/insights/stats
│       │   └── graph.ts         # /api/graph/overview, /api/graph/query (read-only Cypher explorer)
│       └── scripts/
│           ├── seed.ts          # CLI: npm run seed
│           └── exportBundle.ts  # CLI: npm run export-bundle
└── web/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── index.html
    ├── public/
    │   └── manifest.webmanifest # PWA manifest + app icon
    └── src/
        ├── main.tsx
        ├── App.tsx              # Bottom-nav (mobile) / sidebar (desktop) shell
        ├── lib/api.ts           # Typed API client
        ├── components/
        │   ├── GarmentCard.tsx
        │   ├── MeasurementGuide.tsx  # Slot-specific flat-lay measurement SVG + cm/in toggle
        │   ├── SubgraphView.tsx      # Interactive Cytoscape/SVG subgraph for outfit explanation
        │   ├── CypherDrawer.tsx      # Expandable live Cypher + Relate elapsedMs badge
        │   └── OutfitCard.tsx        # Visual layered outfit card + Wear / Thumbs Up / Down
        └── pages/
            ├── ClosetPage.tsx        # Filterable closet grid, laundry toggle, detail/edit drawer
            ├── AddGarmentPage.tsx    # Camera/upload -> AI auto-tag -> guided measurements -> save
            ├── RecommendPage.tsx     # Prompt + occasion + weather + anchor item -> ranked outfits
            ├── InsightsPage.tsx      # Wardrobe Gap Finder + Trip Capsule Packer + wear analytics
            └── GraphExplorerPage.tsx # Full interactive closet graph + preset Cypher queries
```

---

### Step 1: Workspace Scaffold & Relate Engine Layer
**Files to create:**
- `package.json`, `.env.example`, `.gitignore`
- `server/package.json`, `server/tsconfig.json`, `server/src/config.ts`
- `server/src/db/relate.ts`, `server/src/db/schema.ts`
- `server/tests/relate.test.ts`

**Requirements:**
1. Set up npm workspaces (`server`, `web`) with root scripts: `dev`, `build`, `test`, `seed`, `export-bundle`, `mcp`.
2. In `server/src/db/relate.ts`:
   - Export `RelateStore` wrapping a singleton `Database.open(dbPath)`.
   - Support `":memory:"` for tests and native directory `./data/wardrobe` for runtime.
   - Implement a serialized async write queue (`withWriteLock`) so concurrent writes never collide on WAL append.
   - Export `runQuery<T>(cypher, params, { write?: boolean })` returning `{ rows, stats, elapsedMs, parseMs, planMs, executeMs, cypher }` — normalize any `bigint` values safely to `number` (or string if outside safe integer range) so JSON responses never throw.
   - Register `SIGINT` / `SIGTERM` graceful shutdown closing the Relate database cleanly.
3. In `server/src/db/schema.ts`:
   - Create uniqueness constraints on `Garment.id`, `Color.name`, `Occasion.name`, `WeatherBand.name`, `Outfit.id`, `WearEvent.id`.
   - Create vector index `garment_embed` on `(g:Garment)` `g.embedding` `WITH [g.slot, g.available]` (guard idempotently via `SHOW INDEXES`).
   - Seed the static reference taxonomy nodes and edges:
     - **16 `Color` nodes** (`black`, `white`, `cream`, `gray`, `charcoal`, `navy`, `indigo`, `light_blue`, `olive`, `forest`, `tan`, `camel`, `brown`, `burgundy`, `terracotta`, `mustard`) with hex codes, temperature (`warm` | `cool` | `neutral`), and lightness (`dark` | `mid` | `light`), connected by directional/symmetric `[:HARMONIZES_WITH {scheme, strength}]` edges (`neutral_anchor` 0.95, `monochrome` 0.85, `analogous` 0.90, `earth_tone` 0.92, `complementary` 0.82) and explicit `[:CLASHES_WITH_COLOR {reason}]` edges where appropriate (e.g., `navy`–`black` low contrast warning unless textured).
     - **6 `Occasion` nodes**: `casual`, `smart_casual`, `work`, `date_night`, `athletic`, `formal` (with formality rank `1..5`).
     - **5 `WeatherBand` nodes**: `cold` (<5°C), `cool` (5–14°C), `mild` (15–21°C), `warm` (22–28°C), `hot` (>28°C).
4. Write `server/tests/relate.test.ts` verifying in-memory open, schema idempotency, vector index creation + `SEARCH` query, and `elapsedMs` reporting.

---

### Step 2: Domain Model, Fit Physics & Automatic Graph Edge Synthesizer
**Files to create:**
- `server/src/domain/types.ts`
- `server/src/domain/colorTheory.ts`
- `server/src/domain/fitPhysics.ts`
- `server/src/domain/embeddings.ts`
- `server/tests/fitPhysics.test.ts`

**Requirements:**
1. **Garment Node Schema (`:Garment`):**
   - Identity & media: `id` (UUID), `name`, `brand` (optional), `photoUrl` (`/photos/<file>`), `notes`.
   - Classification:
     - `slot`: `'base_top' | 'mid_layer' | 'outerwear' | 'bottom' | 'footwear' | 'accessory'`
     - `category`: e.g. `'t_shirt' | 'oxford_shirt' | 'sweater' | 'hoodie' | 'chore_jacket' | 'blazer' | 'coat' | 'jeans' | 'chinos' | 'trousers' | 'shorts' | 'sneakers' | 'boots' | 'loafers' | 'belt' | 'scarf'`
     - `primaryColor`, `secondaryColor` (optional), `fabric` (e.g. `cotton`, `wool`, `denim`, `linen`, `leather`, `nylon`), `fabricWeight` (`'light' | 'mid' | 'heavy'`), `pattern` (`'solid' | 'striped' | 'plaid' | 'textured' | 'graphic'`), `fit` (`'slim' | 'regular' | 'relaxed' | 'oversized' | 'cropped'`), `formality` (`1..5`), `waterResistant` (`boolean`), `available` (`boolean` — false when in laundry/tailor), `styleTags` (`string[]`).
   - **Physical Measurements (stored in centimeters; UI supports cm/in conversion):**
     - Tops / Mid-layers / Outerwear: `chestCm` (pit-to-pit × 2 or half-chest — **lock convention: flat half-chest `pitToPitCm`**, documented clearly in UI and tooltips!), `shoulderCm`, `lengthCm`, `sleeveCm`.
     - Bottoms: `waistCm` (flat laid across), `riseCm` (front rise), `inseamCm`, `hemOpeningCm`.
     - Footwear: `euSize` (optional), `shaftHeight` (`'low' | 'mid' | 'high'`).
   - Vector: `embedding` (`number[256]`, L2-normalized).
2. **Fit Physics (`server/src/domain/fitPhysics.ts`) — the core differentiator:**
   Compute deterministic physical compatibility edges whenever a garment is added or updated:
   - **`(outer:Garment)-[:LAYERS_OVER {chestEaseCm, lengthDeltaCm, sleeveDeltaCm, score, reason}]->(inner:Garment)`**:
     - Applies to `mid_layer -> base_top`, `outerwear -> base_top`, and `outerwear -> mid_layer`.
     - Computes `chestEaseCm = outer.pitToPitCm - inner.pitToPitCm`.
     - Rules (flat pit-to-pit difference):
       - `mid_layer` over `base_top`: valid when `chestEaseCm >= 1.5 && chestEaseCm <= 10.0` (optimal `2.5–6.0`).
       - `outerwear` over `mid_layer`: valid when `chestEaseCm >= 2.5 && chestEaseCm <= 12.0` (optimal `4.0–8.0`).
       - `outerwear` over `base_top`: valid when `chestEaseCm >= 3.0 && chestEaseCm <= 14.0`.
     - Computes `lengthDeltaCm = outer.lengthCm - inner.lengthCm`: flags clean hem framing (outer covers inner or intentional cropped layering within `-5cm` to `+18cm`; penalizes sloppy mid-layer poking >7cm below a fitted jacket unless relaxed/streetwear).
     - Sleeve check: if both have `sleeveCm`, warn/penalize if `outer.sleeveCm < inner.sleeveCm - 2.0`.
     - Only creates `[:LAYERS_OVER]` when physically feasible (`score >= 0.45`), storing exact `chestEaseCm`, `lengthDeltaCm`, and human-readable `reason` (e.g. `"+4.5cm pit-to-pit ease; outer hem frames inner cleanly (+3cm)"`).
   - **`(topOrOuter:Garment)-[:PROPORTION_PAIRS {score, silhouetteRule, reason}]->(bottom:Garment)`**:
     - Uses actual measurements (`lengthCm`, `pitToPitCm`, `riseCm`, `hemOpeningCm`) + `fit`:
       - High-rise (`riseCm >= 29`) + shorter/cropped top (`lengthCm <= 66`) → `"rule-of-thirds high-rise balance"` (`0.95`).
       - Relaxed/oversized top + wide/straight bottom (`hemOpeningCm >= 20`) → `"balanced relaxed drape"` (`0.88`).
       - Slim top + relaxed bottom or relaxed top + tapered bottom (`hemOpeningCm 16–19`) → `"contrasting volume"` (`0.90`).
       - Very slim top + very wide baggy bottom or extra-long top (`lengthCm >= 76`) + low-rise ultra-skinny → penalized.
   - **`(a:Garment)-[:PAIRS_WITH {score, colorScheme, formalityDelta, patternOk, reasons}]->(b:Garment)`**:
     - Synthesized between compatible distinct slots (`base_top <-> bottom`, `outerwear <-> bottom`, `bottom <-> footwear`, `mid_layer <-> bottom`, `accessory <-> base_top|bottom|outerwear`).
     - Combines:
       - Color harmony strength from the `Color -[:HARMONIZES_WITH]-> Color` graph.
       - Formality alignment (`|a.formality - b.formality| <= 1` ideal; `== 2` allowed for intentional smart-casual contrast like blazer + clean sneakers; `>= 3` disallowed).
       - Pattern clash rule (at most one bold `plaid`/`graphic` pattern; `solid`/`textured` pairs with anything).
       - Proportion bonus (when `PROPORTION_PAIRS` exists between them).
     - Stores concise `reasons: string[]` right on the relationship so Cypher queries return self-explaining paths.
3. **Deterministic 256-dim Fallback Embedder (`server/src/domain/embeddings.ts`):**
   - Encodes slot, category, color temperature/hue, fabric weight, formality, fit, weather suitability, and hashed style tokens into a reproducible L2-normalized 256-dim vector so `SEARCH ... IN (VECTOR INDEX garment_embed ...)` behaves meaningfully even when `GEMINI_API_KEY` is absent.
4. Write `server/tests/fitPhysics.test.ts` testing layering ease bounds, rejected tight-jacket-over-chunky-sweater pairs, proportion scoring, and pattern/formality rules.

---

### Step 3: Photo Intake, AI Vision Service & Garment CRUD
**Files to create:**
- `server/src/services/aiService.ts`
- `server/src/services/garmentService.ts`
- `server/src/routes/garments.ts`
- `server/src/index.ts`

**Requirements:**
1. **`server/src/services/aiService.ts`:**
   - `analyzeGarmentPhoto(imageBuffer, mimeType, filenameHint?)`:
     - When `GEMINI_API_KEY` is configured and `AI_MODE !== 'offline'`: sends the image to Gemini (`gemini-2.5-flash`) with strict JSON schema output matching `GarmentDraftSchema` (name, slot, category, primaryColor from the 16-color vocabulary, secondaryColor, fabric, fabricWeight, pattern, fit, formality, waterResistant, styleTags, occasions, weatherBands, and `suggestedMeasurementsCm` marked as approximate defaults based on garment type).
     - When offline / no key: runs a fast deterministic analyzer (extracts dominant color via lightweight pixel sampling or filename/hint heuristics + sensible category defaults) and flags `aiMode: "offline"` in the response so the UI shows a subtle badge ("Offline demo extraction — edit tags & measurements below").
   - `embedText(text)`:
     - When Gemini key is present: generates a 256-dim embedding via `@google/genai` (`outputDimensionality: 256`) and L2-normalizes it; falls back cleanly to `deterministicEmbed(text)` if key is absent or rate-limited.
   - `generateStylistNote(outfitSubgraph, userPrompt)`:
     - Optional concise 2-sentence styling note strictly citing the graph facts returned by Cypher (`chestEaseCm`, `colorScheme`, `silhouetteRule`, `wearCooldown`). When offline, renders a clean template directly from the Cypher path properties.
2. **`server/src/services/garmentService.ts`:**
   - Stores uploaded photos locally in `data/photos/<uuid>.<ext>` (served at `/photos/<file>`). Validate MIME (`image/jpeg`, `image/png`, `image/webp`) and max size (`10MB`).
   - On `createGarment` / `updateGarment`:
     1. Generate/refresh `embedding` from canonical garment descriptor text (`name + slot + category + colors + fabric + fit + styleTags + occasions`).
     2. Inside `withWriteLock`, upsert the `:Garment` node, link `[:HAS_COLOR]->(:Color)`, `[:SUITS]->(:Occasion)`, `[:WEIGHT_FOR]->(:WeatherBand)`.
     3. Delete stale synthetic `[:LAYERS_OVER]`, `[:PROPORTION_PAIRS]`, and `[:PAIRS_WITH]` edges incident to this garment, compute fresh edges against all existing garments using `fitPhysics.ts` + `colorTheory.ts`, and write them in one Cypher `UNWIND` batch. (Preserve user-created `[:CLASHES_WITH]` and `[:WORN_WITH]` feedback edges!)
     4. Return the saved garment plus a summary of newly discovered graph edges (e.g., `"Connected to 14 garments: 4 LAYERS_OVER, 6 PROPORTION_PAIRS, 11 PAIRS_WITH"` — awesome UX feedback!).
   - Support `PATCH /api/garments/:id` (including quick `available: false` laundry toggle) and `DELETE /api/garments/:id` (`DETACH DELETE`).
3. **API Routes (`server/src/routes/garments.ts`):**
   - `GET /api/garments` (optional filters: `slot`, `available`, `color`, `occasion`)
   - `GET /api/garments/:id` (returns garment + its immediate graph neighborhood: what it layers over/under, top pairs, wear count)
   - `POST /api/garments/analyze` (multipart image → returns structured AI draft before saving)
   - `POST /api/garments` (multipart photo + JSON fields OR JSON referencing an analyzed temp photo → creates garment + synthesizes edges)
   - `PATCH /api/garments/:id`
   - `DELETE /api/garments/:id`

---

### Step 4: Hybrid Vector + Multi-Hop Cypher Outfit Recommendation Engine
**Files to create:**
- `server/src/db/queries.ts`
- `server/src/services/outfitService.ts`
- `server/src/routes/outfits.ts`
- `server/tests/outfits.test.ts`

**Requirements:**
1. **`POST /api/outfits/recommend` request body:**
   ```json
   {
     "prompt": "relaxed rainy coffee date in autumn",
     "occasion": "date_night",
     "weather": "cool",
     "rain": true,
     "anchorGarmentId": null,
     "excludeRecentlyWornDays": 5,
     "limit": 3
   }
   ```
2. **How the recommendation engine works (Relate does the heavy lifting — Locked):**
   - **Stage A — Query Vector:** Embed the combined intent (`prompt + occasion + weather + rain`) into a 256-dim vector `$queryVector`.
   - **Stage B — Hybrid Vector + Multi-Hop Cypher Query:** Execute a Relate Cypher query that:
     1. Uses `SEARCH base IN (VECTOR INDEX garment_embed FOR $queryVector WHERE base.available = true LIMIT 30) SCORE AS vecScore` (or anchor node when `anchorGarmentId` is set) to retrieve semantically relevant seed garments.
     2. Traverses multi-hop connected paths to assemble complete outfits:
        - Required core: `(base:Garment {slot: 'base_top', available: true})`, `(bottom:Garment {slot: 'bottom', available: true})`, `(shoe:Garment {slot: 'footwear', available: true})`.
        - Conditional layering based on `weather` / `rain`:
          - `cold`: requires `outerwear` + optional/preferred `mid_layer` connected via `[:LAYERS_OVER]` (`outer -[:LAYERS_OVER]-> mid -[:LAYERS_OVER]-> base` or `outer -[:LAYERS_OVER]-> base`).
          - `cool` or `rain`: prefers/requires `outerwear` or `mid_layer` connected via `[:LAYERS_OVER]` (and boosts `waterResistant = true` when `rain = true`).
          - `mild`: optional `mid_layer` or light `outerwear`.
          - `warm` / `hot`: no outerwear/heavy mid-layer (`fabricWeight <> 'heavy'`).
        - Graph constraints enforced inside Cypher:
          - `(base)-[:PAIRS_WITH]-(bottom)` and `(bottom)-[:PAIRS_WITH]-(shoe)`
          - `NOT EXISTS { (a)-[:CLASHES_WITH]-(b) }` for any pair in the outfit (user thumbs-down blocks bad pairings permanently!)
          - Occasion match via `-[:SUITS]->(:Occasion {name: $occasion})` and weather match via `-[:WEIGHT_FOR]->(:WeatherBand {name: $weather})`
          - Wear cooldown penalty/filter via `OPTIONAL MATCH (g)<-[:INCLUDES]-(:Outfit)-[:WORN_ON]->(w:WearEvent)` checking days since last worn
          - Positive history boost via `[:WORN_WITH]` / high-rated `WearEvent` edges
     3. Computes a transparent composite score inside Cypher combining: vector vibe similarity + pairwise `PAIRS_WITH.score` + `LAYERS_OVER.score` + `PROPORTION_PAIRS.score` + past positive feedback - recency penalty.
     4. Returns the top `K` diverse outfits (deduplicating identical `base_top + bottom + outerwear` combos) along with:
        - All garment nodes and exact relationship properties (`LAYERS_OVER.chestEaseCm`, `LAYERS_OVER.lengthDeltaCm`, `PROPORTION_PAIRS.silhouetteRule`, `PAIRS_WITH.colorScheme`, `PAIRS_WITH.reasons`)
        - The **explainable subgraph payload** (`{ nodes, edges }`) for `SubgraphView`
        - The exact executed Cypher string + Relate `elapsedMs` (`parseMs`, `planMs`, `executeMs`)
        - Optional Gemini (or offline template) 2-sentence stylist rationale grounded exclusively in those returned edge facts.
3. **Wear Logging & Feedback Loop (`server/src/routes/outfits.ts`):**
   - `POST /api/outfits/log`: Persists an `(:Outfit)-[:INCLUDES {slot}]->(:Garment)` and `(:Outfit)-[:WORN_ON]->(:WearEvent {id, date, occasion, weather, rating})`, and increments/creates `[:WORN_WITH {count, avgRating}]` edges between the garments worn together.
   - `POST /api/outfits/feedback`: Accepts `{ garmentIds, verdict: 'like' | 'dislike', reason?, clashPair?: [idA, idB] }`.
     - `'like'`: creates/strengthens `[:USER_LIKES_PAIR]` / boosts `PAIRS_WITH.score`.
     - `'dislike'`: creates `[:CLASHES_WITH {reason, createdAt}]` between the flagged pair (or primary top+bottom / outer+inner pair) so future Cypher traversals immediately exclude it.
4. Write `server/tests/outfits.test.ts` verifying:
   - Cold + rain query returns an outfit with a valid `[:LAYERS_OVER]` chain (`chestEaseCm > 0`) and `waterResistant` boost.
   - Marking a garment `available: false` (laundry) excludes it from recommendations.
   - Submitting a `dislike` with `clashPair` adds a `[:CLASHES_WITH]` edge and prevents that exact pair from being recommended on the very next call.
   - Logging a wear event updates recency and lowers repeat priority.

---

### Step 5: Connected-Context Graph Intelligence Endpoints
**Files to create:**
- `server/src/services/insightsService.ts`
- `server/src/routes/insights.ts`
- `server/src/routes/graph.ts`
- `server/tests/insights.test.ts`

**Requirements:**
1. **`GET /api/insights/gaps` — Wardrobe Gap Finder (Pure Graph Analytics):**
   - Queries Relate to identify:
     - **Orphan / under-connected garments** (lowest `PAIRS_WITH` / `LAYERS_OVER` degree).
     - **Coverage matrix holes** (`Occasion × WeatherBand` cells with `< 2` complete valid outfits).
     - **Top 3 highest-leverage missing garments:** Simulates candidate virtual garments across `(slot × top candidate colors × fabricWeight × target pitToPitCm/waistCm derived from the user's existing garments' medians!)` against the real graph compatibility rules, ranking which single new piece unlocks the **most net-new valid outfits** (e.g., *"A mid-weight olive chore jacket (pit-to-pit ~58cm, length ~70cm) would layer over 6 of your tops and unlock 19 new cool-weather smart-casual outfits"*).
2. **`POST /api/insights/capsule` — Trip Capsule Packer:**
   - Input: `{ days: number, occasions: string[], weathers: string[], maxItems?: number }`.
   - Uses Cypher to pull all valid candidate outfits covering the requested `(occasion, weather)` cells and pairwise `PAIRS_WITH` density, then solves a greedy weighted set-cover maximizing **outfits-per-garment ratio** (minimum garments covering every requested occasion/weather for `days` distinct outfits).
   - Returns: packed garment list (grouped by slot), day-by-day outfit schedule using ONLY those packed garments, total distinct outfits unlocked, and the induced capsule subgraph.
3. **`GET /api/insights/stats` — Closet Health & Graph Metrics:**
   - Total nodes, total relationships by type (`LAYERS_OVER`, `PROPORTION_PAIRS`, `PAIRS_WITH`, `HARMONIZES_WITH`, `WORN_ON`, `CLASHES_WITH`), most versatile piece (highest degree centrality), least worn pieces, average layering ease.
4. **`GET /api/graph/overview` & `POST /api/graph/query` (`server/src/routes/graph.ts`):**
   - `GET /api/graph/overview`: Returns the full closet graph (Garments, Colors, Occasions, WeatherBands, Outfits + edges) formatted for the interactive Graph Explorer.
   - `POST /api/graph/query`: Executes a **read-only** Cypher query (reject write keywords or check `result.queryType === 'r'` using a read-only connection / transaction rollback guard!) and returns `{ columns, rows, elapsedMs, parseMs, planMs, executeMs }` for judges and power users to explore live in the UI.

---

### Step 6: Mobile-First PWA Frontend (`web/`)
**Files to create:**
- `web/package.json`, `web/tsconfig.json`, `web/vite.config.ts`, `web/index.html`, `web/public/manifest.webmanifest`
- `web/src/main.tsx`, `web/src/App.tsx`, `web/src/lib/api.ts`
- `web/src/components/{GarmentCard,MeasurementGuide,SubgraphView,CypherDrawer,OutfitCard}.tsx`
- `web/src/pages/{ClosetPage,AddGarmentPage,RecommendPage,InsightsPage,GraphExplorerPage}.tsx`

**Requirements:**
1. **Aesthetic & UX Polish (Hackathon Clarity + Usefulness):**
   - Clean, tactile editorial wardrobe look (warm off-white/stone light surface or crisp dark mode with high-contrast color swatches, generous card photography, sharp monospace badges for measurements like `57cm P2P · 69cm L` and Relate query timings like `Relate · 1.8ms`).
   - Fully responsive: bottom tab bar on mobile (`< 768px`) for phone-in-closet usage; clean left sidebar on desktop.
   - Vite dev proxy forwards `/api` and `/photos` to `http://localhost:3001`; production build (`npm run build`) is served statically by the Hono server so judges only run **one command** (`npm start` or `npm run dev`).
2. **Key Views:**
   - **Recommend (`/` — default landing page):**
     - Prompt input (`"coffee date in cool drizzle"`), quick occasion pills (`casual`, `smart_casual`, `work`, `date_night`, `athletic`, `formal`), weather pills (`cold`..`hot` + `rain` toggle), optional "Build around a piece" anchor picker, and "Generate Outfits" CTA.
     - Displays ranked **Outfit Cards**: layered garment thumbnails with measurements, match score breakdown (Vibe, Color, Fit/Ease, Proportion), **"Wear This Today"** button, and **Thumbs Up / Thumbs Down** (with optional pair-clash selector) that visibly updates the graph and refreshes recommendations.
     - Right beside or expandable on each outfit: **`SubgraphView`** rendering the exact Relate subgraph explaining *why* it works (click any edge to inspect `LAYERS_OVER: +4.5cm pit-to-pit ease`, `HARMONIZES_WITH: earth_tone`, `PROPORTION_PAIRS: high-rise balance`), plus **`CypherDrawer`** showing the exact hybrid Cypher query and Relate `elapsedMs`.
   - **Closet (`/closet`):**
     - Filterable grid by slot, color, availability.
     - One-tap **In Laundry / Available** toggle on each card.
     - Clicking a garment opens a slide-over showing full measurements (cm/in toggle), photo, wear history, and its direct graph connections ("Layers cleanly over…", "Best pairings…").
   - **Add Garment (`/add`):**
     - Step 1: Take photo (`<input type="file" accept="image/*" capture="environment">`) or drag-drop upload → calls `POST /api/garments/analyze`.
     - Step 2: Review/edit AI-extracted tags (slot, category, color swatches, fabric, weight, pattern, fit, formality, occasions, weather).
     - Step 3: **`MeasurementGuide`** with clean flat-lay SVG arrows showing where to measure (pit-to-pit, shoulder, length, sleeve for tops/outerwear; waist, front rise, inseam, hem opening for bottoms) + `cm` / `in` toggle.
     - Step 4: Save → shows instant toast/card summarizing newly synthesized graph edges (`"Added to Relate graph — connected via 12 edges in 3.2ms"`).
   - **Insights (`/insights`):**
     - **Wardrobe Gap Finder** cards showing concrete missing pieces with target measurements and exact number of unlocked outfits.
     - **Trip Capsule Packer** interactive form (days, occasions, weather) → returns minimal packing list + day-by-day outfit schedule + outfits-per-garment metric.
     - **Graph Stats & Orphan Garments** panel.
   - **Graph Explorer (`/graph`):**
     - Full interactive closet graph visualization (filterable by relationship type: `LAYERS_OVER`, `PROPORTION_PAIRS`, `PAIRS_WITH`, `HARMONIZES_WITH`, `WORN_WITH`, `CLASHES_WITH`).
     - Interactive **Live Cypher Console** with 5 clickable preset queries (e.g. *"Show all valid winter layering chains with chest ease"*, *"Most versatile garments by degree"*, *"Vector search for minimalist rainy-day pieces"*) executing via `POST /api/graph/query`.

---

### Step 7: Seeded Demo Wardrobe, `.rl` Export, MCP Sidecar & Hackathon README
**Files to create:**
- `server/src/services/seedService.ts`
- `server/src/scripts/seed.ts`
- `server/src/scripts/exportBundle.ts`
- `data/photos/demo-*.svg` (or generated crisp garment flat-lay illustrations/WebP placeholders with real color palettes so every demo garment looks genuinely good visually with zero external hotlinks or copyright issues!)
- `data/demo-wardrobe.rl` (generated by `npm run export-bundle` and committed to git)
- `README.md`

**Requirements:**
1. **24 Realistic Seeded Garments** (all with coherent human-scale measurements for one realistic wardrobe profile — e.g. ~Medium/Large wearer, ~52–59cm flat pit-to-pit progression across base → mid → outer, ~41–43cm flat waist bottoms — so real layering chains succeed AND intentional edge cases exist!):
   - **6 `base_top`**: White Heavyweight Tee (`53cm` P2P), Charcoal Merino Tee (`52cm`), Cream Oxford Shirt (`55cm`), Light Blue Chambray Shirt (`54cm`), Black Mock-Neck Long Sleeve (`52.5cm`), Navy Striped Breton Tee (`54cm`).
   - **4 `mid_layer`**: Oatmeal Fisherman Crewneck (`57cm` P2P), Forest Green Merino Cardigan (`56.5cm`), Heather Gray Zip Hoodie (`58cm`), Burgundy Quarter-Zip (`56cm`).
   - **4 `outerwear`**: Olive Waxed Chore Jacket (`60.5cm` P2P, `waterResistant: true`), Navy Wool Topcoat (`61.5cm` P2P, `length: 98cm`), Tan Cropped Harrington Jacket (`58.5cm` P2P, `length: 64cm` — great for high-rise proportion demo, too tight to layer over the bulky `58cm` hoodie!), Black Packable Rain Shell (`61cm` P2P, `waterResistant: true`).
   - **5 `bottom`**: Dark Indigo Selvedge Jeans (`waist: 42cm, rise: 29.5cm, inseam: 78cm, hem: 19.5cm`), Olive Pleated Chinos (`waist: 42cm, rise: 31cm, hem: 21cm`), Charcoal Wool Trousers (`waist: 41.5cm, rise: 30cm, hem: 19cm`), Tan Relaxed Fatigue Pants (`waist: 42.5cm, rise: 30cm, hem: 22cm`), Black Athletic Tech Shorts (`waist: 41cm, rise: 28cm, inseam: 18cm`).
   - **3 `footwear`**: White Leather Minimal Sneakers, Dark Brown Goodyear Chelsea Boots (`waterResistant: true`), Black Penny Loafers.
   - **2 `accessory`**: Dark Brown Bridle Leather Belt, Camel Cashmere Scarf.
   - Plus **6 realistic historical `WearEvent` records** across the past 14 days (including 2 within the last 3 days to demonstrate wear-cooldown avoidance) and **1 seeded `CLASHES_WITH` edge** (user preference example).
2. **Generate clean local demo garment imagery (`data/photos/demo-*.svg`):**
   - Programmatically generate crisp, stylish flat-lay silhouette SVGs colored with each garment's true hex colors, collar/pocket/pattern details (stripes, buttons, texture), and subtle drop shadow so every card in the Closet, Outfit Builder, and Graph Explorer looks polished offline with zero broken URLs or third-party licensing issues.
3. **Export `.rl` bundle & MCP sidecar script:**
   - `npm run seed`: resets and seeds `./data/wardrobe`, computes all edges and embeddings, prints graph node/edge counts.
   - `npm run export-bundle`: exports `./data/wardrobe` into committed `./data/demo-wardrobe.rl` using `relate clone` (or direct Relate export if CLI not present — prefer `relate clone ./data/wardrobe ./data/demo-wardrobe.rl`, with a Node script fallback that builds `./data/demo-wardrobe.rl` directly via `Database.open("./data/demo-wardrobe.rl")`).
   - `npm run mcp`: launches `relate serve --database ./data/wardrobe --read-only=live --mcp 7475` and prints the ready-to-paste MCP client config snippet.
4. **`README.md` (Devpost-ready):**
   - Clear 30-second quickstart (`npm install && npm run seed && npm run dev`).
   - Architecture diagram + Graph Data Model diagram (nodes, relationships, measurement-driven edge synthesis).
   - "How Relate Powers Connected Context" section highlighting exact Cypher queries (Hybrid `SEARCH` vector + multi-hop `LAYERS_OVER`, Gap Finder, Capsule Packer).
   - "For Judges: Inspect the Persistent Relate Store" section with copy-pasteable `relate -d ./data/demo-wardrobe.rl "..."` commands and `npm run mcp` instructions.
   - Licenses & AI-assistance disclosure section (explicitly noting assets are self-generated SVGs and noting AI coding assistance per Devpost rules), plus submission reminder to add the **`relate`** GitHub topic tag.

---

## 6. Verification

The executing agent MUST run all of the following end-to-end checks and confirm every observable outcome before finishing (typecheck and lint alone are insufficient):

1. **Automated Test Suite (Unit + Relate Integration):**
   ```bash
   npm test
   ```
   - Expected: All Vitest suites pass (`relate.test.ts`, `fitPhysics.test.ts`, `outfits.test.ts`, `insights.test.ts`), exercising real `@relate/relate` Cypher queries, vector `SEARCH` index lookup, measurement-constrained `LAYERS_OVER` synthesis, laundry exclusion, feedback `CLASHES_WITH` enforcement, gap finder, and capsule packer.

2. **Seed & Persistent Bundle Export:**
   ```bash
   npm run seed
   npm run export-bundle
   relate -d ./data/demo-wardrobe.rl "MATCH (g:Garment) RETURN count(g) AS garments"
   relate -d ./data/demo-wardrobe.rl "MATCH ()-[r:LAYERS_OVER]->() RETURN count(r) AS layerEdges, round(avg(r.chestEaseCm), 2) AS avgEaseCm"
   ```
   - Expected: `garments = 24`, `layerEdges > 20` with realistic positive `avgEaseCm`, and zero errors opening `./data/demo-wardrobe.rl` directly via the `relate` CLI.

3. **Production Build & Single-Process Server Boot:**
   ```bash
   npm run build
   npm start
   ```
   - Expected: Server starts on `http://localhost:3001`, serves both `/api/*` and the built React PWA at `/`, with zero errors even when `GEMINI_API_KEY` is unset.

4. **Live End-to-End API Smoke Tests (against the running server):**
   - `GET http://localhost:3001/api/garments` → returns 24 garments + photo URLs that return HTTP 200.
   - `POST http://localhost:3001/api/outfits/recommend` with `{ "prompt": "rainy autumn coffee date", "occasion": "date_night", "weather": "cool", "rain": true }` → returns `>= 1` ranked outfit with `subgraph.nodes`, `subgraph.edges` containing at least one `LAYERS_OVER` edge with `chestEaseCm > 0`, `cypher` string, and numeric `engineMetrics.elapsedMs`.
   - `POST http://localhost:3001/api/garments` with a test image upload + measurements (`pitToPitCm: 59`, `lengthCm: 71`, `slot: "outerwear"`) → persists image in `data/photos/`, returns HTTP 201 with synthesized edge counts (`layersOver > 0`), and persists across a server restart.
   - `POST http://localhost:3001/api/outfits/feedback` with a `dislike` + `clashPair` → subsequent `POST /api/outfits/recommend` never returns that pair.
   - `GET http://localhost:3001/api/insights/gaps` → returns non-empty gap recommendations with `unlockedOutfits > 0` and target measurements.
   - `POST http://localhost:3001/api/insights/capsule` with `{ "days": 4, "occasions": ["work", "date_night", "casual"], "weathers": ["cool", "mild"] }` → returns a compact packing list (`<= 10` items) and a valid 4-day outfit schedule using only packed items.
   - `POST http://localhost:3001/api/graph/query` with a read query succeeds; attempting a `DELETE`/`CREATE` mutation query is rejected with HTTP 400.

5. **Concurrent Live MCP Verification (if `relate` CLI installed):**
   - While `npm start` is running, start `relate serve --database ./data/wardrobe --read-only=live --mcp 7475` in another process and verify the HTTP/MCP endpoint responds cleanly without locking or crashing the Node server.

6. **Browser E2E Walkthrough (Desktop 1280×800 & Mobile 390×844):**
   - Load `http://localhost:3001` in headless Playwright (or automated browser check).
   - Verify zero console errors and zero broken garment images across `/`, `/closet`, `/add`, `/insights`, and `/graph`.
   - Run an outfit recommendation from the UI, verify the `SubgraphView` and `CypherDrawer` render with live Relate timing, toggle laundry on a garment in `/closet`, and confirm the Add Garment measurement guide renders cleanly on mobile width (`390px`) without horizontal overflow.
   - Clean up any temporary test garment added during verification and re-run `npm run seed && npm run export-bundle` so `data/demo-wardrobe.rl` is left clean.

---

## 7. Open Questions (Proceed with Recommended Answers)

1. **Vector index DDL compatibility across `@relate/relate` minor releases:** Relate's `CREATE VECTOR INDEX ... WITH [...]` + `SEARCH` clause is documented in Relate 1.5.x, alongside `CALL db.index.vector.queryNodes(...)` and `vector.similarity.cosine(...)`.
   - **Recommended answer:** Implement `CREATE VECTOR INDEX garment_embed FOR (g:Garment) ON g.embedding WITH [g.slot, g.available]` + `SEARCH ... SCORE AS similarity` first; verify in `server/tests/relate.test.ts` on the installed `@relate/relate` package. If the installed binary uses the `OPTIONS {indexConfig: ...}` syntax instead, adapt `schema.ts` and `queries.ts` cleanly to whichever vector index syntax passes live execution, keeping cosine similarity inside Cypher (never in JS!).
2. **Where to persist uploaded photos relative to `.rl` portability:** Binary images bloat graph stores if stored as base64 on nodes.
   - **Recommended answer:** Store files on disk in `data/photos/` and keep relative `photoUrl` (`/photos/<filename>`) on `:Garment` nodes.
3. **Final repository name / GitHub remote:** This spec lives in a fresh workspace directory with no git remote configured yet.
   - **Recommended answer:** Initialize git locally on `main`, develop on `feat/threadgraph-mvp`, and leave remote creation/push for the user (reminding them to add the GitHub repo topic **`relate`** before Devpost submission on Dec 11).
