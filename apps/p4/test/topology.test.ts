// The topology tier (`test/topology.ts`): the server and session workers as hosts in one process. What it pins of the
// base: the route's admission (a caller reaches a session's worker only while `SessionAccess` lets it in, followed
// live; a worker never reaches another session's worker; the server's own holds are admitted without asking; no worker
// starts for a refused caller), the runner's and the control plugin's facets reloaded while in use, and what a hold of
// a session's worker costs in counted reads.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	isChordError,
	type P4Principal,
	until,
} from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { Probe } from "./plugins/probe/contract.ts";
import { ANN, letIn, shut } from "./support.ts";
import { type Topology, topology } from "./topology.ts";
import { eventually, within } from "./until.ts";

const BOB: P4Principal = { kind: "person", person: ids.person("bob"), name: "Bob" };

let running: Topology | undefined;

afterEach(async () => {
	await running?.close();
	running = undefined;
});

/** A topology with session `s1`, which the probe lets Ann in on; `idleMs` is each worker's idle time. */
async function withSession(idleMs?: number) {
	const t = await topology(context, idleMs);
	running = t;
	const id = ids.session("s1");
	await letIn(t.server, id, ANN, context);
	return { t, id };
}

/** Whether `promise` rejects with a ChordError of `code`. */
async function refused(promise: Promise<unknown>, code: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => isChordError(error) && error.code === code);
}

describe("the route's admission", () => {
	it("starts a session's worker for a caller its agent thing lets in, and none for one it doesn't", async () => {
		const { t, id } = await withSession();
		const bob = await t.client(BOB);
		await refused(bob.get(Probe, { session: id }, context, { readyTimeout: 1000 }), "forbidden");
		assert.equal(t.workers.has(id), false, "no worker started for a caller its agent thing doesn't let in");
		const ann = await t.client(ANN);
		assert.equal((await ann.get(Probe, { session: id }, context)).state.value.kind, "live");
		assert.equal(t.workers.has(id), true);
	});

	it("cuts a holder off the moment its agent thing lets it out, and lets it in again live", async () => {
		const { t, id } = await withSession();
		const probe = await (await t.client(ANN)).get(Probe, { session: id }, context);
		await shut(t.server, id, ANN, context);
		await until(probe.state, (state) => state.kind === "failed", within("Ann cut off", context));
		await letIn(t.server, id, ANN, context);
		const again = await (await t.client(ANN)).get(Probe, { session: id }, context);
		assert.equal(again.state.value.kind, "live");
	});

	it("never lets a session's worker reach another session's worker, whatever the other's agent thing says", async () => {
		const { t, id } = await withSession();
		await letIn(t.server, ids.session("s2"), { kind: "worker", session: ids.session(id) }, context);
		const worker = await t.client({ kind: "worker", session: ids.session(id) });
		await refused(worker.get(Probe, { session: ids.session("s2") }, context, { readyTimeout: 1000 }), "forbidden");
		assert.equal(t.workers.has("s2"), false, "no worker started for a refused principal");
	});

	it("admits the server's own holds without asking the agent thing", async () => {
		const { t } = await withSession();
		const probe = await t.server.get(Probe, { session: ids.session("nobody-let-in") }, context);
		assert.equal(probe.state.value.kind, "live");
	});
});

describe("the current worker", () => {
	it("is the greeted worker's incarnation until its link closes, for the report fence", async () => {
		const { t, id } = await withSession();
		assert.equal(t.currentWorker(id), undefined);
		await (await t.client(ANN)).get(Probe, { session: id }, context);
		const worker = t.workers.get(id)!;
		await eventually(
			() => t.currentWorker(id),
			(current) => current === worker.host.incarnation,
		);
		await worker.host.close(context);
		await eventually(
			() => t.currentWorker(id),
			(current) => current === undefined,
		);
	});

	it("is followed: running from the greeting until the link closes, told to the session's observers only", async () => {
		const { t, id } = await withSession();
		const seen: boolean[] = [];
		const others: boolean[] = [];
		const observer = (into: boolean[]): FollowObserver<boolean> => ({
			advance: (call) => {
				if (call.kind === "value") into.push(call.value);
			},
			end: () => {},
		});
		const followed = await t.followWorker(id)(observer(seen), context);
		const other = await t.followWorker("s2")(observer(others), context);
		assert.ok(followed !== undefined && other !== undefined);
		assert.equal(followed.value, false);
		await (await t.client(ANN)).get(Probe, { session: id }, context);
		await eventually(
			() => seen.join(),
			(told) => told === "true",
		);
		await t.workers.get(id)!.host.close(context);
		await eventually(
			() => seen.join(),
			(told) => told === "true,false",
		);
		assert.deepEqual(others, [], "another session's observers are told nothing");
		followed.detach();
		other.detach();
	});
});

describe("reloads while in use", () => {
	it("the control plugin: its commands `stop` and `apply` are there again", async () => {
		const { t } = await withSession();
		const commands = async () => {
			const served = (await t.server.registry(ServerCommands, context)).value;
			return ["stop", "apply"].map((name) => served.get(name) !== undefined);
		};
		assert.deepEqual(await commands(), [true, true]);
		await t.reload("pi.control");
		assert.deepEqual(await commands(), [true, true]);
		assert.deepEqual(t.errors, []);
	});

	it("the runner's worker facet: a worker still stops itself once idle", async () => {
		const { t, id } = await withSession(200);
		const probe = await (await t.client(ANN)).get(Probe, { session: id }, context);
		await t.reload("pi.runner", id);
		probe.release();
		await eventually(
			async () => t.closed,
			(closed) => closed.includes(id),
		);
		assert.deepEqual(t.errors, []);
	});
});

describe("counted work", () => {
	// The route's admission follows the caller's `SessionAccess`: one read (the probe's answer) per caller, shared by
	// every hold of that caller; the worker's own start reads nothing on the server.
	it("a hold of a session's worker costs the caller's one agent-thing read; a second hold of the same caller none", async () => {
		const { t, id } = await withSession();
		const ann = await t.client(ANN);
		const runs = () => t.count("chord.query.runs");
		const before = runs();
		await ann.get(Probe, { session: id }, context);
		const first = runs();
		await (await t.client(ANN)).get(Probe, { session: id }, context);
		assert.deepEqual([first - before, runs() - first], [1, 0]);
	});
});
