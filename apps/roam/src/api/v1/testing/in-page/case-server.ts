// The server of the component case a test's own code in the test process (`<name>.node.ts`) runs for, on that case's lease
// (`server-lease.ts`). The case is the call's: code still running after its case ended is refused, and never finds the
// next case's server.

import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerLease } from "../server-lease.ts";
import type { TestServer } from "../test-server.ts";

const LEASES = new AsyncLocalStorage<ServerLease>();

/** Runs `call` as a call of the case whose lease is `lease`. */
export function inCase<T>(lease: ServerLease, call: () => Promise<T>): Promise<T> {
	return LEASES.run(lease, call);
}

/** The server of the case whose page called this. */
export function caseServer(): TestServer {
	const lease = LEASES.getStore();
	if (lease === undefined) throw new Error("caseServer: no call of a component test's page");
	lease.check("caseServer");
	return lease.server;
}
