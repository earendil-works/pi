// Final teardown closes detached and ended terminals even after a failed close, leaving another Pi's alone.

import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { it } from "node:test";
import { uuidv7 } from "@earendil-works/p4/v1";
import { closeTerminal, listTerminals, openTerminal } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { daemonConnection } from "../../../test/kept-terminals.ts";
import { closeTerminalTest, keptOf, scopeOf } from "./kept-terminals.ts";

it("closes only this Pi's terminals and reports a failed close after running the others", async (test) => {
	const pi = ids.workspace(uuidv7());
	const other = ids.workspace(uuidv7());
	for (const scope of [scopeOf(pi), scopeOf(other)]) {
		test.after(() =>
			daemonConnection(async (connection) => {
				for (const { id } of await listTerminals(connection, scope)) await closeTerminal(connection, scope, id);
			}),
		);
	}
	await daemonConnection(async (connection) => {
		// `sh`: the default shell where `SHELL` names it.
		const open = (scope: string) =>
			openTerminal(connection, {
				cwd: tmpdir(),
				env: { SHELL: "/bin/sh" },
				cols: 80,
				rows: 24,
				keep: { scope },
				onData: () => {},
			});
		(await open(scopeOf(pi))).detach();
		const ended = await open(scopeOf(pi));
		ended.write("exit 7\n");
		assert.equal(await ended.exited, 7);
		(await open(scopeOf(other))).detach();
	});
	assert.equal((await keptOf(pi)).length, 2);
	const failure = new Error("browser close failed");
	let stopped = false;
	await assert.rejects(
		closeTerminalTest(
			pi,
			{
				close: async () => {
					throw failure;
				},
			},
			{
				close: async () => {
					stopped = true;
				},
			},
		),
		{ name: "AggregateError", errors: [failure] },
	);
	assert.ok(stopped);
	assert.deepEqual(await keptOf(pi), []);
	assert.equal((await keptOf(other)).length, 1);
});
