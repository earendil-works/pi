// The sessions plugin on the server (target §9): the agent thing's store and kind, the session workspace kind,
// `SessionAccess` (the base's route asks it), the session's worker's objects (`OwnAgent`, `AgentThings`), the facts'
// publisher, the read mark (`ReadAt`, served so people may set it), the start pass with its sweep, the stored choices a
// move's report counts (`references.ts`), a person's recent folders for the folder picker (`recent.ts`), who has a
// session open now (`SessionPresence`, `presence.ts`), and whether its worker runs (`SessionWorker`, `session-worker.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { serveMarks } from "@earendil-works/p4/v1/server";
import { serveAgentThing } from "./agent-thing.ts";
import { serveAgentThings } from "./agent-things.ts";
import { ReadAt } from "./contract.ts";
import { serveDefaults } from "./defaults.ts";
import { serveFacts } from "./facts.ts";
import { serveOwnAgent } from "./own-agent.ts";
import { servePresence } from "./presence.ts";
import { serveRecentFolders } from "./recent.ts";
import { serveReferences } from "./references.ts";
import { serveSessionWorkspace } from "./session.ts";
import { serveSessionAccess } from "./session-access.ts";
import { serveSessionWorker } from "./session-worker.ts";
import { serveStartPass } from "./start-pass.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveAgentThing(host);
	serveSessionWorkspace(host);
	serveDefaults(host);
	serveSessionAccess(host);
	serveOwnAgent(host);
	serveAgentThings(host);
	serveFacts(host);
	serveMarks(host, [ReadAt]);
	serveStartPass(host);
	serveReferences(host);
	serveRecentFolders(host);
	servePresence(host);
	serveSessionWorker(host);
});
