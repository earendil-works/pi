// The holding on a session's worker (`holding.ts`; target §6, §7, §9; ERNDL-1250 test 15), the worker a host linked to
// the sessions server: a box (a kind on version 2 of an interface, serving version 1 too) and This-device-like local
// devices given to the session's agents. Each part on the worker takes a thing at the binding selected for it: the
// box's kind part and a part of the interface's current version share one reference, a part built against the
// interface's older copy gets a hold of its own (reading through the older version's mappings), a part with no binding
// goes without the thing while the others keep it; a list is published only once every reference of the first set
// settled; a slot whose things didn't change keeps its array when another slot changes; a thing taken away lets go of
// its reference.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	awaitWithContext,
	constant,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	evolveInterface,
	type Host,
	method,
	oneOf,
	type PiRoamPrincipal,
	plugin,
	type SessionId,
	str,
	until,
} from "@earendil-works/pi-roam/v1";
import { thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { within } from "@earendil-works/pi-roam/v1/testing";
import {
	HeldThings,
	type Holding,
	interfaceSlot,
	thingHarness,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { type HarnessWorld, harnessWorld } from "../../../test/harness-world.ts";
import { DEVICES, Local } from "../../../test/things/devices.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { collected } from "../../../test/until.ts";
import { AgentThings } from "../own.ts";
import sessionsWorker from "../worker.ts";
import { SESSIONS, type SessionsServer, sessionsServer } from "./sessions.ts";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** The interface: a status, `ping` (Work, for agents from Viewer). */
const Probe1 = testNames.interface("probe", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	methods: { ping: method(undefined, str()) },
	ticks: { work: { label: label("work"), for: "agents", gives: ["ping"], atLeast: "viewer" } },
});

/** Its next version: the status another word; version 1 reads through the mapping. */
const Probe2 = evolveInterface(Probe1, (e) => e.state("status", oneOf("ok", "down")), {
	1: { state: { status: (now: "ok" | "down") => (now === "ok" ? ("ready" as const) : ("unavailable" as const)) } },
});

/** A version no kind implements: a part built against it has no binding. */
const Probe3 = evolveInterface(Probe2, (e) => e.state("status", oneOf("up", "off")), {
	2: { state: { status: (now: "up" | "off") => (now === "up" ? ("ok" as const) : ("down" as const)) } },
});

/** A box: on version 2 of the interface since its own version 2. */
const BoxV1 = testNames.thing("box", { implements: Probe1, version: 1, make: { atLeast: "editor" }, ticks: {} });
const BoxV2 = BoxV1.evolve((e) => e, { implements: Probe2 });

/** The probe's owner, the box's server side (status `ok`), and the devices (a local one in Pi, its own slot). */
const SERVERS = [
	DEVICES,
	{ name: "test-probe", facet: defineFacet((host) => thingInterface(host, Probe2)) },
	{
		name: "test-box",
		facet: defineFacet((host) =>
			thingServer(host, BoxV2, { implement: () => ({ status: constant("ok" as const), ping: async () => "pong" }) }),
		),
	},
];

/** The parts' plugin: the local device's and the box's kind parts, and a part of the probe's current version. */
const PLUGIN = "test.parts";

/** A plugin whose probe part was built against the older copy (version 1), and one against version 3. */
const OLDER = "test.older";
const NEWER = "test.newer";

/** The plugins giving parts on the worker (a plugin gives one part per interface: its slot). */
const PARTS = [
	{
		name: PLUGIN,
		facet: defineFacet((_host, self) => {
			thingHarness(self, Local, () => ({}));
			thingHarness(self, BoxV2, () => ({}));
			thingHarness(self, Probe2, () => ({}));
		}),
	},
	{ name: OLDER, facet: defineFacet((_host, self) => thingHarness(self, Probe1, () => ({}))) },
	{ name: NEWER, facet: defineFacet((_host, self) => thingHarness(self, Probe3, () => ({}))) },
];

let s: SessionsServer;
let w: HarnessWorld | undefined;

beforeEach(async () => {
	s = await sessionsServer(context, SERVERS);
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
	await s.close();
});

/** Session `session`'s worker, linked to the sessions server, as the current worker the base records. */
async function workerOf(session: SessionId): Promise<HarnessWorld> {
	w = await harnessWorld(context, {
		standIn: false,
		session,
		server: s.n.host,
		facets: [{ name: SESSIONS, facet: sessionsWorker }, ...PARTS],
	});
	s.current.set(session, w.host.incarnation);
	return w;
}

/** A box made in Pi (the session's agents get Work on it by default). */
const box = () => s.n.things.make({ kind: BoxV2.name, workspace: s.n.pi, name: "Box", input: {}, by: BY }, context);

describe("the holding", () => {
	it("holds a thing once per binding: the kind part and the current interface share it, an older copy's part has its own", async () => {
		const thing = await box();
		const worker = await workerOf(await s.session("Robot"));
		const held = await worker.host.registry(HeldThings, context);
		const holding = (await until(
			held,
			(value) => value?.things.get(BoxV2.name) !== undefined,
			within("the box", context),
		))!;
		const [kind] = holding.things.get(BoxV2.name)!;
		const [current] = holding.things.get(interfaceSlot(Probe2.name, PLUGIN))!;
		const [older] = holding.things.get(interfaceSlot(Probe1.name, OLDER))!;
		assert.deepEqual([kind?.thing, current?.thing, older?.thing], [thing, thing, thing]);
		assert.equal(current?.ref, kind?.ref, "one reference for one binding");
		assert.notEqual(older?.ref, kind?.ref, "the older copy's part holds its own");
		const status = (ref: unknown) => (ref as { readonly status: { readonly value: string } }).status.value;
		assert.deepEqual([status(kind?.ref), status(older?.ref)], ["ok", "ready"]);
		// The part built against a version no kind implements goes without the box; the others keep it.
		assert.equal(holding.things.get(interfaceSlot(Probe3.name, NEWER)), undefined);
	});

	it("publishes the first set whole, once every reference settled", async () => {
		await box();
		await box();
		const session = await s.session("Robot");
		const seen: (Holding | null | undefined)[] = [];
		const whole = Promise.withResolvers<void>();
		w = await harnessWorld(context, {
			standIn: false,
			session,
			server: s.n.host,
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				...PARTS,
				{
					name: "test.seen",
					facet: defineFacet((host) =>
						// Every value the holding publishes, from the first.
						contribute(host, "test.seen", (self) =>
							self.on(self.registry(HeldThings), ({ value }) => {
								seen.push(value);
								if (value?.things.get(BoxV2.name)?.length === 2) whole.resolve();
							}),
						),
					),
				},
			],
		});
		s.current.set(session, w.host.incarnation);
		// Waited for in the routine itself, not through another watch of the registry: a routine busy when a value
		// arrives gets it one macrotask later by design (Chord §14), so another watcher may see the set first.
		await awaitWithContext(whole.promise, within("both boxes, seen by the routine", context));
		const first = seen.find((value) => value !== undefined && value !== null);
		assert.deepEqual(
			[first?.things.get(BoxV2.name)?.length, first?.things.get(Local.name)?.length],
			[2, 1],
			"the first set published whole",
		);
	});

	it("keeps a slot's array while its things stay the same, when another slot changes", async () => {
		const thing = await box();
		const worker = await workerOf(await s.session("Robot"));
		const held = await worker.host.registry(HeldThings, context);
		const before = (await until(
			held,
			(value) => value?.things.get(BoxV2.name) !== undefined && value.things.get(Local.name) !== undefined,
			within("the box and the device", context),
		))!;
		const second = await box();
		const after = (await until(
			held,
			(value) => value?.things.get(BoxV2.name)?.length === 2,
			within("the second box", context),
		))!;
		assert.deepEqual(
			after.things
				.get(BoxV2.name)!
				.map((each) => each.thing)
				.sort(),
			[thing, second].sort(),
		);
		assert.equal(after.things.get(Local.name), before.things.get(Local.name), "the device's slot kept its array");
	});

	it("lets go of a thing's reference once it is taken away", async () => {
		await box();
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const held = await worker.host.registry(HeldThings, context);
		await until(held, (value) => value?.things.get(Local.name) !== undefined, within("the device", context));
		// The device's reference, kept weakly only: the test holds no holding.
		const { thing, ref } = (() => {
			const [device] = held.value!.things.get(Local.name)!;
			return { thing: device!.thing, ref: new WeakRef(device!.ref) };
		})();
		// Hidden in the session: the device is no longer there for its agents.
		await s.n.things.setSwitch({ workspace: session, item: { kind: "thing", thing }, shown: false }, context);
		await until(
			held,
			(value) => value?.things.get(Local.name) === undefined,
			within("the device taken away", context),
		);
		assert.ok(await collected([ref]), "the taken-away thing's reference is collected");
	});
});

describe("the session's objects", () => {
	it("holds the session's workspace and its agent thing as the worker, published with every list once both are live", async () => {
		const session = await s.session("Robot");
		const worker = await workerOf(session);
		const held = await worker.host.registry(HeldThings, context);
		const holding = (await until(
			held,
			(value) => value !== undefined && value !== null,
			within("the holding", context),
		))!;
		assert.deepEqual([holding.here.state.value.kind, holding.agent.state.value.kind], ["live", "live"]);
		assert.equal((holding.here.info.value as { workspace: string }).workspace, session);
		// The agent thing's own state, as its agents read it (no model chosen for the session).
		assert.equal(holding.agent.model.value, null);
		await box();
		const next = (await until(
			held,
			(value) => (value?.things.get(BoxV2.name)?.length ?? 0) > 0,
			within("the box", context),
		))!;
		assert.deepEqual([next.here, next.agent], [holding.here, holding.agent], "the same pair");
	});

	it("holds nothing of a kind with tools only: its things are given to the agents, no hold of them made (counted)", async (t) => {
		const Card = testNames.thing("card", {
			version: 1,
			make: { atLeast: "editor" },
			ticks: { read: { label: label("read"), for: "all", atLeast: "viewer" } },
		});
		const cards = defineFacet((host) => thingServer(host, Card, { implement: () => ({}) }));
		await s.close();
		s = await sessionsServer(context, [...SERVERS, { name: "test-cards", facet: cards }]);
		const session = await s.session("Robot");
		await s.n.things.make({ kind: Card.name, workspace: session, name: "Card", input: {}, by: BY }, context);
		// Every host's holds (the worker's among them) counted by contract: none of the card's kind.
		const prototype = Object.getPrototypeOf(s.n.host) as Host<PiRoamPrincipal>;
		const holdOf = prototype.hold;
		const holds = new Map<string, number>();
		t.mock.method(prototype, "hold", function (this: Host<PiRoamPrincipal>, ...args: Parameters<typeof holdOf>) {
			holds.set(args[0].name, (holds.get(args[0].name) ?? 0) + 1);
			return holdOf.apply(this, args);
		});
		w = await harnessWorld(context, {
			standIn: false,
			session,
			server: s.n.host,
			facets: [
				{ name: SESSIONS, facet: sessionsWorker },
				...PARTS,
				{
					name: "test.card-tools",
					facet: defineFacet((_host, self) => thingTools(self, Card, { description: "Cards.", tools: () => [] })),
				},
			],
		});
		const held = await w.host.registry(HeldThings, context);
		const given = await w.host.get(AgentThings, { session }, context);
		const watch = await given.things.watch(context);
		assert.ok(
			watch.value.rows.some((row) => row.kind === Card.name),
			"the card is given to the session's agents",
		);
		await watch.stop();
		await box();
		const holding = (await until(
			held,
			(value) => (value?.things.get(BoxV2.name)?.length ?? 0) > 0,
			within("the box", context),
		))!;
		assert.equal(holding.things.get(Card.name), undefined, "no card held");
		assert.ok((holds.get(BoxV2.contract.name) ?? 0) > 0, "the box held: the count sees the holding's holds");
		assert.equal(holds.get(Card.contract.name), undefined, "no hold of the card's kind made");
	});
});
