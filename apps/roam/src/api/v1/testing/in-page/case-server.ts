// The server of the component case a test's own code in the test process (`<name>.node.ts`) runs for, on that case's lease
// (`server-lease.ts`). The case is the call's: code still running after its case ended is refused, and never finds the
// next case's server.

import { AsyncLocalStorage } from "node:async_hooks";
import type { ServerLease } from "../server-lease.ts";
import type { TestServer } from "../test-server.ts";

/** A case's server on its lease, and its device policy's folder, whose asking makes the server the case's alone. */
type CaseServer = { readonly lease: ServerLease; policyFolder(): string };
const CASES = new AsyncLocalStorage<CaseServer>();

/** Runs `call` as a call of the case that has `server`. */
export function inCase<T>(server: CaseServer, call: () => Promise<T>): Promise<T> {
	return CASES.run(server, call);
}

/** The server of the case whose page called this. */
export function caseServer(): TestServer {
	return ofCase("caseServer").lease.server;
}

/**
 * The folder the case's server reads its device policy from (`/etc/pi` on a machine), with what its set-up gave (`ComponentServer.policy`): what a case writes
 * there is in force once the server read it, and the server is that case's alone.
 */
export function policyFolder(): string {
	return ofCase("policyFolder").policyFolder();
}

function ofCase(what: string): CaseServer {
	const server = CASES.getStore();
	if (server === undefined) throw new Error(`${what}: no call of a component test's page`);
	server.lease.check(what);
	return server;
}
