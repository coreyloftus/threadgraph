import { relate } from "./relateCli.js";
console.log(
  "For clients with environment interpolation, export THREADGRAPH_BASIC from the same shell that starts the client:",
);
console.log(
  "export THREADGRAPH_BASIC=\"$(tr -d '\\n' < data/wardrobe.auth-token | base64 | tr -d '\\n')\"",
);
console.log(
  JSON.stringify(
    {
      mcpServers: {
        threadgraph: {
          url: "http://127.0.0.1:7475/mcp",
          headers: { Authorization: "Basic ${THREADGRAPH_BASIC}" },
        },
      },
    },
    null,
    2,
  ),
);
if (
  !relate([
    "serve",
    "--database",
    "./data/wardrobe",
    "--read-only=live",
    "--mcp",
    "7475",
  ])
)
  throw new Error("Install the Relate CLI in PATH or ~/.local/bin");
