// The session object the parts get (`session.ts`, target §6): the holding's things of a kind, `hold` once per placed
// object (Chord's `placedKey`: name, version, fingerprint, params and placement; a declaration evaluated again names
// the same object) for the harness's life, shared by every part, released and let go of when the harness closes.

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
	remote,
	Server,
	Session,
	str,
	until,
} from "@earendil-works/p4/v1";
import type { HeldThing, Holding, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { collected } from "../../../test/until.ts";
import { openSession } from "../session.ts";

const Probe = local("test.probe", { version: 1, params: { name: str() }, members: {} });
const ProbeV2 = local("test.probe", { version: 2, params: { name: str() }, members: {} });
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

	it("holds another version of a contract apart, and lets go of every hold once released", async () => {
		const runtime = await worker();
		const { session, release } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			context,
		);
		// The references live only in this function: once released, nothing but the session object held them.
		const refs = (() => {
			const v1 = session.hold(Probe, { name: "a" }, context);
			const v2 = session.hold(ProbeV2, { name: "a" }, context);
			assert.notEqual(v2, v1);
			assert.equal(session.hold(ProbeV2, { name: "a" }, context), v2);
			return [new WeakRef(v1), new WeakRef(v2)];
		})();
		release();
		assert.ok(await collected(refs));
	});

	it("holds two declarations placed apart under one name, version and fingerprint apart", async () => {
		const runtime = await worker();
		const fields = { version: 1, params: {}, state: {} };
		const AtServer = remote("test.placed", { ...fields, hostAddress: () => Server() });
		const Elsewhere = remote("test.placed", { ...fields, hostAddress: () => Session({ id: "other" }) });
		assert.equal(AtServer.fingerprint, Elsewhere.fingerprint);
		const { session, release } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			context,
		);
		const here = session.hold(AtServer, {}, context);
		assert.notEqual(session.hold(Elsewhere, {}, context), here);
		assert.equal(session.hold(AtServer, {}, context), here);
		release();
	});

	it("shares one reference for a declaration evaluated again: its declaring plugin reloaded", async () => {
		// Opus's repro G (review round 3): the declaring module evaluated again gives a new, equal declaration.
		const declare = () => local("test.probe", { version: 1, params: { name: str() }, members: {} });
		const runtime = await worker();
		const { session, release } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			context,
		);
		const old = session.hold(declare(), { name: "a" }, context);
		await until(old.state, (state) => state.kind === "live", context);
		assert.equal(session.hold(declare(), { name: "a" }, context), old);
		release();
	});

	it("holds one reference for 24 independently loaded copies of one placed contract", async () => {
		// Astra's repro (review round 3): each copy a module of its own, as plugins loaded apart.
		const runtime = await worker();
		const { session, release } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			context,
		);
		const refs = new Set<object>();
		for (let i = 0; i < 24; i++) {
			const code = `export const declare = (remote, Server) => remote("test.placed", { version: 1, params: {}, hostAddress: () => Server(), state: {} }); // copy ${i}`;
			const copy = (await import(`data:text/javascript,${encodeURIComponent(code)}`)) as {
				declare: (make: typeof remote, at: typeof Server) => ReturnType<typeof remote>;
			};
			refs.add(session.hold(copy.declare(remote, Server), {}, context));
		}
		assert.equal(refs.size, 1);
		release();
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
