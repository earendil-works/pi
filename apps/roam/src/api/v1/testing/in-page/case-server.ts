// The server of the component case a test's own code in the test process (`<name>.node.ts`) runs for. The case is the
// call's: code still running after its case ended is refused, and never finds the next case's server. One that took its
// server may keep hold of it, so that server serves no other case (`stage.ts`).

import { AsyncLocalStorage } from "node:async_hooks";
import type { TestServer } from "../test-server.ts";

/** A case as its calls into the test process carry it. */
export type CaseScope = { readonly name: string; readonly server: TestServer; ended: boolean; tookServer: boolean };

const SCOPES = new AsyncLocalStorage<CaseScope>();

/** Runs `call` as a call of the case `scope`. */
export function inCase<T>(scope: CaseScope, call: () => Promise<T>): Promise<T> {
	return SCOPES.run(scope, call);
}

/** The server of the case whose page called this. */
export function caseServer(): TestServer {
	const scope = SCOPES.getStore();
	if (scope === undefined) throw new Error("caseServer: no call of a component test's page");
	if (scope.ended) throw new Error(`caseServer: the case "${scope.name}" has ended`);
	scope.tookServer = true;
	return scope.server;
}
