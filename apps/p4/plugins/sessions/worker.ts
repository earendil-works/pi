// The sessions plugin on a session's worker (target §9, §19).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveAgentConversation } from "./agent-conversation.ts";
import { serveHolding } from "./holding.ts";
import { serveNaming } from "./naming.ts";
import { serveReporter } from "./reporter.ts";
import { serveSettings } from "./settings.ts";
import { serveStart } from "./start.ts";
import { sessionTools } from "./tools.ts";

export default defineFacet((host) => {
	serveStart(host);
	serveSettings(host);
	serveHolding(host);
	serveReporter(host);
	serveAgentConversation(host);
	serveNaming(host);
	sessionTools(host);
});
