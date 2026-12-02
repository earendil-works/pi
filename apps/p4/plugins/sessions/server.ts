// The sessions plugin on the server (target §9): the agent thing's store and kind, the session workspace kind,
// `SessionAgent` (the base's route asks it), the session's worker's objects (`OwnAgent`, `AgentThings`), the facts'
// start pass, and the waker with its sweep.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Things, workspaceServer } from "@earendil-works/p4/v1/server";
import { serveAgentThing } from "./agent-thing.ts";
import { serveAgentThings } from "./agent-things.ts";
import { SessionWorkspace } from "./contract.ts";
import { healFacts } from "./facts.ts";
import { serveOwnAgent } from "./own-agent.ts";
import { serveSessionAgent } from "./session-agent.ts";
import { AgentStore, serveStore } from "./store.ts";
import { serveWaker } from "./waker.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveAgentThing(host);
	workspaceServer(host, SessionWorkspace, {});
	serveSessionAgent(host);
	serveOwnAgent(host);
	serveAgentThings(host);
	// Once the plugin's server part is live: the facts a crash left stale are published again.
	contribute(host, "sessions.facts-pass", (self) => {
		const store = self.get(AgentStore, {});
		const things = self.get(Things, {});
		self.onLive(async (ctx) => void (await healFacts(store, things, ctx)));
	});
	serveWaker(host);
});
