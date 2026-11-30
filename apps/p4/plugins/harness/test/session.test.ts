// The session object the parts get (`session.ts`, target §6): the holding's things of a kind, `hold` once per contract
// and params for the harness's life, shared by every part, released when the harness closes.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	defineThing,
	type Host,
	local,
	obj,
	type P4Principal,
	str,
	until,
} from "@earendil-works/p4/v1";
import type { HeldThing, Holding, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { openSession } from "../session.ts";

const Probe = local("test.probe", { version: 1, params: { name: str() }, members: {} });
const Kind = defineThing("test.kind", { version: 1, ticks: {}, input: obj({}) });

let host: Host<P4Principal> | undefined;

afterEach(async () => {
	await host?.close(context);
	host = undefined;
});

/** A worker host serving the probe; the runtime the session object reads (its session and host). */
async function worker(): Promise<WorkerRuntime> {
	host = createHost<P4Principal>({ onError: (error) => assert.fail(JSON.stringify(error)) });
	await host.load([{ name: "test", facet: defineFacet((h) => h.serve(Probe, () => ({}))) }], context);
	// The session object reads only the runtime's session id and host.
	return { session: "s1", host } as unknown as WorkerRuntime;
}

describe("the session object", () => {
	it("holds a contract once per params, shares it, and releases every hold when the harness closes", async () => {
		const runtime = await worker();
		const { session, release } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			context,
		);
		const a = session.hold(Probe, { name: "a" }, context);
		assert.equal(session.hold(Probe, { name: "a" }, context), a);
		const b = session.hold(Probe, { name: "b" }, context);
		assert.notEqual(b, a);
		await until(b.state, (state) => state.kind === "live", context);
		release();
		assert.deepEqual([a.state.value.kind, b.state.value.kind], ["ended", "ended"]);
	});

	it("answers the holding's things of a kind, none for a kind it doesn't hold", async () => {
		const runtime = await worker();
		const thing = { thing: "n1" } as unknown as HeldThing;
		const holding: Holding = { workspace: "w1", things: new Map([[Kind.name, [thing]]]) };
		const { session } = openSession(
			runtime,
			() => holding,
			async () => undefined,
			context,
		);
		assert.deepEqual(session.things(Kind), [thing]);
		assert.equal(session.workspace, "w1");
		assert.deepEqual(session.things(defineThing("test.other", { version: 1, ticks: {}, input: obj({}) })), []);
	});
});
