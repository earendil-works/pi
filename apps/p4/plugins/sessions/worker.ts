// The sessions plugin on a session's worker (target §9, §19): the registry of the subagents its reporter reports
// (`Subagents`), what the start pass holds to start the worker (`SessionStart`), the settings the harness follows
// (`SessionSettings`, from `OwnAgent`), what the agent holds (`HeldThings`), the reporter, and the session's agent
// conversations (`AgentConversation`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveAgentConversation } from "./agent-conversation.ts";
import { NO_SUBAGENTS, Subagents } from "./contract.worker.ts";
import { serveHolding } from "./holding.ts";
import { serveReporter } from "./reporter.ts";
import { serveSettings } from "./settings.ts";
import { serveStart } from "./start.ts";

export default defineFacet((host) => {
	host.serve(Subagents, { compose: (table) => table[0]?.value ?? NO_SUBAGENTS });
	serveStart(host);
	serveSettings(host);
	serveHolding(host);
	serveReporter(host);
	serveAgentConversation(host);
});
