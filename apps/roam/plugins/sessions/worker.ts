// The sessions plugin on a session's worker (target §9, §19).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveAgentConversation } from "./agent-conversation.ts";
import { serveConversations } from "./conversations.ts";
import { serveHolding } from "./holding.ts";
import { serveNaming } from "./naming.ts";
import { serveReporter } from "./reporter.ts";
import { serveRequestDeliveries } from "./request-delivery.ts";
import { serveSessionControl } from "./session-control.ts";
import { sessionMentionWorker } from "./session-expansion.ts";
import { serveSettings } from "./settings.ts";
import { serveSpend } from "./spend.ts";
import { serveStart } from "./start.ts";
import { sessionTools } from "./tools.ts";

export default defineFacet((host, self) => {
	serveConversations(host);
	serveStart(host);
	serveSettings(host);
	serveHolding(host);
	serveReporter(host);
	serveSpend(host);
	serveAgentConversation(host);
	serveSessionControl(host);
	serveNaming(host);
	serveRequestDeliveries(host);
	sessionTools(host);
	sessionMentionWorker(self);
});
