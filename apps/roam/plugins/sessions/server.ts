// The sessions plugin on the server (target §9).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveMarks } from "@earendil-works/pi-roam/v1/server";
import { PlaceFolders } from "@earendil-works/pi-roam/v1/server/files";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { serveAgentThing } from "./agent-thing.ts";
import { serveAgentThings } from "./agent-things.ts";
import { ReadAt, SESSION_SWITCHES, SessionToolsKind, SessionWorkspace } from "./contract.ts";
import { serveConversationChoice } from "./conversation-choice.ts";
import { serveDefaults } from "./defaults.ts";
import { serveFacts } from "./facts.ts";
import { serveOwnAgent } from "./own-agent.ts";
import { SessionFolders, serveSessionFolders } from "./place-folders.ts";
import { sessionsPlugin } from "./plugin.ts";
import { servePresence } from "./presence.ts";
import { serveRecentFolders } from "./recent.ts";
import { serveReferences } from "./references.ts";
import { serveRequestDeliveryBridge } from "./request-delivery-server.ts";
import { serveSessionWorkspace } from "./session.ts";
import { serveSessionAccess } from "./session-access.ts";
import { serveStartPass } from "./start-pass.ts";
import { serveStore } from "./store.ts";

/** The session tools' switches, a value per thing (`switchesValue`). */
const SessionToolSwitches = sessionsPlugin.thingValue(
	SessionToolsKind,
	"session-tools-switches",
	switchesValue(SESSION_SWITCHES),
);

export default defineFacet((host, self) => {
	serveToolSwitches(host, SessionToolsKind, SESSION_SWITCHES, SessionToolSwitches);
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
	serveConversationChoice(host);
	serveRequestDeliveryBridge(host);
	// What people with Read on a machine reach in a session: its conversations' folders (`place-folders.ts`).
	serveSessionFolders(host);
	self.contribute(PlaceFolders, { kind: SessionWorkspace.name, source: SessionFolders });
});
