// The sessions plugin on a session's worker (target §9, §19): what the start pass holds to start the worker (`SessionStart`), the settings the harness follows
// (`SessionSettings`, from `OwnAgent`), what the agent holds (`HeldThings`, and its agent thing, `SessionAgent`), the reporter, the session's agent
// conversations (`AgentConversation`) and its naming from its first message (`naming.ts`); and its kinds' tools for the
// agents (`tools.ts`: session defaults, sessions).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveAgentConversation } from "./agent-conversation.ts";
import { SessionAgent } from "./contract.worker.ts";
import { serveHolding } from "./holding.ts";
import { serveNaming } from "./naming.ts";
import { serveReporter } from "./reporter.ts";
import { serveSettings } from "./settings.ts";
import { serveStart } from "./start.ts";
import { sessionTools } from "./tools.ts";

export default defineFacet((host) => {
	host.serve(SessionAgent, { compose: ([first]) => first?.value?.agent });
	serveStart(host);
	serveSettings(host);
	serveHolding(host);
	serveReporter(host);
	serveAgentConversation(host);
	serveNaming(host);
	sessionTools(host);
});
