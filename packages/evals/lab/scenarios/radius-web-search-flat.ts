// The same questions as radius-web-search, with the search tool's arguments at the top level
// (no `body` wrapper) and none required.
// `LAB_ITEM=<id> node lab.ts run radius-web-search-flat --tag <id>`.

import { webSearchScenario } from "../web-search/radius-web.ts";

export default webSearchScenario("flat");
