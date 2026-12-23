// Gives each case of a component test file a server of its own (`// roam-test: server test/own-server.ts`): for a file whose
// cases change what the whole Pi shares (its host names, its vault). It says no `reset`, so no server serves a second case.

import type { ComponentServer } from "./component-server.ts";

export const server = (): ComponentServer => ({});
