// The ports plugin on the server (`ports-kind.ts`, `forwards-on.ts`, `machine-carrier.ts`, `owner.ts`) on a test
// server with the test carrier (`test/plugins/ports-carrier`: a box machine it carries, a bare one none carries): the one
// port forward tools in Pi; an owner opens, makes public and closes a machine's forward, recorded as theirs, also where a
// place disables the tools or makes its own; an Admin who is no owner is refused; a machine's forwards show live to
// whoever sees the machine, whatever their role on the tools, and stop once their role on the machine goes; no agent
// reads them; a machine whose kind carries no forwards shows none and refuses an open, saying so;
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
	type Reference,
	sessionOf,
	type ThingId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	owner,
	Place,
	person,
	TEST_PLACES,
	type TestServer,
	type TestThings,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Bare, Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { type Forward, ForwardsOn, type MachineForwards, type PortsId, PortsKind } from "../contract.ts";
import { ForwardsOnV1 } from "../own.ts";

const TEST_CARRIER = fileURLToPath(new URL("../../../test/plugins/ports-carrier", import.meta.url));

let t: TestServer;
let things: TestThings;
let ports: PortsId;
let box: MachineId;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_CARRIER, TEST_PLACES] }, context);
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

/** Runs `fn` with `machine`'s forwards in Pi held as `as`. */
function holding<T>(
	as: PiRoamPrincipal,
	machine: MachineId,
	fn: (held: Reference<typeof ForwardsOn>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return t.host.root(async (ctx) => fn(await ctx.get(ForwardsOn, { workspace: things.pi, machine }), ctx), context, {
		principal: as,
	});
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
			const ref = await ctx.get(ForwardsOn, { workspace, machine });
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
		const opened = await holding(me, box, (held, ctx) => held.open({ port: 5173, name: "web" }, ctx));
		assert.deepEqual(opened.opened, { kind: "person", person: me.person });
		const shown = await forwardsUntil(me, box, (now) => now.forwards.length === 1);
		assert.deepEqual(shown, { status: { kind: "ready" }, forwards: [opened] });
		await holding(me, box, (held, ctx) => held.setPublic({ forward: opened.forward, public: true }, ctx));
		await forwardsUntil(me, box, (now) => now.forwards[0]?.public === true);
		await holding(me, box, (held, ctx) => held.close({ forward: opened.forward }, ctx));
		await forwardsUntil(me, box, (now) => now.forwards.length === 0);
	});

	it("refuses an Admin who is no owner, on each of the three", async () => {
		const admin = await person(t, { name: "Ada", in: [things.pi], role: "admin" }, context);
		const { forward } = await holding(await owner(t, context), box, (held, ctx) => held.open({ port: 5173 }, ctx));
		await holding(admin, box, async (held, ctx) => {
			await refusedAs(held.open({ port: 8080 }, ctx), "ownerOnly", "only an owner opens");
			await refusedAs(held.setPublic({ forward, public: true }, ctx), "ownerOnly", "only an owner makes public");
			await refusedAs(held.close({ forward }, ctx), "ownerOnly", "only an owner closes");
		});
	});

	it("stay the owner's to see and close where a place disables the port forward tools or makes its own", async () => {
		const me = await owner(t, context);
		const { forward } = await holding(me, box, (held, ctx) => held.open({ port: 5173 }, ctx));
		const team = await things.makeWorkspace(
			{ kind: Place.name, workspace: things.pi, name: "Team", input: {}, by: BY },
			context,
		);
		const disabled = { workspace: team, item: { kind: "thing", thing: ports }, shown: false } as const;
		await things.setSwitch(disabled, context);
		const shown = await forwardsUntil(me, box, (now) => now.forwards.length === 1, team);
		assert.deepEqual(
			shown.forwards.map(({ forward }) => forward),
			[forward],
		);
		await things.setSwitch({ ...disabled, shown: true }, context);
		const input = { disabled: ["list", "open", "close"] };
		await things.make({ kind: PortsKind.name, workspace: team, name: "None", input, by: BY }, context);
		await t.host.root(
			async (ctx) => (await ctx.get(ForwardsOn, { workspace: team, machine: box })).close({ forward }, ctx),
			context,
			{ principal: me },
		);
		await forwardsUntil(me, box, (now) => now.forwards.length === 0, team);
	});
});

describe("a machine's forwards", () => {
	it("show to a Viewer who sees the machine, and stop once their role on the machine goes", async () => {
		const viewer = await person(t, { name: "Vic", in: [things.pi], role: "viewer" }, context);
		await holding(await owner(t, context), box, (held, ctx) => held.open({ port: 8080 }, ctx));
		const party = { kind: "person", person: viewer.person } as const;
		const shutOut = (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) =>
			things.setRole({ workspace: things.pi, thing, party, role: "none", source: BY, by: BY }, ctx);
		// None on the port forward tools: those are the agents'.
		await shutOut(ports, context as Ctx<PiRoamPrincipal>);
		await holding(viewer, box, async (held, ctx) => {
			await until(held.forwards, (now) => now.rows.length === 1, within("the viewer's forwards", ctx));
			await shutOut(box, ctx);
			await until(
				held.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("the viewer denied", ctx),
			);
		});
	});

	it("are for people: a session's agents have their tools instead", async () => {
		const session = await things.makeWorkspace(
			{ kind: SessionWorkspace.name, workspace: things.pi, name: "Deploy", input: {}, by: BY },
			context,
		);
		const agents = { kind: "worker", session: sessionOf(session) } as const;
		await assert.rejects(
			t.host.root((ctx) => ctx.get(ForwardsOn, { workspace: session, machine: box }), context, {
				principal: agents,
			}),
			(error) => isChordError(error, "forbidden"),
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
		await holding(me, bare, (held, ctx) =>
			refusedAs(held.open({ port: 5173 }, ctx), "noCarrier", "no carrier, no open"),
		);
	});
});

describe("released port forwards", () => {
	it("keeps the owner's Manage methods and old list live alongside the machine's list", async () => {
		const principal = await owner(t, context);
		assert.equal(PortsKind.contract.fingerprint, "5ddb5c34b30220cb");
		assert.equal(ForwardsOnV1.fingerprint, "73a3b67f21d3558c");
		await t.host.root(
			async (ctx) => {
				const workspace = things.pi;
				const old = await ctx.get(PortsKind.contract, { workspace, thing: ports }, { readyTimeout: 1000 });
				const manage = withTicks(old, "manage");
				assert.ok(manage);
				const legacy = await ctx.get(
					ForwardsOnV1,
					{ workspace, machine: box, forwards: ports },
					{ readyTimeout: 1000 },
				);
				const current = await ctx.get(ForwardsOn, { workspace, machine: box });
				const opened = await manage.open({ machine: box, port: 5173 }, ctx);
				assert.deepEqual(opened.opened, { kind: "person", person: principal.person });
				const changed = await manage.setPublic({ machine: box, forward: opened.forward, public: true }, ctx);
				for (const held of [legacy, current]) {
					const now = await until(held.forwards, ({ rows }) => rows[0]?.public === true, within("public", ctx));
					assert.deepEqual(now.rows, [changed]);
				}
				await manage.close({ machine: box, forward: opened.forward }, ctx);
				await until(legacy.forwards, ({ rows }) => rows.length === 0, within("closed", ctx));
			},
			context,
			{ principal },
		);
	});

	it("requires the actual port tools' Read tick and machine access for the old list", async () => {
		const principal = await owner(t, context);
		await t.host.root(
			async (ctx) => {
				const workspace = things.pi;
				const old = await ctx.get(
					ForwardsOnV1,
					{ workspace, machine: box, forwards: ports },
					{ readyTimeout: 1000 },
				);
				assert.deepEqual(old.status.value, { kind: "ready" });
				await assert.rejects(
					ctx.get(ForwardsOnV1, { workspace, machine: box, forwards: box as ThingId as PortsId }),
					(error) => isChordError(error, "forbidden"),
				);
			},
			context,
			{ principal },
		);
	});
});
