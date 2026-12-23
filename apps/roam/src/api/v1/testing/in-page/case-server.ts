// The server of the component case running now, for a test's own code in the test process (`<name>.node.ts`).

import type { TestServer } from "../test-server.ts";

let current: TestServer | undefined;

/** Set by `run-files.ts` for the life of its page. */
export function serves(server: TestServer | undefined): void {
	current = server;
}

/** The server the component tests of this process run on. */
export function caseServer(): TestServer {
	if (current === undefined) throw new Error("caseServer: no component test's page is open");
	return current;
}
