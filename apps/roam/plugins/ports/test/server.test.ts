// The ports plugin on the server (`ports-kind.ts`, `forwards-on.ts`, `machine-carrier.ts`, `owner.ts`) on a test
// server with the test carrier (`test/plugins/ports-carrier`: a box machine it carries, a bare one none carries): the one
// port forwards thing in Pi; an owner opens, makes public and closes a forward through it, recorded as theirs, an Admin
// who is no owner is refused; a machine's forwards show live to a reader with Read who sees the machine, and stop once
// their Read on port forwards goes; a machine whose kind carries no forwards shows none and refuses an open, saying so;
// the carrier's unavailable status is shown as it says it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import {
	owner,
	person,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Bare, Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { type Forward, ForwardsOn, type MachineForwards, type PortsId, PortsKind } from "../contract.ts";

const TEST_CARRIER = fileURLToPath(new URL("../../../test/plugins/ports-carrier", import.meta.url));

let t: TestServer;
let things: TestThings;
let ports: PortsId;
let box: MachineId;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_CARRIER] }, context);
	things = await thingsStore(t.host, context);
	ports = (await t.host.root(
		async (ctx) =>
			// The one thing of the kind, as `OneThing` names it.
			until(
				(
					await ctx.get(OneThing, { kind: PortsKind.name })
				).thing,
				(id) => id !== "",
				within("port forwards", ctx),
			),
		context,
	)) as PortsId;
	box = await machine(Box.name);
});

afterEach(async () => {
	const errors = [...(t?.errors ?? [])];
	await t?.close(context);
	assert.deepEqual(errors, []);
});

/** A machine of `kind` made in Pi. */
async function machine(kind: KindName): Promise<MachineId> {
	// The make made a machine of that kind.
	return (await things.make(
		{ kind, workspace: things.pi, name: kind, input: {}, by: BY },
		context,
	)) as ThingId as MachineId;
}

/** Asserts `promise` rejects with message key `key`, saying `what` otherwise. */
async function refusedAs(promise: Promise<unknown>, key: string, what: string): Promise<void> {
	// A refusal's details are its plugin's `{ message }`.
	const keyOf = (error: unknown) =>
		isChordError(error)
			? (error.details as { readonly message?: { readonly key?: string } })?.message?.key
			: undefined;
	await assert.rejects(promise, (error) => keyOf(error) === key, what);
}

/** Runs `fn` with port forwards held in Pi as `as`. */
function holding<T>(
	as: PiRoamPrincipal,
	fn: (held: Awaited<ReturnType<typeof hold>>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return t.host.root(async (ctx) => fn(await hold(ctx), ctx), context, { principal: as });
}

/** Port forwards in Pi, as `ctx`'s principal. */
function hold(ctx: Ctx<PiRoamPrincipal>) {
	return ctx.get(PortsKind.contract, { workspace: things.pi, thing: ports });
}

/** Machine `machine`'s forwards in `workspace` as `as`, once they pass `done`. */
function forwardsUntil(
	as: PiRoamPrincipal,
	machine: MachineId,
	done: (now: MachineForwards) => boolean,
	workspace: WorkspaceId = things.pi,
) {
	return t.host.root(
		async (ctx) => {
			const ref = await ctx.get(ForwardsOn, { workspace, forwards: ports, machine });
			const now = (rows: readonly Forward[]): MachineForwards => ({ status: ref.status.value, forwards: [...rows] });
			const listed = await until(ref.forwards, ({ rows }) => done(now(rows)), within("the machine's forwards", ctx));
			return now(listed.rows);
		},
		context,
		{ principal: as },
	);
}

describe("an owner's forwards", () => {
	it("opens, makes public and closes one, recorded as the person's", async () => {
		const me = await owner(t, context);
		const opened = await holding(me, async (held, ctx) =>
			withTicks(held, "manage")!.open({ machine: box, port: 5173, name: "web" }, ctx),
		);
		assert.deepEqual(opened.opened, { kind: "person", person: me.person });
		const shown = await forwardsUntil(me, box, (now) => now.forwards.length === 1);
		assert.deepEqual(shown, { status: { kind: "ready" }, forwards: [opened] });
		await holding(me, async (held, ctx) =>
			withTicks(held, "manage")!.setPublic({ machine: box, forward: opened.forward, public: true }, ctx),
		);
		await forwardsUntil(me, box, (now) => now.forwards[0]?.public === true);
		await holding(me, async (held, ctx) =>
			withTicks(held, "manage")!.close({ machine: box, forward: opened.forward }, ctx),
		);
		await forwardsUntil(me, box, (now) => now.forwards.length === 0);
	});

	it("refuses an Admin who is no owner", async () => {
		const admin = await person(t, { name: "Ada", in: [things.pi], role: "admin" }, context);
		await holding(admin, async (held, ctx) => {
			const manage = withTicks(held, "manage");
			assert.notEqual(manage, undefined, "an Admin has Manage");
			await refusedAs(manage!.open({ machine: box, port: 5173 }, ctx), "ownerOnly", "only an owner opens");
		});
	});
});

describe("a machine's forwards", () => {
	it("show to a Viewer who sees the machine, and stop once their Read on port forwards goes", async () => {
		const viewer = await person(t, { name: "Vic", in: [things.pi], role: "viewer" }, context);
		const me = await owner(t, context);
		await holding(me, async (held, ctx) => withTicks(held, "manage")!.open({ machine: box, port: 8080 }, ctx));
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(ForwardsOn, { workspace: things.pi, forwards: ports, machine: box });
				await until(ref.forwards, (now) => now.rows.length === 1, within("the viewer's forwards", ctx));
				// None on port forwards alone: the machine is still theirs to see.
				const party = { kind: "person", person: viewer.person } as const;
				await things.setRole({ workspace: things.pi, thing: ports, party, role: "none", source: BY, by: BY }, ctx);
				await until(
					ref.state,
					(state) => state.kind === "failed" && state.cause.kind === "denied",
					within("the viewer denied", ctx),
				);
			},
			context,
			{ principal: viewer },
		);
	});

	it("says what the carrier says while it can't forward", async () => {
		const me = await owner(t, context);
		const carrier = (await t.host.registry(ForwardCarriers, context)).value.get(Box.name)!.value as TestCarrier;
		const problem = { message: { namespace: "pi.ports", key: "noCarrier", params: [] }, details: "offline" };
		carrier.setStatus(box, { kind: "unavailable", problem });
		const shown = await forwardsUntil(me, box, (now) => now.status.kind === "unavailable");
		assert.deepEqual(shown.status, { kind: "unavailable", problem });
	});

	it("are none on a machine whose kind carries none, and an open there is refused", async () => {
		const bare = await machine(Bare.name);
		const me = await owner(t, context);
		const shown = await forwardsUntil(me, bare, () => true);
		assert.deepEqual(shown, { status: { kind: "none" }, forwards: [] }, "none on a bare machine");
		await holding(me, async (held, ctx) =>
			refusedAs(
				withTicks(held, "manage")!.open({ machine: bare, port: 5173 }, ctx),
				"noCarrier",
				"no carrier, no open",
			),
		);
	});
});
