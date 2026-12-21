// The Radius machine kind on the server (`machine.ts`, `machines.ts`, `radius-api.ts`, `targets.ts`,
// `machine-channels.ts`), on a real server against a stand-in Radius, signed in through the real plugin: Edit gives the
// machine and its last connection problem (a person with Use only gets none of it); deleting one forgets its data and
// leaves it enrolled at Radius; nobody makes one by hand. `RadiusMachines` is the owner's: it shows the sync's listing
// live as a list (an unchanged row kept, a changed one new; why the listing failed, when it did) and removes one; the
// Radius thing enrolls one for an owner (a code with the install commands). Radius's answers are wire input; signed
// out, or with a bearer Radius refuses, a request says so in plain words. `RadiusTargets` admits only a session's agent
// with Work there. With a pi-env daemon: withdrawn Work, a deleted machine and a sign-out close the open channels and
// refuse the next.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	isChordError,
	type ListOf,
	mayMake,
	type PiRoamPrincipal,
	PluginError,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Connection, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { ids, person, within } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { RadiusMachine, type RadiusMachineId, type RadiusMachineRow } from "../contract.ts";
import { RadiusChannels } from "../machine-channels.ts";
import { RadiusMachines, type RadiusTarget, RadiusTargets } from "../own.ts";
import { relayed } from "../relayed.ts";
import { RadiusStore } from "../store.ts";
import { DAEMON_SKIP } from "./radius.ts";
import { type RadiusWorld, radiusWorld } from "./radius-world.ts";

let w: RadiusWorld;

beforeEach(async () => {
	w = await radiusWorld();
});

afterEach(async () => {
	for (const connection of opened.splice(0)) connection.close();
	// The case's own: what closing the server reports is not.
	const errors = [...(w?.t.errors ?? [])];
	await w?.close();
	assert.deepEqual(errors, []);
});

/** The message key `promise` was refused with (a refusal's or a problem's), or `admitted` when it resolved. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "admitted";
	} catch (error) {
		if (!isChordError(error) && !(error instanceof PluginError)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return details?.message?.key ?? error.code;
	}
}

/** Runs `fn` with `principal`'s `RadiusMachines`. */
function radiusAs<T>(
	principal: PiRoamPrincipal,
	fn: (machines: Reference<typeof RadiusMachines>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.t.host.root(async (ctx) => fn(await ctx.get(RadiusMachines, {}), ctx), context, { principal });
}

describe("a Radius machine", () => {
	it("is made by the sync only: nobody makes one by hand", async () => {
		await w.signIn();
		const makes = await w.ownerAtPi(async (pi, ctx) => until(pi.makes!, (now) => now.length > 0, ctx));
		assert.equal(mayMake(makes, RadiusMachine), false, "the owner isn't offered a Radius machine to make");
	});

	it("gives Edit the machine and its last problem, Use nothing of it", async () => {
		const server = w.radius.add("Asleep", "offline");
		await w.signIn();
		const box = await w.machineOf(server);
		// Reached as Files reaches it: the machine is offline, so the connect fails and the problem says why.
		const keep = (await w.t.host.registry(MachineConnections, context)).value;
		await assert.rejects(
			w.t.host.root(async (root) => reachMachine(await root.get(Things, {}), keep, w.pi, box, root), context),
		);
		await w.holding(w.owner, w.pi, box, async (ref, ctx) => {
			const edit = withTicks(ref, "edit")!;
			assert.deepEqual(edit.machine.value, { server });
			const problem = await until(edit.problem, (now) => now !== null, within("the problem", ctx));
			assert.equal(problem!.message.key, "machineOffline");
			assert.equal(problem!.details, "Radius answered 503", "the status alone");
		});
		const uma = await person(w.t, { name: "Uma", in: [w.pi], role: "participant" }, context);
		const granted = await w.holding(uma, w.pi, box, async (ref) => [...ref.granted]);
		assert.deepEqual(
			granted.filter((name) => name === "machine" || name === "problem"),
			[],
		);
	});

	it("is forgotten when deleted, and stays enrolled at Radius", async () => {
		const server = w.radius.add("Laptop");
		await w.signIn();
		const box = await w.machineOf(server);
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing: box }, ctx));
		const store = await w.t.host.get(RadiusStore, {}, context);
		// The delete hook runs after the delete commits.
		await eventually(
			() => store.machines.get(box, context),
			(row) => row === undefined,
		);
		assert.deepEqual(
			w.radius.machines.map((machine) => machine.serverId),
			[server],
		);
	});
});

describe("the owner's machines at Radius", () => {
	it("are listed, enrolled and removed by an owner only; a removal takes the thing", async () => {
		const server = w.radius.add("Laptop");
		await w.signIn();
		const ann = await person(w.t, { name: "Ann", in: [w.pi] }, context);
		assert.notEqual(await refusal(radiusAs(ann, (machines, ctx) => machines.remove({ server }, ctx))), "admitted");
		const listed = await radiusAs(w.owner, async (machines, ctx) => {
			const list = await until(machines.machines, (now) => now.rows.length > 0, within("listed", ctx));
			return list.rows.map(({ server, name, status, lastSeenAt }) => ({
				server,
				name,
				status,
				lastSeenAt,
			}));
		});
		assert.deepEqual(listed, [{ server, name: "Laptop", status: "online", lastSeenAt: "2026-12-01T10:00:00Z" }]);
		const enrollment = await w.managing((account, ctx) => account.enroll({ name: "Build box" }, ctx));
		assert.equal(enrollment.code, "code-1");
		assert.match(enrollment.install.sh, /curl .* \| sh/);
		assert.match(enrollment.install.ps1, /iex/);
		assert.deepEqual(w.radius.enrollments, [{ name: "Build box" }]);
		assert.equal((await w.inPi()).length, 1);
		await radiusAs(w.owner, (machines, ctx) => machines.remove({ server }, ctx));
		assert.deepEqual(w.radius.machines, [], "Radius forgot it");
		assert.deepEqual(await w.inPi(), [], "its thing went with it");
		await radiusAs(w.owner, (machines, ctx) => machines.remove({ server }, ctx));
	});

	it("show an owner the sync's listing, live (a pass that changes nothing sends nothing), and why it failed", async () => {
		const server = w.radius.add("Laptop");
		const desk = w.radius.add("Desk");
		await w.signIn();
		await radiusAs(w.owner, async (machines, ctx) => {
			const statusOf = (list: ListOf<RadiusMachineRow>) => list.rows.find((one) => one.server === server)?.status;
			// Listed and both made in Pi by the sync: nothing left to change.
			await until(
				machines.machines,
				(now) => now.rows.length === 2 && now.rows.every((one) => one.inPi === "made"),
				within("listed and in Pi", ctx),
			);
			const watch = await machines.machines.watch(ctx);
			let frames = 0;
			watch.start(async (call) => {
				if (call.kind === "value") frames++;
			});
			await w.sync();
			assert.equal(frames, 0, "a pass that changes nothing sends nothing");
			w.radius.machines[0]!.status = "offline";
			await w.sync();
			const offline = await until(machines.machines, (now) => statusOf(now) === "offline", within("offline", ctx));
			assert.equal(frames, 1, "one change, one frame");
			assert.equal(offline.rows.find((one) => one.server === desk)?.status, "online", "the other row as it was");
			watch.stop();
			w.radius.listingDown = true;
			await w.sync();
			const failed = await until(machines.listing, (now) => now.kind === "failed", within("failed", ctx));
			assert.equal(failed.kind === "failed" ? failed.problem.message.key : undefined, "radiusFailed");
			await until(
				machines.machines,
				(now) => now.rows.length === 0,
				within("no rows while the listing failed", ctx),
			);
		});
	});

	it("are read as wire input: an answer of another shape is a problem", async () => {
		await w.signIn();
		// The connect's own pass first: the broken answer is the next listing's.
		await w.sync();
		w.radius.breakListing({ servers: [{ serverId: 7 }] });
		await w.sync();
		const listing = await radiusAs(w.owner, (machines, ctx) =>
			until(machines.listing, (now) => now.kind === "failed", within("failed", ctx)),
		);
		assert.equal(listing.kind === "failed" ? listing.problem.message.key : undefined, "radiusFailed");
	});

	it("say when this Pi isn't signed in to Radius, or Radius refuses its sign-in", async () => {
		assert.equal(await refusal(w.managing((account, ctx) => account.enroll({}, ctx))), "notSignedIn");
		await w.signIn();
		w.radius.refusing = true;
		assert.equal(await refusal(w.managing((account, ctx) => account.enroll({}, ctx))), "sessionEnded");
	});
});

describe("a worker's way to a Radius machine", () => {
	it("is refused to all but a session's agent working there", async () => {
		await w.signIn();
		const box = await w.machineOf(w.radius.add("Laptop"));
		const target = (principal: PiRoamPrincipal) =>
			w.t.host.root(
				async (ctx) => (await ctx.get(RadiusTargets, { workspace: w.pi, machine: box })).target(ctx),
				context,
				{ principal },
			);
		assert.equal(await refusal(target(w.owner)), "notAgent");
		assert.equal(await refusal(target({ kind: "worker", session: ids.session("s1") })), "notAgent");
	});
});

/** Machine `box`'s target as session `session`'s agent gets it in `workspace`. */
function targetOf(session: SessionId, workspace: WorkspaceId, box: RadiusMachineId): Promise<RadiusTarget> {
	return w.t.host.root(
		async (ctx) => (await ctx.get(RadiusTargets, { workspace, machine: box })).target(ctx),
		context,
		{ principal: { kind: "worker", session } },
	);
}

/** The pi-env connections a case opened through the relay, closed after it. */
const opened: Connection[] = [];

/** A new pi-env connection through the relay at `target`. */
function through(target: RadiusTarget): Connection {
	const connection = new Connection({ transport: (token, events) => relayed(target, token, events) });
	opened.push(connection);
	return connection;
}

describe("revocation ends access", { skip: DAEMON_SKIP }, () => {
	it("closes the channels of a worker holding its target once its Work is withdrawn, and refuses its next", async () => {
		const session = ids.session("s1");
		const workspace = await w.workspace(session);
		await w.signIn();
		const box = await w.machineOf(w.radius.add("Laptop"));
		const target = await targetOf(session, workspace, box);
		await through(target).info();
		assert.equal(w.radius.open(), 1);
		await w.role(workspace, { kind: "agent", session }, "none", box);
		await eventually(() => assert.equal(w.radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /notAgent/, "the held target is refused");
	});

	it("closes a deleted machine's channels and refuses its targets", async () => {
		const session = ids.session("s2");
		const workspace = await w.workspace(session);
		await w.signIn();
		const box = await w.machineOf(w.radius.add("Laptop"));
		const target = await targetOf(session, workspace, box);
		await through(target).info();
		await w.ownerAtPi((pi, ctx) => withTicks(pi, "move")!.removeThing({ thing: box }, ctx));
		await eventually(() => assert.equal(w.radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /staleTarget/, "the held target is refused");
	});
});

describe("signing out of Radius on a running server", { skip: DAEMON_SKIP }, () => {
	it("closes the open channels and refuses new ones and every request; signing in again works", async () => {
		await w.signIn();
		const box = await w.machineOf(w.radius.add("Laptop"));
		const channels = await w.t.host.get(RadiusChannels, {}, context);
		const target = await channels.target({ machine: box, holder: { kind: "server" } }, context);
		await through(target).info();
		assert.equal(w.radius.open(), 1);
		await w.managing((account, ctx) => account.signOut({}, ctx));
		await eventually(() => assert.equal(w.radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /notSignedIn/, "a new channel is refused");
		assert.equal(await refusal(w.managing((account, ctx) => account.enroll({}, ctx))), "notSignedIn");
		await w.signIn();
		await through(target).info();
		assert.equal(w.radius.open(), 1, "signed in again");
	});
});
