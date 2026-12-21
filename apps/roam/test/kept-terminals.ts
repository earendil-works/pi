// A test Pi owns its kept terminals across page, worker and server restarts. Only final teardown ends them.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { Connection, closeTerminal, listTerminals, piEnvDaemons } from "@earendil-works/pi-roam/v1/server";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";

/** Stops the case's clients and server in order, then closes even detached and ended terminals of this test scope alone. */
export async function closeTerminalScope(scope: string, ...resources: Pick<TestServer, "close">[]): Promise<void> {
	const steps = resources.map((resource) => () => resource.close(context));
	steps.push(() => closeKept(scope));
	await closeAll(steps);
}

/** Runs every close even when one fails, without hiding failures from the test. */
async function closeAll(steps: (() => Promise<void>)[]): Promise<void> {
	const failed: unknown[] = [];
	for (const step of steps) {
		try {
			await step();
		} catch (error) {
			failed.push(error);
		}
	}
	if (failed.length > 0) throw new AggregateError(failed, "terminals: test teardown failed");
}

async function closeKept(scope: string): Promise<void> {
	await daemonConnection(async (connection) => {
		const kept = await listTerminals(connection, scope);
		await closeAll(kept.map((terminal) => () => closeTerminal(connection, scope, terminal.id)));
	});
}

/** A connection of the test's own to this machine's daemon, also while the server is stopped. */
export async function daemonConnection<T>(work: (connection: Connection) => Promise<T>): Promise<T> {
	const daemon = piEnvDaemons().local;
	assert.ok(daemon !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
	const connection = new Connection({ command: [daemon] });
	try {
		return await work(connection);
	} finally {
		await connection.close();
	}
}
