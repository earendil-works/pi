// Radius's MCP server the plugin keeps in Pi (`mcp-sync.ts`, `kept-thing.ts`) after a stop between two of the plugin's
// writes, on a real server against a stand-in Radius: its document is left in the stopped store as the stop left it,
// and the server started again on the same data. A removal the stop interrupted (`going`) is resumed at the next start.
// Under device policy (a folder of the test's own): locked on meanwhile, the removal the lock refuses keeps the server
// made, the switch on, failing nothing; one deleted whose word (`gone`) the stop lost is made again under its key, and
// when a restriction refuses that make at the start, once only the restriction lifts.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, withTicks } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";
import { lockedOn } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccount } from "../contract.ts";
import { keptMcpIn, leaveKeptMcp, type McpInPi, mcpServersIn, type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(async () => {
	const errors = [...(w?.t.errors ?? [])];
	await w?.close();
	assert.deepEqual(errors, []);
});

/** Waits until the MCP servers in Pi on `t` (the world's server by default) pass `done`. */
function serversUntil(done: (now: readonly McpInPi[]) => boolean, t: TestServer = w.t): Promise<readonly McpInPi[]> {
	return eventually(() => mcpServersIn(t.host, w.pi), done);
}

/** Deletes thing `thing` in Pi by hand, as the owner. */
function removeByHand(thing: ThingId): Promise<null> {
	return w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing }, ctx));
}

describe("a stop between two of the plugin's writes", () => {
	let next: TestServer | undefined;

	afterEach(async () => {
		const errors = [...(next?.errors ?? [])];
		await next?.close(context);
		next = undefined;
		assert.deepEqual(errors, [], "nothing failed after the restart");
	});

	it("resumes the server's removal it interrupted (going) at the next start", async () => {
		await w.signIn();
		const [made] = await serversUntil((now) => now.length === 1);
		await w.t.stop(context);
		leaveKeptMcp(w.t.dataDir, { on: false, place: { kind: "going", thing: made!.thing } });
		next = await w.t.restart(context);
		await serversUntil((now) => now.length === 0, next!);
		await eventually(
			async () => keptMcpIn(next!.dataDir),
			(kept) => kept.place.kind === "none",
		);
	});
});

describe("the tools switch under device policy", () => {
	let admin: string;
	/** Writes device policy's pi.json with `kinds`. */
	const restrict = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
	/** Writes device policy's pi.json with the Radius account's entry `entry`. */
	const policy = (entry: object) => restrict({ [RadiusAccount.name]: entry });

	beforeEach(async () => {
		// This describe's own world: the one the file's hook made has no device policy folder.
		await w.close();
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-radius-admin-")));
		w = await radiusWorld({ admin: { folder: admin } });
	});

	afterEach(() => rm(admin, { recursive: true, force: true }));

	describe("under device policy, a stop between two of the plugin's writes", () => {
		let next: TestServer | undefined;

		afterEach(async () => {
			const errors = [...(next?.errors ?? [])];
			await next?.close(context);
			next = undefined;
			assert.deepEqual(errors, [], "nothing failed after the restart");
		});

		it("locked on while its removal was going, keeps the server made at the next start, failing nothing", async (t) => {
			const reported = t.mock.method(console, "error", () => {});
			await w.signIn();
			const [made] = await serversUntil((now) => now.length === 1);
			await w.t.stop(context);
			// Turned off and being removed at the stop; the lock came in while it was down.
			leaveKeptMcp(w.t.dataDir, { on: false, place: { kind: "going", thing: made!.thing } });
			await policy({ value: { tools: true }, lock: true });
			next = await w.t.restart(context);
			await lockedOn(next.host, RadiusAccount.name, "the tools switch locked on");
			await eventually(
				async () => keptMcpIn(next!.dataDir),
				(kept) => kept.on && kept.place.kind === "made" && kept.place.thing === made!.thing,
			);
			assert.deepEqual(await mcpServersIn(next.host, w.pi), [made], "the server kept");
			const failures = reported.mock.calls
				.map(({ arguments: [line] }) => String(line))
				.filter((line) => line.includes("radius:"));
			assert.deepEqual(failures, [], "the removal the lock refused reported as no failure");
		});

		it("locked on, makes its server again at the next start when the stop left it named though deleted", async () => {
			await w.signIn();
			const [made] = await serversUntil((now) => now.length === 1);
			await removeByHand(made!.thing);
			await serversUntil((now) => now.length === 0);
			await w.t.stop(context);
			// Its deletion's word (`gone`) lost at the stop: the document still names it, the switch on.
			leaveKeptMcp(w.t.dataDir, { on: true, place: { kind: "made", thing: made!.thing } });
			await policy({ value: { tools: true }, lock: true });
			next = await w.t.restart(context);
			await lockedOn(next.host, RadiusAccount.name, "the tools switch locked on");
			const [again] = await serversUntil((now) => now.length === 1, next!);
			assert.equal(again?.thing, made!.thing, "made again under its key");
			assert.deepEqual(keptMcpIn(next.dataDir), { on: true, place: { kind: "made", thing: made!.thing } });
		});

		it("locked on, makes the server a restriction refused at the next start once the restriction lifts", async (t) => {
			const reported = t.mock.method(console, "error", () => {});
			await w.signIn();
			const [made] = await serversUntil((now) => now.length === 1);
			await removeByHand(made!.thing);
			await serversUntil((now) => now.length === 0);
			await w.t.stop(context);
			leaveKeptMcp(w.t.dataDir, { on: true, place: { kind: "made", thing: made!.thing } });
			// Locked on, and for now no MCP server may be made: the pass at the start is refused.
			const lock = { [RadiusAccount.name]: { value: { tools: true }, lock: true } };
			await restrict({ ...lock, [McpServerKind.name]: { make: "none" } });
			next = await w.t.restart(context);
			await lockedOn(next.host, RadiusAccount.name, "the tools switch locked on");
			await eventually(
				async () =>
					reported.mock.calls.some(({ arguments: [line] }) => String(line).includes("MCP server was not made")),
				(refused) => refused,
			);
			// Only the restriction lifts: no switch, sign-in or lock changes; the server is made under its key.
			await restrict(lock);
			const [again] = await serversUntil((now) => now.length === 1, next!);
			assert.equal(again?.thing, made!.thing, "made under its key once the restriction lifted");
		});
	});
});
