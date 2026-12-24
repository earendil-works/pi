// Gives each case of a component test file a server of its own that runs under a supervisor (`// roam-test: server
// test/supervised-server.ts`), so that Restart is offered: what the server asks of its supervisor ends nothing.

import type { ComponentServer } from "./component-server.ts";

export const server = (): ComponentServer => ({ options: { supervised: () => {} } });
