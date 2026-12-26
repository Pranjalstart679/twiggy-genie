import "dotenv/config";
import { createApp } from "./app.js";

const PORT = Number(process.env.PORT ?? 4000);
const app = createApp();

app.listen(PORT, () => {
  console.log(`[twiggy-server] Listening on http://localhost:${PORT}`);
  console.log(`[twiggy-server] MCP Streamable HTTP endpoint: http://localhost:${PORT}/mcp`);
  console.log(`[twiggy-server] Eval token endpoint: http://localhost:${PORT}/api/eval/token`);
});
