// The keeper (`keeper.ts`, target §7): one connection per machine on the server, made through its kind's connector (the
// box kind's counted, steered stand-in, `BoxConnects`), shared by every caller and kept across calls, each machine
// through its own kind's connector by the server's answer; a caller's cancel ends only its own wait and keeps nothing
// of it while the connect goes on; a failed connect, also a connector that throws at once, is not kept, so the next
// reach tries again, and the machine's status is `unavailable` until a connect succeeds. A connection is dropped and
// closed by `reconnectMachine` (the next reach connects anew), by `machineGone` (the box's `deleted`: its status
// forgotten too), when its kind's connector is replaced (its plugin reloaded; also replaced and put back before anyone
// looked) or goes (uninstalled), and at the keeper's end (the environments plugin reloaded, the server closing); a
// connect in flight when its connection is dropped is closed when it resolves, never kept, and its callers are refused
// at the drop. Another kind's connector changing keeps it. Nothing happens for a machine with none, and a dropped
// connection is let go (GC), and so is a replaced connector while the keeper lives. A machine's home (the keeper's `home`,
// the keeper's `home`) is its kept host's. A second contribution to `MachineConnections` is reported, the keeper's
// kept. A machine its judgement holds back (`ThingBlocks`: here its place archived, gone to server code) is never
// reached: its connection closes, a connect under way is abandoned, a reach is refused, and once it is let in the next
// reach connects; the keeper holds the judgement only while it keeps the machine's connection. Under device policy's
// real block (`make: "none"` on the machines' interface) the same, refused with the policy's reason, and once relaxed
// the next reach connects. A reach waiting for the judgement joins the connection kept then: a drop meanwhile refuses
// it and starts nothing; it connects through the connector of now; finding the connector withdrawn (with another reach
// too: both answer none), or cancelled as the only one, its hold goes.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	type PiRoamPrincipal,
	plugin,
	until,
	type WorkspaceId,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import { makeThing, OneThing, ThingBlocks, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { deviceRuntime, type PolicedConfig, policedConfig } from "../../../test/device-runtime.ts";
import { BOX_HOME, BoxConnects, connectedBoxes, TestBox } from "../../../test/test-machine.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { TestArea } from "../../../test/things/kinds.ts";
import { type World, world } from "../../../test/things/world.ts";
import { collected, eventually } from "../../../test/until.ts";
import {
	MachineConnections,
	type MachineConnector,
	type MachineHost,
	MachineHosts,
	machineGone,
	reachMachine,
	reconnectMachine,
} from "../contract.server.ts";
import { Machine, type MachineId, ThisDevice } from "../contract.ts";
import { MachineKeeper } from "../own.server.ts";
import environmentsServer from "../server.ts";

/** The environments plugin as a test host loads it. */
const ENVIRONMENTS = { name: "pi.environments", facet: environmentsServer };

/** A plugin contributing a connector for a kind of its own, which a test reloads to change another kind's connector. */
const OTHER_HOSTS = {
	name: "test-other-hosts",
	facet: defineFacet((host) =>
		contribute(host, plugin("test.other").id("hosts"), (self) =>
			self.contribute(MachineHosts, {
				kind: ids.kind("test.other"),
				connect: () => Promise.reject(new Error("never asked: no thing of this kind")),
			}),
		),
	),
};

let boxes: BoxConnects;
let w: World;
/** The world while the case has not closed it itself. */
let open: World | undefined;
let box: MachineId;
/** This device's home, data and state directories. */
let dir: string;

beforeEach(async () => {
	boxes = new BoxConnects();
	dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-keeper-")));
	w = await world(context, [deviceRuntime(dir, () => w.host), ENVIRONMENTS, connectedBoxes(boxes), OTHER_HOSTS]);
	open = w;
	box = await makeBox("Build box");
});

afterEach(async () => {
	await open?.close(context);
	open = undefined;
	await rm(dir, { recursive: true, force: true });
});

/** Makes a box named `name` in Pi. */
async function makeBox(name: string): Promise<MachineId> {
	const things = await w.host.get(Things, {}, context);
	const pi = await things.pi({}, context);
	const made = await makeThing(things, TestBox, { workspace: pi, name, input: {}, by: BY }, context);
	return ids.thing(made.thing, Machine);
}

/** The keeper's side as the server reads it now. */
async function keep() {
	return (await w.host.registry(MachineConnections, context)).value;
}

/** Reaches `machine` through the keeper as the server does (`reachMachine`, its kind from the server's answer in Pi). */
async function reachIn(machine: MachineId, ctx = context): Promise<MachineHost | undefined> {
	const things = await w.host.get(Things, {}, context);
	return reachMachine(things, await keep(), await things.pi({}, context), machine, ctx);
}

/** Reaches the box as the server does. */
function reachBox(ctx = context): Promise<MachineHost | undefined> {
	return reachIn(box, ctx);
}

/** Runs `fn` as server code with a `ctx` (what a kind's hook or method has). */
function asServer(fn: (ctx: Parameters<typeof machineGone>[1]) => Promise<void>): Promise<void> {
	return w.host.root(fn, context);
}

/** Waits until the box's connect was asked for `count` times. */
function connectsReach(count: number): Promise<number> {
	return eventually(
		() => boxes.connects,
		(connects) => connects === count,
	);
}

/**
 * A reach of the box under a context of its own, cancelled once it waits in the keeper: a weak reference to that
 * context's signal, once the reach was refused.
 */
async function cancelledReach(): Promise<WeakRef<AbortSignal>> {
	const { context: cancelled, cancel } = withCancel(context);
	const waiting = (await keep()).reach(box, TestBox.name, cancelled);
	cancel();
	await assert.rejects(waiting);
	return new WeakRef(cancelled.abortSignal!);
}

describe("one connection per machine", () => {
	it("serves every caller from one connect, kept across calls", async () => {
		const first = await reachBox();
		const second = await reachBox();
		assert.equal(boxes.connects, 1, "a single connect for every caller");
		const [third, fourth] = await Promise.all([reachBox(), reachBox()]);
		assert.equal(boxes.connects, 1, "a single connect for callers at once too");
		assert.ok(
			first !== undefined && first === second && second === third && third === fourth,
			"the same host for every caller",
		);
	});

	it("reaches each machine through its own kind's connector, by the server's answer", async () => {
		const one = await w.host.get(OneThing, { kind: ThisDevice.name }, context);
		const found = await until(one.thing, (thing) => thing !== "", within("This device", context));
		one.release();
		const device = await reachIn(ids.thing(found, Machine));
		const host = await reachBox();
		assert.equal((host?.env as { box?: string } | undefined)?.box, box, "the box through the box's connector");
		assert.ok(device !== undefined && device !== host, "This device through its own connector");
		assert.equal(boxes.connects, 1, "the box's connector made only the box's connection");
	});

	it("a caller's cancel ends only its own wait: the connect goes on and is kept", async () => {
		const release = boxes.hold();
		const other = reachBox();
		await connectsReach(1);
		const { context: cancelled, cancel } = withCancel(within("the cancelled caller's refusal", context));
		const waiting = (await keep()).reach(box, TestBox.name, cancelled);
		cancel();
		await assert.rejects(waiting);
		release();
		const host = await other;
		assert.equal(boxes.connects, 1);
		assert.equal(boxes.made[0]?.closes, 0, "not closed by a caller's cancel");
		assert.equal(await reachBox(), host);
	});

	it("a cancelled caller is let go at once while the connect goes on for the others", async () => {
		const release = boxes.hold();
		const other = reachBox();
		await connectsReach(1);
		const signal = await cancelledReach();
		assert.ok(await collected([signal]), "the cancelled caller is let go before the connect ends");
		release();
		assert.notEqual(await other, undefined, "another caller gets the host");
	});

	it("a failed connect is tried again at the next reach; the status is unavailable until one succeeds", async () => {
		boxes.failing = true;
		await assert.rejects(reachBox(), /can't be reached/);
		assert.equal((await keep()).status(box), "unavailable", "after a failed connect");
		boxes.failing = false;
		assert.notEqual(await reachBox(within("the reach after a failed connect", context)), undefined);
		assert.equal(boxes.connects, 2, "the failed connect was not kept");
		assert.equal((await keep()).status(box), "ready", "after a connect succeeded");
	});

	it("a connector that throws at once fails as one that rejects: unavailable, and the next reach tries again", async () => {
		boxes.throwing = true;
		await assert.rejects(reachBox(), /not configured/);
		assert.equal((await keep()).status(box), "unavailable", "unavailable after a connector threw");
		boxes.throwing = false;
		assert.notEqual(await reachBox(), undefined, "the next reach connects");
		assert.equal((await keep()).status(box), "ready");
	});
});

describe("a dropped connection", () => {
	it("reconnectMachine closes it, and the next reach connects anew", async () => {
		const host = await reachBox();
		await asServer((ctx) => reconnectMachine(box, ctx));
		assert.equal(boxes.made[0]?.closes, 1, "closed");
		const again = await reachBox();
		assert.equal(boxes.connects, 2);
		assert.notEqual(again, host);
	});

	it("machineGone through the box's deleted, from unavailable, closes its connect and forgets its status", async () => {
		await reachBox();
		await asServer((ctx) => reconnectMachine(box, ctx));
		boxes.failing = true;
		await assert.rejects(reachBox());
		assert.equal((await keep()).status(box), "unavailable");
		boxes.failing = false;
		const release = boxes.hold();
		const waiting = reachBox(within("the refusal at the drop", context));
		await connectsReach(3);
		const store = await thingsStore(w.host, context);
		const things = await w.host.get(Things, {}, context);
		await store.remove({ workspace: await things.pi({}, context), thing: box }, context);
		// Its removal (its judgement gone) refuses the caller waiting on its connect at once.
		await assert.rejects(waiting, /is gone/);
		// The box's `deleted` (after the removal's commit) forgets its status: as before any connect.
		await eventually(
			async () => (await keep()).status(box),
			(status) => status === "ready",
		);
		release();
		await eventually(
			() => boxes.made[1]?.closes,
			(closes) => closes === 1,
		);
	});

	it("a connect in flight when the machine goes is closed when it resolves, never kept, its caller refused at once", async () => {
		const release = boxes.hold();
		const waiting = reachBox(within("the refusal at the drop", context));
		await connectsReach(1);
		await asServer((ctx) => machineGone(box, ctx));
		await assert.rejects(waiting, /closed while it was made/);
		release();
		await reachBox();
		assert.equal(boxes.connects, 2, "never kept: the next reach connects anew");
		assert.equal(boxes.made[0]?.closes, 1, "closed once when it resolved");
	});

	it("a connect in flight at a reconnect is closed when it resolves; the next reach connects anew", async () => {
		const release = boxes.hold();
		const waiting = reachBox();
		await connectsReach(1);
		await asServer((ctx) => reconnectMachine(box, ctx));
		release();
		await assert.rejects(waiting, /closed while it was made/);
		await eventually(
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
		await reachBox();
		assert.equal(boxes.connects, 2);
	});

	it("its kind's connector replaced (its plugin reloaded) closes it at once; the next reach uses the new one", async () => {
		await reachBox();
		await w.reload("test-boxes", context);
		await eventually(
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
		await reachBox();
		assert.equal(boxes.connects, 2);
	});

	it("its kind's connector replaced and put back before anyone looked still closes it", async () => {
		const host = await reachBox();
		const contributed = boxes.contributed!;
		const first = contributed.value;
		contributed.set(boxes.connector());
		contributed.set(first);
		assert.notEqual(await reachBox(), host, "a new connection after the replacement");
		assert.equal(boxes.connects, 2);
		assert.equal(boxes.made[0]?.closes, 1, "closed when its connector was replaced");
	});

	it("its kind's connector replaced by the connector's own code before its connect answers closes that connect", async () => {
		const contributed = boxes.contributed!;
		let throughB = 0;
		const b = boxes.connector();
		const replacement: MachineConnector = {
			kind: b.kind,
			connect: (machine, ctx) => {
				throughB++;
				return b.connect(machine, ctx);
			},
		};
		boxes.atConnect = () => contributed.set(replacement);
		await assert.rejects(reachBox(), /closed while it was made/, "the first reach is refused");
		const host = await reachBox();
		assert.equal(throughB, 1, "the next reach goes through the replacement");
		assert.equal(host, boxes.made[1]?.host);
		assert.equal(boxes.made[0]?.closes, 1, "the replaced connector's connection closed once");
	});

	it("another kind's connector changing keeps it", async () => {
		const host = await reachBox();
		await w.reload(OTHER_HOSTS.name, context);
		assert.equal(await reachBox(), host);
		assert.equal(boxes.connects, 1);
		assert.equal(boxes.made[0]?.closes, 0);
	});

	it("its kind uninstalled closes it, and a reach of that kind is none", async () => {
		await reachBox();
		await w.reload(
			"test-boxes",
			context,
			defineFacet(() => {}),
		);
		await eventually(
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
		assert.equal(await (await keep()).reach(box, TestBox.name, context), undefined);
	});

	it("the keeper's end (the plugin reloaded) closes every connection; the first reach after it connects anew", async () => {
		await reachBox();
		await w.reload(ENVIRONMENTS.name, context);
		await eventually(
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
		await eventually(
			() => reachBox(),
			(host) => host !== undefined,
		);
		assert.equal(boxes.connects, 2);
	});

	it("the server's close closes every connection once", async () => {
		const second = await makeBox("Test box");
		await reachBox();
		await reachIn(second);
		open = undefined;
		await w.close(context);
		assert.deepEqual(
			boxes.made.map(({ closes }) => closes),
			[1, 1],
			"each closed once at the server's close",
		);
	});

	it("machineGone and reconnectMachine of a machine with no connection do nothing", async () => {
		await asServer((ctx) => machineGone(box, ctx));
		await asServer((ctx) => reconnectMachine(box, ctx));
		assert.equal(boxes.connects, 0);
		assert.equal((await keep()).status(box), "ready");
	});

	// Hot swap: the keeper kept the connectors it read at its open (its observation's value), so a reloaded plugin's
	// connector, and with it that plugin's old code, stayed for the keeper's life.
	it("lets go of a replaced connector while the keeper lives", async () => {
		// The keeper opened anew with the box's connector there (at the world's start it opens before the boxes load).
		await w.reload(ENVIRONMENTS.name, context);
		await eventually(
			() => reachBox(),
			(host) => host !== undefined,
		);
		const replaced = new WeakRef(boxes.contributed!.value);
		boxes.contributed!.set(boxes.connector());
		assert.notEqual(await reachBox(), undefined, "the keeper lives, through the new connector");
		assert.ok(await collected([replaced]), "the replaced connector collected");
	});

	it("is let go once dropped", async () => {
		const ref = new WeakRef((await reachBox())!);
		await asServer((ctx) => machineGone(box, ctx));
		boxes.made.length = 0;
		assert.ok(await collected([ref]), "the dropped host is collected");
	});
});

describe("a machine device policy holds back (its judgement, ThingBlocks)", () => {
	/** A box in an area of Pi, and the area's archive or restore (an archived thing is gone to server code). */
	async function boxInArea(): Promise<{ machine: MachineId; archived: (on: boolean) => Promise<unknown> }> {
		const store = await thingsStore(w.host, context);
		const things = await w.host.get(Things, {}, context);
		const pi = await things.pi({}, context);
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Area", input: {}, by: BY },
			context,
		);
		const made = await makeThing(things, TestBox, { workspace: area, name: "Area box", input: {}, by: BY }, context);
		const archived = (on: boolean) => store.setArchived({ parent: pi, workspace: area, archived: on }, context);
		return { machine: ids.thing(made.thing, Machine), archived };
	}

	/** A reach of `machine` as the keeper takes it, with no lookup of its own. */
	const reachKept = async (machine: MachineId, ctx = context) => (await keep()).reach(machine, TestBox.name, ctx);

	/** How many holds of a machine's judgement the host has now. */
	const judgementHolds = () => w.host.references(ThingBlocks).value.length;

	/** Waits until `probe` passes `done`; a case that times out prints `what` with its last value. */
	const seen = <T>(what: string, probe: () => T, done: (value: T) => boolean) =>
		eventually(() => {
			const value = probe();
			if (!done(value)) throw new Error(`${what}: ${String(value)}`);
			return value;
		});

	it("is never reached: its connection closes, a reach is refused, and it connects again once let in", async () => {
		const { machine, archived } = await boxInArea();
		const host = await reachKept(machine);
		await archived(true);
		await seen(
			"the connection closed while held back",
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
		await assert.rejects(reachKept(machine), /is gone/, "refused while held back");
		assert.equal(boxes.connects, 1, "no connect while held back");
		await archived(false);
		const again = await reachKept(machine);
		assert.equal(boxes.connects, 2, "connected again once let in");
		assert.notEqual(again, host);
	});

	it("abandons a connect under way: its caller is refused at once, the connection closed when it resolves", async () => {
		const { machine, archived } = await boxInArea();
		const release = boxes.hold();
		const waiting = reachKept(machine, within("the refusal at the block", context));
		await connectsReach(1);
		await archived(true);
		await assert.rejects(waiting, /is gone/);
		release();
		await eventually(
			() => boxes.made[0]?.closes,
			(closes) => closes === 1,
		);
	});

	it("lets go of its judgement when its connection is dropped, its connect fails, or the keeper ends", async () => {
		const before = judgementHolds();
		const holds = (what: string, count: number) => seen(what, judgementHolds, (now) => now === count);
		await reachBox();
		await holds("held while connected", before + 1);
		await asServer((ctx) => reconnectMachine(box, ctx));
		await holds("let go at the drop", before);
		boxes.failing = true;
		await assert.rejects(reachBox());
		await holds("let go at a failed connect", before);
		boxes.failing = false;
		await reachBox();
		await holds("held while connected again", before + 1);
		await w.reload(ENVIRONMENTS.name, context);
		await holds("let go at the keeper's end", before);
	});
});

describe("a machine device policy restricts", () => {
	let admin: string;
	let reader: PolicedConfig | undefined;

	/** Writes device policy's pi.json with `kinds`. */
	const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

	beforeEach(async () => {
		// This describe's own world, its runtime reading a device policy folder of the test's own.
		await w.close(context);
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-keeper-admin-")));
		reader = await policedConfig(dir, admin, context);
		w = await world(context, [deviceRuntime(dir, () => w.host, reader), ENVIRONMENTS, connectedBoxes(boxes)]);
		open = w;
		box = await makeBox("Build box");
	});

	afterEach(async () => {
		await open?.close(context);
		open = undefined;
		reader?.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("is never reached while the machines' interface may not be made, and connects again once relaxed", async () => {
		const host = await reachBox();
		const blocks = await w.host.get(ThingBlocks, { thing: box, kind: TestBox.name }, context);
		await policy({ [Machine.name]: { make: "none" } });
		await until(
			blocks.judged,
			({ block }) => block?.reason === "noMake",
			within("held back by device policy", context),
		);
		await eventually(() => {
			if (boxes.made[0]?.closes !== 1) throw new Error("the connection closed under the policy");
		});
		assert.equal(await reachBox(), undefined, "no machine to the server while restricted");
		await assert.rejects(
			(await keep()).reach(box, TestBox.name, context),
			(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
				error.details?.message?.key === "policyNoMake",
			"the keeper's reach refused with the policy's reason",
		);
		assert.equal(boxes.connects, 1, "no connect while restricted");
		await policy({});
		await until(blocks.judged, ({ block }) => block === null, within("let in again", context));
		assert.notEqual(await reachBox(), host, "connected anew once relaxed");
		blocks.release();
	});
});

describe("a reach waiting for the machine's judgement", () => {
	it("is refused when the connection it joined is dropped meanwhile, starting nothing", async () => {
		const keeper = await keep();
		await keeper.reach(box, TestBox.name, context);
		const pending = keeper.reach(box, TestBox.name, context);
		boxes.contributed!.set(boxes.connector());
		await assert.rejects(pending, /closed while it was made/, "refused as the connection's waiters are");
		assert.equal(boxes.connects, 1, "no connect through the replaced connector");
		assert.deepEqual(
			boxes.made.map(({ closes }) => closes),
			[1],
			"the dropped connection closed",
		);
	});

	it("connects through the connector of now, one replaced while the first judgement came never started", async () => {
		const keeper = await keep();
		const first = keeper.reach(box, TestBox.name, context);
		const replacement = new BoxConnects();
		boxes.contributed!.set(replacement.connector());
		await first;
		await keeper.reach(box, TestBox.name, context);
		assert.deepEqual([boxes.connects, replacement.connects], [0, 1], "only the replacement connects, once");
	});

	it("finding its connector withdrawn once judged, answers none and lets go of the judgement", async () => {
		const keeper = await keep();
		const before = w.host.references(ThingBlocks).value.length;
		const first = keeper.reach(box, TestBox.name, context);
		// The box kind's connector withdrawn (contributed for another kind) while the first judgement comes.
		boxes.contributed!.set({ ...boxes.connector(), kind: ids.kind("test.other") });
		assert.equal(await first, undefined, "nothing to reach");
		boxes.contributed!.set(boxes.connector());
		await keeper.reach(await makeBox("Other"), TestBox.name, context);
		await eventually(() => {
			const holds = w.host.references(ThingBlocks).value.length - before;
			if (holds !== 1) throw new Error(`the withdrawn reach's hold let go: ${holds} holds, not 1`);
		});
		assert.equal(boxes.connects, 1, "only the other machine connected");
	});

	it("finding its connector withdrawn with another reach, both answer none and the judgement goes", async () => {
		const keeper = await keep();
		const before = w.host.references(ThingBlocks).value.length;
		const both = Promise.allSettled([
			keeper.reach(box, TestBox.name, context),
			keeper.reach(box, TestBox.name, context),
		]);
		boxes.contributed!.set({ ...boxes.connector(), kind: ids.kind("test.other") });
		assert.deepEqual(
			await both,
			[
				{ status: "fulfilled", value: undefined },
				{ status: "fulfilled", value: undefined },
			],
			"both reaches find no connector",
		);
		boxes.contributed!.set(boxes.connector());
		await keeper.reach(await makeBox("Other"), TestBox.name, context);
		await eventually(() => {
			const holds = w.host.references(ThingBlocks).value.length - before;
			if (holds !== 1) throw new Error(`the withdrawn reaches' hold let go: ${holds} holds, not 1`);
		});
		assert.equal(boxes.connects, 1, "only the other machine connected");
	});

	it("cancelled as the only one, lets go of the judgement nobody else holds", async () => {
		const before = w.host.references(ThingBlocks).value.length;
		await cancelledReach();
		const second = await makeBox("Other");
		await (await keep()).reach(second, TestBox.name, context);
		await eventually(() => {
			const holds = w.host.references(ThingBlocks).value.length;
			if (holds !== before + 1)
				throw new Error(`the cancelled reach's hold let go: ${holds} holds, not ${before + 1}`);
		});
		assert.equal(boxes.connects, 1, "the other machine's one connect");
	});
});

/** What 1.12.0's `machineHome` does. */
const homeOf = async (workspace: WorkspaceId, machine: MachineId, ctx: Ctx<PiRoamPrincipal>) =>
	(await ctx.get(MachineKeeper, {})).home({ workspace, machine }, ctx);

describe("a machine's home (the keeper's `home`, which plugins built on 1.12.0 ask)", () => {
	it("is its host's, through the kept connection; none for a thing that is no machine; a failed connect rejects", async () => {
		await asServer(async (ctx) => {
			const pi = await (await ctx.get(Things, {})).pi({}, ctx);
			assert.equal(await homeOf(pi, box, ctx), BOX_HOME, "the box's home");
			assert.equal(await homeOf(pi, ids.thing("no-such-thing", Machine), ctx), null);
		});
		assert.equal(boxes.connects, 1, "one connect: the keeper's, kept");
		await asServer((ctx) => reconnectMachine(box, ctx));
		boxes.failing = true;
		await assert.rejects(
			asServer(async (ctx) => void (await homeOf(await (await ctx.get(Things, {})).pi({}, ctx), box, ctx))),
			/the box can't be reached/,
		);
	});
});

describe("MachineConnections", () => {
	it("reports a second contribution and keeps the environments plugin's keeper", async () => {
		const second = {
			name: "test-second-keeper",
			facet: defineFacet((host) =>
				contribute(host, plugin("test.keeper").id("keep"), (self) =>
					self.contribute(MachineConnections, {
						reach: () => Promise.reject(new Error("not the keeper")),
						status: () => "unavailable" as const,
					}),
				),
			),
		};
		await w.close(context);
		w = await world(context, [ENVIRONMENTS, connectedBoxes(boxes), second]);
		open = w;
		box = await makeBox("Build box");
		assert.notEqual(await reachBox(), undefined, "the keeper's reach");
		assert.ok(
			w.errors.some((error) => JSON.stringify(error).includes("only the environments plugin's keeper")),
			"the second contribution reported",
		);
	});
});
