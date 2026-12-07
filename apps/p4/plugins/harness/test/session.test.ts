// The session object the parts get (`session.ts`, target §6): the holding's things of a kind; `hold` a plain reference
// each time, held as long as the context it is given lasts (a give's `ready` or `effect` context) or until the harness
// closes, two parts' references to one object sharing one wire hold (Chord's), nothing accumulating per declaration;
// `env` the environment the parts give at a location.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type Contract,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	memoryLinkPair,
	obj,
	type P4Principal,
	plugin,
	Server,
	Session,
	until,
	withCancel,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { ExecutionEnv, HeldThing, Holding, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { SERVER } from "../../../src/app.ts";
import { collected } from "../../../test/until.ts";
import { openSession } from "../session.ts";

const testNames = plugin("test");

/** A remote object on the server, as a part holds one (the declaration evaluated anew: a reload, a copy). */
const declare = () => testNames.remote("placed", { version: 1, params: {}, hostAddress: () => Server(), state: {} });
const Placed = declare();
const Kind = testNames.thing("kind", { version: 1, ticks: {}, input: obj({}) });

let hosts: Host<P4Principal>[] = [];

afterEach(async () => {
	for (const host of hosts.reverse()) await host.close(context);
	hosts = [];
});

/** A server serving `Placed` and a session's worker linked to it; the runtime the session object reads. */
async function linked(): Promise<{ server: Host<P4Principal>; runtime: WorkerRuntime }> {
	const server = createHost<P4Principal>({ address: Server(), principal: SERVER, onError: () => {} });
	await server.load([{ name: "test", facet: defineFacet((h) => h.serve(Placed, () => ({}))) }], context);
	const worker = createHost<P4Principal>({
		address: Session({ session: ids.session("s1") }),
		principal: { kind: "worker", session: ids.session("s1") },
		onError: () => {},
	});
	await worker.load([], context);
	hosts.push(server, worker);
	const [up, down] = memoryLinkPair();
	worker.connect(up, { principal: SERVER, trusted: true }, context);
	server.accept(down, { principal: { kind: "worker", session: ids.session("s1") }, trusted: true }, context);
	// The session object reads only the runtime's session id and host.
	return { server, runtime: { session: "s1", host: worker } as unknown as WorkerRuntime };
}

/** The session object of `runtime`, holding nothing. */
const sessionOf = (runtime: WorkerRuntime) =>
	openSession(
		runtime,
		() => undefined,
		async () => undefined,
		async () => undefined,
	);

/** The holds the server serves `Placed` for (its presence entries: one per wire hold). */
const wireHolds = (server: Host<P4Principal>) => server.references(Placed).value.length;

describe("the session object", () => {
	it("gives each part a reference of its own; two parts' references to one object share one wire hold", async () => {
		const { server, runtime } = await linked();
		const { session, release } = sessionOf(runtime);
		const one = session.hold(Placed, {}, context);
		const two = session.hold(declare(), {}, context);
		assert.notEqual(two, one);
		await until(one.state, (state) => state.kind === "live", context);
		await until(two.state, (state) => state.kind === "live", context);
		assert.equal(wireHolds(server), 1);
		release();
		// Ended at once (a release that lets go of nothing fails here, not in the wait below).
		assert.equal(one.state.value.kind, "ended");
		assert.equal(two.state.value.kind, "ended");
		await until(server.references(Placed), (presence) => presence.length === 0, context);
	});

	it("lets a hold go with the give's context it was made with, and every hold at the harness's close", async () => {
		const { server, runtime } = await linked();
		const { session, release } = sessionOf(runtime);
		const { context: give, cancel } = withCancel(context);
		const kept = session.hold(Placed, {}, give);
		const other = session.hold(Placed, {}, context);
		await until(kept.state, (state) => state.kind === "live", context);
		// The give ends (a reload, a withdrawn holding, the part replaced): its hold goes, the other stays.
		cancel(new Error("the give ended"));
		assert.equal(kept.state.value.kind, "ended");
		assert.equal(other.state.value.kind !== "ended", true);
		release();
		assert.equal(other.state.value.kind, "ended");
		await until(server.references(Placed), (presence) => presence.length === 0, context);
	});

	it("keeps nothing of a reloaded declaration, nor of 24 copies, once their gives ended", async () => {
		// Opus's G and Astra's 24 copies (review rounds 3 and 4): each copy a module of its own, held by a give that ends.
		const { server, runtime } = await linked();
		const { session, release } = sessionOf(runtime);
		const held = async (i: number) => {
			const code = `export const declare = (names, Server) => names.remote("placed", { version: 1, params: {}, hostAddress: () => Server(), state: {} }); // copy ${i}`;
			const copy = (await import(`data:text/javascript,${encodeURIComponent(code)}`)) as {
				declare: (names: typeof testNames, at: typeof Server) => Contract;
			};
			const { context: give, cancel } = withCancel(context);
			const declared = copy.declare(testNames, Server);
			const ref = session.hold(declared, {}, give);
			await until(ref.state, (state) => state.kind === "live", context);
			assert.equal(wireHolds(server), 1);
			cancel(new Error("the give ended"));
			// The module stays in the loader's cache; its declaration and the reference must not stay with the session.
			return [new WeakRef(ref), new WeakRef(declared)];
		};
		const refs: WeakRef<object>[] = [];
		for (let i = 0; i < 24; i++) refs.push(...(await held(i)));
		assert.ok(await collected(refs), `${refs.filter((ref) => ref.deref() !== undefined).length} of 48 kept`);
		release();
	});

	it("answers the holding's things of a kind, none for a kind it doesn't hold", async () => {
		const { runtime } = await linked();
		const thing = { thing: "n1" } as unknown as HeldThing;
		const holding: Holding = { workspace: ids.workspace("w1"), things: new Map([[Kind.name, [thing]]]) };
		const { session } = openSession(
			runtime,
			() => holding,
			async () => undefined,
			async () => undefined,
		);
		assert.deepEqual(session.things(Kind), [thing]);
		assert.equal(session.workspace, "w1");
		assert.deepEqual(session.things(testNames.thing("other", { version: 1, ticks: {}, input: obj({}) })), []);
	});

	it("answers the environment the parts give at a location, none where they give none", async () => {
		const { runtime } = await linked();
		const env = { cwd: "/w" } as unknown as ExecutionEnv;
		const given = { machine: ids.thing("m1"), folder: ids.folder("/w") };
		const { session } = openSession(
			runtime,
			() => undefined,
			async () => undefined,
			async (location) => (location.machine === given.machine ? env : undefined),
		);
		assert.equal(await session.env(given, context), env);
		assert.equal(await session.env({ ...given, machine: ids.thing("m2") }, context), undefined);
	});
});
