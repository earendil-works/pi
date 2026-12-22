// A question only the web answers, through the Radius MCP server's web search as the gateway serves it today.
// `LAB_ITEM=<id> node lab.ts run radius-web-search --tag <id>` (ids in web-search/questions.json).

import { webSearchScenario } from "../web-search/radius-web.ts";

export default webSearchScenario("shipped");
