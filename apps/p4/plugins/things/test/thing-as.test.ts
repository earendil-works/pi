// Holding a thing through an interface on the server (`thing-as.ts`, target §7): `thingAs(self, I)` holds the real
// object of the thing's kind (from the caller's answer), at the newest version the server binds that implemented exactly
// the requested interface identity, typed as the interface; an older consumer binds an older served version and reads
// through its mappings; a refused version is skipped; a kind not installed (`UNINSTALLED`), one implementing no such
// version (`INTERFACE_VERSION`) and one implementing another copy of it (`INTERFACE_MISMATCH`) are told apart, the last
// two reported once per holder and kind registration; the selection works on identities, never version numbers (a
// rollback, the same wire shape with other audiences); the owner's history is what kinds are compared with: a kind its
// owner contradicts implements nothing in the kinds' view, the answers and the interface's Make offers alike, and it
// is reported, as is a kind implementing only an older version; an owner older than a kind contradicts nothing. The
// page's binding (`pageBinding`, what `useThingAs` selects with): the newest version both the server binds and the
// page knows, with the page's handle; `NOT_ON_THIS_HOST` without the kind's page facet or for a version only another
// build has, `UNINSTALLED` and `INTERFACE_VERSION` from the server's side first; a changed advertisement selects again
// (no match refuses, a match keeps the handle); separate builds whose fifth versions differ bind their shared fourth.
// The page reports a refusal naming a party to update once per kind registration and interface, and what it told goes
// with the registration (garbage).

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import {
	type Context,
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	method,
	nul,
	oneOf,
	type P4Principal,
	PluginError,
	plugin,
	str,
	type TableItem,
	withTicks,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, eventually } from "../../../test/until.ts";
import { type Advertised, type PageBinding, pageBinding, type Selection, selectBinding } from "../binding.ts";
import { type RegisteredKind, type ServedBinding, ThingsStore } from "../contract.server.ts";
import { callerKeyOf, type Source } from "../contract.ts";
import { evolveInterface, type ThingInterface } from "../interface.ts";
import { kindAccepts, servedOf } from "../interface-accepts.ts";
import type { InterfaceRef } from "../interface-ref.ts";
import type { KindInfo } from "../kind.ts";
import { kindView, ThingKindsView } from "../kinds-view.ts";
import { NO_PARENT } from "../tables.ts";
import { type InterfaceHolder, thingAs } from "../thing-as.ts";
import { reportOnce } from "../thing-as-page.ts";
import { thingInterface } from "../thing-interface.ts";
import type { ThingPage } from "../thing-page.ts";
import { thingServer } from "../thing-server.ts";
import { Workspace } from "../workspace.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** The interface: a status (Use), `ping` (Work, for agents), and Watch (for people, giving nothing, not by default). */
const Probe1 = testNames.interface("probe", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	methods: { ping: method(undefined, str()) },
	ticks: {
		use: { label: label("use"), for: "people" },
		watch: { label: label("watch"), for: "people" },
		work: { label: label("work"), for: "agents", gives: ["ping"] },
	},
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});
/** Its next version: the status an object. */
const Probe2 = evolveInterface(Probe1, (e) => e.state("status", oneOf("ok", "down")), {
	1: { state: { status: (now: "ok" | "down") => (now === "ok" ? ("ready" as const) : ("unavailable" as const)) } },
});

/** A kind implementing it, with a tick of its own (Edit including Use), on version 2 of the interface since its own 2. */
const BoxV1 = testNames.thing("box", {
	implements: Probe1,
	version: 1,
	makers: "anyone",
	ticks: { edit: { label: label("edit"), for: "people", gives: ["use"] } },
});
const BoxV2 = BoxV1.evolve((e) => e, { implements: Probe2 });

/** The kind's plugin at `Kind` (version 1 or 2), its `ping` answering `pong <thing>`. */
const boxPlugin = (Kind: typeof BoxV1 | typeof BoxV2) =>
	defineFacet((host) =>
		thingServer(host, Kind as typeof BoxV2, {
			implement: ({ thing }) => ({ status: constant("ok" as const), ping: async () => `pong ${thing}` }),
		}),
	);

/** A consumer plugin holding things as `Interface`: its holder, once its object is live. */
function consumer<I extends ThingInterface>(Interface: I) {
	const holder: { as?: InterfaceHolder<I> } = {};
	const facet = defineFacet((host) =>
		contribute(host, "test.consumer", (self) => {
			holder.as = thingAs(self, Interface);
		}),
	);
	return { holder, plugin: { name: "test-consumer", facet } };
}

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A world with the box plugin at `box`, the owner when `owned`, and a consumer of `Interface`; a box made in Pi. */
async function boxes<I extends ThingInterface>(t: TestContext, Interface: I, box = boxPlugin(BoxV2), owned = true) {
	t.mock.method(console, "error", () => {});
	const { holder, plugin } = consumer(Interface);
	const owner = { name: "test-probe", facet: defineFacet((host) => thingInterface(host, Probe2)) };
	w = await world(context, [...(owned ? [owner] : []), { name: "test-box", facet: box }, plugin]);
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const thing = await store.make({ kind: BoxV2.name, name: "b", workspace: pi, input: {}, by: BY }, context);
	await eventually(
		() => holder.as,
		(as) => as !== undefined,
	);
	/** Holds the box as the interface in a call scope and runs `use` on it there (the reference goes with the scope). */
	const hold = <T>(use: (ref: InterfaceRef<I>, ctx: Ctx<P4Principal>) => Promise<T> | T, principal?: P4Principal) =>
		w!.host.root(
			async (ctx) => use(await holder.as!({ workspace: pi, thing: ids.thing(thing, Interface) }, ctx), ctx),
			context,
			principal === undefined ? {} : { principal },
		);
	return { pi, thing, hold, store };
}

/** The `PluginError` code `run` rejects with. */
async function refusal(run: () => Promise<unknown>): Promise<string> {
	try {
		await run();
	} catch (error) {
		return error instanceof PluginError ? error.code : String(error);
	}
	return "held";
}

describe("a thing held as an interface", () => {
	it("is the kind's own object at its current version, typed as the interface, its members by the caller's grant", async (t) => {
		const { thing, hold } = await boxes(t, Probe2);
		const seen = await hold(async (ref, ctx) => [
			ref.status.value,
			await ref.ping!(ctx),
			ref.granted.has("work"),
			// `granted` iterates every name truthfully, the kind's own Edit too; `has` is typed by the interface's.
			[...ref.granted].includes("edit"),
		]);
		assert.deepEqual(seen, ["ok", `pong ${thing}`, true, true]);
	});

	it("binds an older served version for an older consumer, which reads through its mappings", async (t) => {
		const { hold } = await boxes(t, Probe1);
		assert.equal(await hold((ref) => ref.status.value), "ready");
	});

	it("holds an older consumer's own version of a kind whose history starts at 2: it reads the mapped value (Astra)", async (t) => {
		const K2 = testNames.thing("box", { version: 2, implements: Probe1, makers: "anyone", ticks: {} });
		const K3 = K2.evolve((e) => e, { implements: Probe2 });
		const box = defineFacet((host) =>
			thingServer(host, K3, { implement: () => ({ status: constant("ok" as const), ping: async () => "" }) }),
		);
		const { hold } = await boxes(t, Probe1, box);
		assert.equal(await hold((ref) => ref.status.value), "ready");
	});

	it("binds a kind two versions on (an interface step, then a kind-only one) for a consumer of the first", async (t) => {
		const BoxV3 = BoxV2.evolve((e) => e.addState("label", str()));
		const box = defineFacet((host) =>
			thingServer(host, BoxV3, {
				implement: () => ({ status: constant("down" as const), label: constant("l"), ping: async () => "" }),
			}),
		);
		const { hold } = await boxes(t, Probe1, box);
		assert.deepEqual(await hold((ref) => [ref.status.value, "label" in ref]), ["unavailable", false]);
	});

	it("skips a version its interface's step refuses: not served, so a consumer of the older one is refused", async (t) => {
		const Refusing = evolveInterface(Probe1, (e) => e.removeState("status"), { 1: { state: { status: "refuse" } } });
		const Cut = BoxV1.evolve((e) => e, { implements: Refusing });
		const box = defineFacet((host) => thingServer(host, Cut, { implement: () => ({ ping: async () => "" }) }));
		const { hold } = await boxes(t, Probe1, box, false);
		assert.equal(await refusal(() => hold(() => null)), "p4.things.interface-version");
		const view = await w!.host.get(ThingKindsView, {}, context);
		assert.deepEqual(
			view.kinds.value[Cut.name]?.served.map(({ version }) => version),
			[2],
		);
		view.release();
	});

	it("serves a removed method to an older consumer through its step's replacement, with the object's current members", async (t) => {
		// v2 removes `ping`; its replacement serves v1's holders through v2's `pong`, on the object it is called on.
		const Pinging = evolveInterface(Probe1, (e) => e.removeMethod("ping").addMethod("pong", nul(), str()), {
			1: {
				methods: {
					// Annotated (see `evolveInterface`): `current` is the object's members, v2's `pong` among them.
					ping: {
						call: async (_args: unknown, ctx: Context, current: { pong(ctx: Context): Promise<string> }) =>
							`via ${await current.pong(ctx)}`,
					},
				},
			},
		});
		const Ponger = BoxV1.evolve((e) => e, { implements: Pinging });
		const box = defineFacet((host) =>
			thingServer(host, Ponger, {
				implement: ({ thing }) => ({ status: constant("ready" as const), pong: async () => `pong ${thing}` }),
			}),
		);
		const { thing, hold } = await boxes(t, Probe1, box, false);
		assert.equal(await hold((ref, ctx) => ref.ping!(ctx)), `via pong ${thing}`);
	});

	it("tells a kind not installed from one implementing no such version, the latter reported once per holder and kind registration", async (t) => {
		const { hold } = await boxes(t, Probe1, boxPlugin(BoxV2));
		const reported = t.mock.method(console, "error", () => {});
		await w!.reload(
			"test-box",
			context,
			defineFacet(() => {}),
		);
		assert.equal(await refusal(() => hold(() => null)), "p4.things.uninstalled");
		const Probe3 = evolveInterface(Probe2, (e) => e.addState("label", str()));
		// A consumer of a version no kind version implemented.
		const later = consumer(Probe3);
		await w!.close(context);
		w = await world(context, [{ name: "test-box", facet: boxPlugin(BoxV2) }, later.plugin]);
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const thing = await store.make({ kind: BoxV2.name, name: "b", workspace: pi, input: {}, by: BY }, context);
		await eventually(
			() => later.holder.as,
			(as) => as !== undefined,
		);
		const asLater = () =>
			w!.host.root((ctx) => later.holder.as!({ workspace: pi, thing: ids.thing(thing, Probe3) }, ctx), context);
		assert.equal(await refusal(asLater), "p4.things.interface-version");
		assert.equal(await refusal(asLater), "p4.things.interface-version");
		assert.equal(
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes("holding a thing as test.probe v3"))
				.length,
			1,
		);
	});

	it("is denied as the kind's own object is where the caller is given nothing", async (t) => {
		const { hold } = await boxes(t, Probe2);
		const error = await hold(() => null, { kind: "person", person: ids.person("nobody"), name: "N" }).catch(
			(e: unknown) => e,
		);
		assert.ok(isChordError(error, "forbidden"));
	});

	it("refuses a consumer's copy of the version its owner declares otherwise, and a kind's copy the owner contradicts", async (t) => {
		// The same name and version with another audience for a tick: another identity.
		const Copy = testNames.interface("probe", {
			version: 1,
			state: { status: oneOf("ready", "unavailable") },
			methods: { ping: method(undefined, str()) },
			ticks: {
				use: { label: label("use"), for: "all" },
				work: { label: label("work"), for: "agents", gives: ["ping"] },
			},
			defaultTicks: { everyone: ["use"], agents: ["work"] },
		});
		assert.equal(Copy.identity.version, Probe1.identity.version);
		assert.notEqual(Copy.identity.fingerprint, Probe1.identity.fingerprint);
		const { hold } = await boxes(t, Copy);
		assert.equal(await refusal(() => hold(() => null)), "p4.things.interface-mismatch");
	});
});

describe("against the owner's history", () => {
	/** The owner's plugin as `face`'s owner. */
	const ownerOf = (face: ThingInterface) => defineFacet((host) => thingInterface(host, face));
	/** An owner whose version 1 is another copy. */
	const OtherOwner = testNames.interface("probe", { version: 1, ticks: { see: { label: label("see") } } });

	it("refuses a consumer of a version neither owner nor kind has with `INTERFACE_VERSION`, not `INTERFACE_MISMATCH`", async (t) => {
		const { hold } = await boxes(t, Probe2, boxPlugin(BoxV1));
		await w!.reload("test-probe", context, ownerOf(Probe1));
		assert.equal(await refusal(() => hold(() => null)), "p4.things.interface-version");
	});

	it("gives a contradicted kind the same `implements` in the kinds' view and in answers (Astra)", async (t) => {
		// The kind at Probe v1, its owner's v1 another copy.
		const { store, pi, thing } = await boxes(t, Probe1, boxPlugin(BoxV1));
		await w!.reload("test-probe", context, ownerOf(OtherOwner));
		const view = await w!.host.get(ThingKindsView, {}, context);
		await eventually(
			() => view.kinds.value["test.box"]?.implements,
			(face) => face === "",
		);
		const answer = await store.answerOf(
			{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "server" }) },
			context,
		);
		assert.deepEqual([view.kinds.value["test.box"]?.implements, answer?.implements], ["", ""]);
		view.release();
	});

	it("offers a contradicted kind through no Make of its interface, as the kinds' view lists it (Astra)", async (t) => {
		const { pi, store } = await boxes(t, Probe1, boxPlugin(BoxV1));
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person" as const, person: ada };
		await store.putParty({ workspace: pi, party, source: BY }, context);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: pi, thing: pi, party, tick: "@make:test.probe", gives: true }] },
			context,
		);
		const makes = () =>
			w!.host.root(async (ctx) => (await ctx.get(Workspace, { workspace: pi })).makes!.value, context, {
				principal: { kind: "person", person: ada, name: "Ada" },
			});
		assert.deepEqual(await makes(), ["test.box"]);
		await w!.reload("test-probe", context, ownerOf(OtherOwner));
		const view = await w!.host.get(ThingKindsView, {}, context);
		await eventually(
			() => view.kinds.value["test.box"]?.implements,
			(face) => face === "",
		);
		view.release();
		assert.deepEqual(await makes(), []);
	});
});

describe("selection by identities (pure)", () => {
	/** A registration of `test.box` serving `served` (versions of `BoxV2`'s chain). */
	const item = (served: RegisteredKind["served"]): TableItem<RegisteredKind> => ({
		plugin: "test-box",
		value: { ...BoxV2.info, served },
	});
	/** What `thingServer` registers as served for `info` (its mapping, `servedOf`). */
	const served = (info: KindInfo) => servedOf(kindAccepts(info).bindable);
	const [v1, v2] = served(BoxV2.info) as [ServedBinding, ServedBinding];

	it("takes the newest served version implementing exactly the requested identity", () => {
		const both = selectBinding(Probe1.identity, ids.kind("test.box"), item([v1, v2]), undefined);
		assert.deepEqual(both.kind === "bound" ? both.binding : both, v1);
		const now = selectBinding(Probe2.identity, ids.kind("test.box"), item([v1, v2]), undefined);
		assert.equal(now.kind === "bound" ? now.binding.contract : undefined, BoxV2.contract);
		// Of two served versions implementing it (a kind-only step after the interface's), the newer.
		const BoxV3 = BoxV2.evolve((e) => e.addState("label", str()));
		const v3 = served(BoxV3.info)[2]!;
		const three = { plugin: "test-box", value: { ...BoxV3.info, served: [v1, v2, v3] } };
		const newest = selectBinding(Probe2.identity, ids.kind("test.box"), three, undefined);
		assert.equal(newest.kind === "bound" ? newest.binding.contract : undefined, BoxV3.contract);
	});

	it("binds a kind whose history starts above version 1 by its handle, its kind-only step too (Opus, Astra)", () => {
		const Base = testNames.thing("box", { implements: Probe1, version: 4, ticks: {} });
		for (const Kind of [Base, Base.evolve((e) => e.addState("label", str()))]) {
			const chosen = selectBinding(
				Probe1.identity,
				Kind.name,
				{ plugin: "p", value: { ...Kind.info, served: served(Kind.info) } },
				undefined,
			);
			assert.equal(chosen.kind === "bound" ? chosen.binding.contract : undefined, Kind.contract);
		}
	});

	it("binds what the server serves: a server rolled back to version 1 binds it for a consumer of its interface", () => {
		const rolledBack = selectBinding(Probe1.identity, ids.kind("test.box"), item([v1]), undefined);
		assert.equal(rolledBack.kind, "bound");
		// The newer interface version is served by nothing there: refused, not cast.
		const newer = selectBinding(Probe2.identity, ids.kind("test.box"), item([v1]), undefined);
		assert.equal(newer.kind === "refused" ? newer.error.code : "bound", "p4.things.interface-version");
	});

	it("skips a version a refusal cuts off: it isn't served, so selection falls back or refuses", () => {
		const cut = selectBinding(Probe1.identity, ids.kind("test.box"), item([v2]), undefined);
		assert.equal(cut.kind === "refused" ? cut.error.code : "bound", "p4.things.interface-version");
	});

	it("refuses the same version with another fingerprint (another copy): `INTERFACE_MISMATCH`", () => {
		const other = { ...Probe1.identity, fingerprint: "other" };
		const refusedCopy = selectBinding(other, ids.kind("test.box"), item([v1, v2]), undefined);
		assert.equal(refusedCopy.kind === "refused" ? refusedCopy.error.code : "bound", "p4.things.interface-mismatch");
	});

	it("refuses a binding its installed owner declares otherwise, naming the owner as it declares itself", () => {
		const owner = {
			plugin: "suite/probe",
			value: { name: "test.probe", versions: [{ ...Probe1.identity, fingerprint: "x" }] },
		};
		const contradicted = selectBinding(Probe1.identity, ids.kind("test.box"), item([v1]), owner);
		assert.equal(contradicted.kind === "refused" ? contradicted.error.code : "bound", "p4.things.interface-mismatch");
		assert.match(contradicted.kind === "refused" ? contradicted.error.message : "", /owner's \(test\)/);
	});

	it("names the kind's plugin as it declares itself, never the folder Chord knows it by", () => {
		const kind = plugin("acme.polls").kindName("poll");
		const face = plugin("acme.core").kindName("pollable");
		const registered = {
			plugin: "suite/polls",
			value: { ...BoxV2.info, served: [{ ...v1, implements: { name: face, version: 1, fingerprint: "v1" } }] },
		};
		const chosen = selectBinding({ name: face, version: 2, fingerprint: "v2" }, kind, registered, undefined);
		assert.match(chosen.kind === "refused" ? chosen.error.message : "", /update the acme\.polls plugin/);
	});

	it("binds a version its installed owner doesn't know yet (an owner older than the kind)", () => {
		const owner = { plugin: "test-probe", value: { name: "test.probe", versions: [Probe1.identity] } };
		const ahead = selectBinding(Probe2.identity, ids.kind("test.box"), item([v1, v2]), owner);
		assert.equal(ahead.kind, "bound");
	});
});

describe("the page's binding (pure)", () => {
	/** What the server advertises with `kinds` installed (each serving what `thingServer` serves), the owner at v2. */
	const advertised = (...kinds: readonly KindInfo[]): Advertised => ({
		kinds: new Map(
			kinds.map((info) => [
				info.name,
				kindView({ ...info, served: servedOf(kindAccepts(info).bindable) }, new Map()),
			]),
		),
		interfaces: {
			"test.probe": { plugin: ids.pluginPath("test-probe"), versions: [Probe1.identity, Probe2.identity] },
		},
	});
	const code = (chosen: Selection<PageBinding>) => (chosen.kind === "refused" ? chosen.error.code : "bound");
	const handle = (chosen: Selection<PageBinding>) => (chosen.kind === "bound" ? chosen.binding.contract : undefined);
	/** A build of `test.box` to its version 4, alike in every build (v2 implements `Probe2`). */
	const fourth = () =>
		testNames
			.thing("box", { implements: Probe1, version: 1, makers: "anyone", ticks: {} })
			.evolve((e) => e, { implements: Probe2 })
			.evolve((e) => e.addState("label", str()))
			.evolve((e) => e.addState("size", str()));

	it("binds the newest version both the server and this page bind, with this page's handle", () => {
		const both = advertised(BoxV2.info);
		assert.equal(
			handle(pageBinding(Probe2.identity, ids.kind("test.box"), BoxV2.info.versions, both)),
			BoxV2.contract,
		);
		const older = pageBinding(Probe1.identity, ids.kind("test.box"), BoxV2.info.versions, both);
		assert.equal(handle(older), BoxV2.info.versions[0]!.contract);
	});

	it("refuses `NOT_ON_THIS_HOST` without the kind's page facet, and for a version only another build has", () => {
		const both = advertised(BoxV2.info);
		const unloaded = pageBinding(Probe2.identity, ids.kind("test.box"), undefined, both);
		assert.equal(code(unloaded), "p4.things.not-on-this-host");
		assert.match(unloaded.kind === "refused" ? unloaded.error.message : "", /page facet isn't loaded/);
		// This page's v2 is another build: the server binds its own v2, which this page doesn't know.
		const Other = BoxV1.evolve((e) => e.addState("note", str()), { implements: Probe2 });
		const another = pageBinding(Probe2.identity, ids.kind("test.box"), Other.info.versions, both);
		assert.equal(code(another), "p4.things.not-on-this-host");
		assert.match(another.kind === "refused" ? another.error.message : "", /another build/);
		// Their shared v1 still binds.
		assert.equal(
			handle(pageBinding(Probe1.identity, ids.kind("test.box"), Other.info.versions, both)),
			BoxV1.contract,
		);
	});

	it("tells `UNINSTALLED` and `INTERFACE_VERSION` apart: the server's refusals come first", () => {
		const none = pageBinding(Probe2.identity, ids.kind("test.box"), BoxV2.info.versions, advertised());
		assert.equal(code(none), "p4.things.uninstalled");
		// The server at v1 binds no v2 consumer: the party to update is named, though this page knows v2.
		const behind = pageBinding(Probe2.identity, ids.kind("test.box"), BoxV2.info.versions, advertised(BoxV1.info));
		assert.equal(code(behind), "p4.things.interface-version");
		assert.match(behind.kind === "refused" ? behind.error.message : "", /update the test plugin/);
	});

	it("selects again on a changed advertisement: no match refuses, a match keeps the same handle", () => {
		const chain = BoxV2.info.versions;
		const first = pageBinding(Probe2.identity, ids.kind("test.box"), chain, advertised(BoxV2.info));
		assert.equal(handle(first), BoxV2.contract);
		// The server rolled back to v1 without an unbind: the binding is withdrawn.
		assert.equal(
			code(pageBinding(Probe2.identity, ids.kind("test.box"), chain, advertised(BoxV1.info))),
			"p4.things.interface-version",
		);
		// Another kind's data changed: the same handle, so the page's hold (keyed by contract and params) stays.
		const Lamp = testNames.thing("lamp", { version: 1, makers: "anyone", ticks: {} });
		const later = pageBinding(Probe2.identity, ids.kind("test.box"), chain, advertised(BoxV2.info, Lamp.info));
		assert.equal(handle(later), handle(first));
	});

	it("separate builds whose fifth versions differ bind their shared fourth, by identity, with this page's handle", () => {
		const server = { v5: fourth().evolve((e) => e.addState("a", str())) };
		const v4 = fourth();
		const page = { v4, v5: v4.evolve((e) => e.addState("b", str())) };
		assert.notEqual(server.v5.contract.fingerprint, page.v5.contract.fingerprint);
		const chosen = pageBinding(
			Probe2.identity,
			ids.kind("test.box"),
			page.v5.info.versions,
			advertised(server.v5.info),
		);
		assert.equal(chosen.kind === "bound" ? chosen.binding.version : 0, 4);
		assert.equal(handle(chosen), page.v4.contract);
		// The server's own holders bind its fifth.
		const onServer = selectBinding(
			Probe2.identity,
			ids.kind("test.box"),
			{ plugin: "test-box", value: { ...server.v5.info, served: servedOf(kindAccepts(server.v5.info).bindable) } },
			undefined,
		);
		assert.equal(onServer.kind === "bound" ? onServer.binding.contract : undefined, server.v5.contract);
	});
});

describe("the page's reports of a refusal", () => {
	// Opus's round-1 nit: a GC test per cache.
	it("tells one naming a party to update once per registration and interface, kept no longer than the registration", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		const behind = new PluginError("p4.things.interface-version", "things: behind", {});
		let page: ThingPage | undefined = {
			kind: ids.kind("test.box"),
			info: BoxV2.info,
			contract: BoxV2.contract,
			follows: new Map(),
			views: [],
		};
		reportOnce(page, Probe2, behind);
		reportOnce(page, Probe2, behind);
		reportOnce(page, Probe1, behind);
		// A refusal naming nobody to update isn't told.
		reportOnce(
			{ kind: ids.kind("test.box"), info: BoxV2.info, contract: BoxV2.contract, follows: new Map(), views: [] },
			Probe2,
			new PluginError("p4.things.uninstalled", "gone", {}),
		);
		assert.equal(reported.mock.callCount(), 2);
		// A new registration of the kind (a reload) is told again.
		reportOnce(
			{ kind: ids.kind("test.box"), info: BoxV2.info, contract: BoxV2.contract, follows: new Map(), views: [] },
			Probe2,
			behind,
		);
		assert.equal(reported.mock.callCount(), 3);
		const registration = new WeakRef(page);
		page = undefined;
		assert.ok(await collected([registration]), "the told refusals keep their registration");
	});
});

describe("the owner's history against the kinds", () => {
	it("lists a kind the owner contradicts as implementing nothing, and reports it once; and one implementing only an older version", async (t) => {
		const reported = t.mock.method(console, "error", () => {});
		// The owner at version 2, a kind on version 1 only.
		w = await world(context, [
			{ name: "test-probe", facet: defineFacet((host) => thingInterface(host, Probe2)) },
			{ name: "test-box", facet: boxPlugin(BoxV1) },
		]);
		await eventually(
			() => reported.mock.calls.map((call) => String(call.arguments[0])).join("\n"),
			(text) =>
				text.includes(
					"test.box (test-box) implements test.probe v1; v2 consumers can't use it: update the test plugin",
				),
		);
		const view = await w.host.get(ThingKindsView, {}, context);
		assert.equal(view.kinds.value["test.box"]?.implements, "test.probe");
		assert.deepEqual(view.interfaces.value["test.probe"]?.versions, [Probe1.identity, Probe2.identity]);
		assert.deepEqual(
			view.kinds.value["test.box"]?.served.map(({ version }) => version),
			[1],
		);
		view.release();
		// An owner whose version 1 is another copy: the kind isn't listed as implementing it, and is reported.
		const Other = testNames.interface("probe", { version: 1, ticks: { see: { label: label("see") } } });
		await w.reload(
			"test-probe",
			context,
			defineFacet((host) => thingInterface(host, Other)),
		);
		const again = await w.host.get(ThingKindsView, {}, context);
		await eventually(
			() => again.kinds.value["test.box"]?.implements,
			(face) => face === "",
		);
		again.release();
		// Each told once while the registrations stand.
		const told = (text: string) =>
			reported.mock.calls.filter((call) => String(call.arguments[0]).includes(text)).length;
		assert.deepEqual([told("its owner (test-probe) declares otherwise"), told("v2 consumers can't use it")], [1, 1]);
	});
});

describe("withTicks on a thing held as an interface", () => {
	it("refuses a tick not granted, also one that gives no member", async (t) => {
		const { pi, thing, hold, store } = await boxes(t, Probe2);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "person", person: ada }, source: BY }, context);
		// A person given Use by default: neither Watch (giving nothing) nor Work is hers.
		const hers = await hold(
			(ref) => [withTicks(ref, "use") !== undefined, withTicks(ref, "watch"), withTicks(ref, "work")],
			{ kind: "person", person: ada, name: "Ada" },
		);
		assert.deepEqual(hers, [true, undefined, undefined]);
		// The server is granted every tick of the kind: Work's `ping`, typed as there.
		assert.equal(await hold((ref, ctx) => withTicks(ref, "work")?.ping(ctx)), `pong ${thing}`);
	});

	it("refuses an old tick name still granted whose members at that version moved to another tick (Astra; Chord's rule for older holders' grants)", async (t) => {
		// v1's Use gave `ping`; v2 moves `ping` to Watch. A v1 consumer granted only Use has no `ping`.
		const Moving1 = testNames.interface("probe", {
			version: 1,
			methods: { ping: method(undefined, str()) },
			ticks: {
				use: { label: label("use"), for: "people", gives: ["ping"] },
				watch: { label: label("watch"), for: "people" },
			},
			defaultTicks: { everyone: ["use"] },
		});
		const Moving2 = evolveInterface(Moving1, (e) =>
			e.changeTick("use", { gives: [] }).changeTick("watch", { gives: ["ping"] }),
		);
		const K1 = testNames.thing("box", { version: 1, implements: Moving1, ticks: {}, makers: "people" });
		const K2 = K1.evolve((e) => e, { implements: Moving2 });
		const box = defineFacet((host) => thingServer(host, K2, { implement: () => ({ ping: async () => "pong" }) }));
		const { pi, hold, store } = await boxes(t, Moving1, box, false);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "person", person: ada }, source: BY }, context);
		const seen = await hold((ref) => [ref.ping === undefined, withTicks(ref, "use") === undefined], {
			kind: "person",
			person: ada,
			name: "Ada",
		});
		assert.deepEqual(seen, [true, true]);
	});
});
