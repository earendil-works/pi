// The read and send tools' start (`tools.ts`, `readStart`), on a stubbed `TerminalTools` and a stubbed call scope:
// the harness's and the server's halves are their own tests (worker restarts in `worker.test.ts`, a read from `from`
// in the server's). A read whose answer a restart lost, after the server moved the agents' read cursor, runs again
// from the start its first run kept, on the same terminal by its id, so it answers the same output; a send keeps its
// start before its keys go, and its rerun reads from there too; a new call starts at the agents' read cursor.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Host,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { HarnessTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { TerminalTools } from "../own.ts";
import { READ_TOOL, SEND_TOOL } from "../tool-names.ts";
import { terminalTools } from "../tools.ts";

/** The session the stubs serve (a fixture's id: these tests make no session). */
const SESSION = "s1" as SessionId;

/**
 * A terminal whose output is `output`, served by a stub `TerminalTools`: `cursor` answers the agents' read cursor;
 * `read` and `send` answer the output from `from` and move the cursor to its end, the first `lose` of them then
 * failing as a restart would (the server's work done, its answer lost).
 */
function stubTerminal(output: string, lose: number) {
	const calls: { method: string; target: unknown; from: number | undefined }[] = [];
	let cursor = 0;
	let lost = 0;
	const answer = (method: string, { target, from }: { target: unknown; from?: number }) => {
		calls.push({ method, target, from });
		const start = from ?? cursor;
		cursor = output.length;
		if (lost++ < lose) throw new Error("the link is down");
		return { window: 1, terminal: "t1", running: true, output: output.slice(start), screen: false, skipped: 0 };
	};
	const tools = {
		cursor: async () => ({ terminal: "t1", offset: cursor }),
		read: async (args: { target: unknown; from?: number }) => answer("read", args),
		send: async (args: { target: unknown; from?: number }) => answer("send", args),
	};
	const ctx = {
		principal: { kind: "worker", session: SESSION },
		get: async (Type: { name: string }) => {
			if (Type.name === TerminalTools.name) return tools;
			throw new Error(`no ${Type.name} here`);
		},
	};
	// The stand-in answers only what the tools read of it.
	const host = { root: (fn: (scope: unknown) => Promise<unknown>) => fn(ctx) } as unknown as Host<PiRoamPrincipal>;
	return { calls, host };
}

/** A call scope's memos, kept across the call's runs as Durable keeps them. */
function stubApi() {
	const memos = new Map<string, unknown>();
	return {
		taskId: 7,
		conversationId: 1,
		memo: async (name: string, ...rest: unknown[]) => {
			if (rest.length === 2 && !memos.has(name)) memos.set(name, rest[0]);
			return memos.get(name);
		},
	};
}

/** The stub's terminal as the tools name it once they know its id. */
const T1 = { kind: "terminal", terminal: "t1" };

/** Tool `name` of the six. */
const tool = (name: string): HarnessTool =>
	terminalTools(SESSION, async () => undefined).find((each) => each.name === name)!;

/** Runs `name` with `args` once in `host`, as a run of the call `api` scopes. */
const run = (name: string, args: object, api: object, host: Host<PiRoamPrincipal>) =>
	tool(name).execute(args as never, api as never, withChordHost(host, context)) as Promise<{
		structuredOutput: { output: string };
	}>;

describe("a read's start", () => {
	it("is kept by its first run: a rerun after its answer was lost reads the same output", async () => {
		const { calls, host } = stubTerminal("$ make\nok", 1);
		const api = stubApi();
		await assert.rejects(run(READ_TOOL, { window: 1 }, api, host), /the link is down/);
		const again = await run(READ_TOOL, { window: 1 }, api, host);
		assert.equal(again.structuredOutput.output, "$ make\nok");
		assert.deepEqual(
			calls.map(({ target, from }) => [target, from]),
			[
				[T1, 0],
				[T1, 0],
			],
			"both runs read terminal t1 by its id, from 0",
		);
	});

	it("is kept by a send before its keys go: its rerun reads what followed them from there", async () => {
		const { calls, host } = stubTerminal("$ echo hi\nhi", 1);
		const api = stubApi();
		await assert.rejects(run(SEND_TOOL, { window: 1, keys: ["echo hi", "Enter"] }, api, host), /the link is down/);
		const again = await run(SEND_TOOL, { window: 1, keys: ["echo hi", "Enter"] }, api, host);
		assert.equal(again.structuredOutput.output, "$ echo hi\nhi");
		assert.deepEqual(
			calls.map(({ method, from }) => [method, from]),
			[
				["send", 0],
				["send", 0],
			],
		);
	});

	it("is the agents' read cursor for a new call", async () => {
		const { calls, host } = stubTerminal("one", 0);
		await run(READ_TOOL, { window: 1 }, stubApi(), host);
		await run(READ_TOOL, { window: 1 }, stubApi(), host);
		assert.deepEqual(
			calls.map(({ from }) => from),
			[0, 3],
		);
	});
});
