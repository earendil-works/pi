// The sessions plugin on the server (target §9): the agent thing's store and kind, the session workspace kind,
// `SessionAccess` (the base's route asks it), `SessionIndex` (the sessions there are, for other plugins' server code),
// the session's worker's objects (`OwnAgent`, `AgentThings`), the facts' publisher, the read mark (`ReadAt`, served so
// people may set it), the start pass with its sweep, and the stored choices a move's report counts (`references.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveMarks } from "@earendil-works/p4/v1/server";
import { serveAgentThing } from "./agent-thing.ts";
import { serveAgentThings } from "./agent-things.ts";
import { ReadAt } from "./contract.ts";
import { serveDefaults } from "./defaults.ts";
import { serveFacts } from "./facts.ts";
import { serveOwnAgent } from "./own-agent.ts";
import { serveReferences } from "./references.ts";
import { serveSessionWorkspace } from "./session.ts";
import { serveSessionAccess } from "./session-access.ts";
import { serveSessionIndex } from "./session-index.ts";
import { serveStartPass } from "./start-pass.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveAgentThing(host);
	serveSessionWorkspace(host);
	serveDefaults(host);
	serveSessionAccess(host);
	serveSessionIndex(host);
	serveOwnAgent(host);
	serveAgentThings(host);
	serveFacts(host);
	serveMarks(host, [ReadAt]);
	serveStartPass(host);
	serveReferences(host);
});
