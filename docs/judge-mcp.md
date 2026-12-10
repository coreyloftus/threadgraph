# Judge Walkthrough: Live AI Agent + Relate MCP Laundry Demo

This walkthrough demonstrates two separate processes sharing one embedded Relate wardrobe store (`./data/wardrobe`) with zero lock contention:
- **Process 1 (Writer):** The Threadgraph web app (`npm run dev` or `npm start`)
- **Process 2 (Live WAL Follower):** `npm run mcp` (`relate serve --database ./data/wardrobe --read-only=live --mcp 7475`)

One laundry toggle in the web UI immediately changes the outfit returned by an external AI agent over Relate MCP.

## Quickest replay (one command)

```sh
npm run seed && npm run demo:mcp
```

This starts both processes if needed, runs the exact `read_cypher` query below before and after sending the Rain Shell to laundry via Threadgraph's API, prints the WAL sync time and Relate query timings, and restores the closet.

## 1. Manual setup (two processes, default store path)

Terminal 1:
```sh
npm install && npm run seed && npm start
```

Terminal 2:
```sh
npm run mcp
```

Terminal 3 (register with Claude Code or any streamable-HTTP MCP client):
```sh
export THREADGRAPH_BASIC="$(tr -d '\n' < data/wardrobe.auth-token | base64 | tr -d '\n')"
claude mcp add --transport http threadgraph http://127.0.0.1:7475/mcp \
  --header "Authorization: Basic ${THREADGRAPH_BASIC}"
```

## 2. Prompt to send your MCP-connected agent

> "For a cool date night, which available rain jacket fits over my Burgundy Quarter-Zip? Pick a clean base. Check all three pieces against my occasion and weather. Show both chest-ease measurements. Among valid layers prefer greater coat ease, then greater mid-layer ease."

The agent calls `get_schema`, then `read_cypher` with this statement:

```cypher
MATCH (o:Garment {slot:'outerwear', waterResistant:true, available:true})
      -[r:LAYERS_OVER]->(m:Garment {name:'Burgundy Quarter-Zip', available:true})
      -[s:LAYERS_OVER]->(b:Garment {slot:'base_top', available:true})
WHERE all(g IN [o,m,b] WHERE
  EXISTS { MATCH (g)-[:SUITS]->(:Occasion {name:'date_night'}) }
  AND EXISTS { MATCH (g)-[:WEIGHT_FOR]->(:WeatherBand {name:'cool'}) })
RETURN o.name AS coat, b.name AS base,
       r.chestEaseCm AS outerEase, s.chestEaseCm AS midEase
ORDER BY outerEase DESC, midEase DESC, coat, base
LIMIT 1
```

## 3. Live before/after result (verified on `relate-mcp v1.6.0`)

1. Run the query on the fresh seeded wardrobe → returns **Black Packable Rain Shell** (`+5 cm` coat ease) + **Charcoal Merino Tee** (`+4 cm` mid-layer ease).
2. In Threadgraph (`http://localhost:3001/closet`), click **Send to laundry** on **Black Packable Rain Shell** (or `PATCH /api/garments/<id>` with `{"available":false}`).
3. Run the exact same MCP query again → once the WAL follower applies the committed frame, the agent immediately returns **Olive Waxed Chore Jacket** (`+4.5 cm` coat ease) + **Charcoal Merino Tee** (`+4 cm` mid-layer ease).

| Closet state | Coat | Base | Coat ease | Mid-layer ease |
| --- | --- | --- | ---: | ---: |
| Fresh seed | Black Packable Rain Shell | Charcoal Merino Tee | 5 cm | 4 cm |
| Rain Shell in laundry | Olive Waxed Chore Jacket | Charcoal Merino Tee | 4.5 cm | 4 cm |

Click **Back from laundry** on the Rain Shell afterward to restore the demo wardrobe.
