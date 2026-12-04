// The roam-tabs plugin on the server: the session setup kind (its one thing in Pi, no members), the setup store, and
// `TabsSetup`, a session's setup (`setup.ts`).

import { defineFacet } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { SetupKind } from "./contract.ts";
import { serveSetup } from "./setup.ts";
import { serveStore } from "./store.ts";

export default defineFacet((host) => {
	thingServer(host, SetupKind, { implement: () => ({}) });
	serveStore(host);
	serveSetup(host);
});
