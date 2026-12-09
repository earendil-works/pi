// The Radius machine kind on the server, beside the things and environments plugins, against a stand-in Radius (no
// pi-env daemon needed): only an owner makes a Radius machine, and only of one of their machines Radius lists now,
// whose name it keeps; Edit gives the machine and its last connection problem (a person with Use only gets none of
// it); deleting it forgets its data and leaves it enrolled at Radius. `RadiusMachines` is the owner's: it lists their
// machines, enrolls one (a code with the install commands) and removes one. Radius's answers are wire input; without
// Radius access, or with a sign-in Radius refuses, a request says so in plain words. `RadiusTargets` admits only a
// session's agent with Work there.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type P4Principal,
	PluginError,
	type PluginFacet,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import {
	Connection,
	MachineConnections,
	RadiusAccess,
	type RadiusAccessValue,
	reachMachine,
	ServerRuntime,
	Things,
} from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import { type KindServer, kindServer } from "../../things/test/kind-server.ts";
import { RadiusMachine, type RadiusMachineId, RadiusMachines, type RadiusTarget, RadiusTargets } from "../contract.ts";
import { RadiusChannels } from "../machine-channels.ts";
import { radiusMachinesPlugin } from "../plugin.ts";
import { relayed } from "../relayed.ts";
import radiusServer from "../server.ts";
import { RadiusStore } from "../store.ts";
import { BEARER, DAEMON_SKIP, ORGANIZATION, type StandInRadius, startRadius } from "./radius.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let radius: StandInRadius;
let k: KindServer<typeof RadiusMachine>;
let dir: string;

/** Where a server's Radius access is set: the contributor's writable, once it is live. */
type Signing = { access?: Writable<RadiusAccessValue | undefined> };

/** The access `k` was started with, settable (a sign-out, a sign-in) while it runs. */
let signing: Signing;

/** Starts the kind's server signed in with `access` (`undefined`: signed out), settable through `into`. */
async function start(
	access: RadiusAccessValue | undefined,
	into: Signing = {},
): Promise<KindServer<typeof RadiusMachine>> {
	const dataDir = join(dir, `data-${Math.random().toString(16).slice(2)}`);
	await mkdir(dataDir, { mode: 0o700 });
	const base: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((host) => {
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, the relay the data directory.
				compose: () => ({ machine: { user: "ann", hostname: "test" }, dataDir }) as unknown as ServerRuntime,
			});
			// As the base composes it: the first contribution's.
			host.serve(RadiusAccess, { compose: (table) => table[0]?.value });
		}),
	};
	const provider: PluginFacet<P4Principal> = {
		name: "test.radius",
		facet: defineFacet((host) => {
			contribute(host, "test.radius.access", (self) => {
				into.access = self.writable(access);
				self.contribute(RadiusAccess, into.access);
			});
		}),
	};
	return kindServer({ name: radiusMachinesPlugin.name, root: ROOT, server: radiusServer }, RadiusMachine, context, [
		base,
		provider,
		{ name: "pi.environments", facet: environmentsServer },
	]);
}

/** The stand-in's access with `bearer`. */
function accessWith(bearer: string): RadiusAccessValue {
	return { gateway: radius.gateway, organization: ORGANIZATION, token: async () => bearer };
}

beforeEach(async () => {
	radius = await startRadius();
	dir = await mkdtemp(join(tmpdir(), "p4-radius-"));
	signing = {};
	k = await start(accessWith(BEARER), signing);
});

afterEach(async () => {
	try {
		await k.close();
	} finally {
		await radius.close();
		await rm(dir, { recursive: true, force: true });
	}
});

/** The machine's owner, as a principal. */
async function owner(): Promise<Extract<P4Principal, { kind: "person" }>> {
	const { person, name } = await k.things.machineOwner({}, context);
	return { kind: "person", person, name };
}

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

/** Makes a Radius machine of `server` in `where` (Pi by default) as `person`. */
function makeAs(
	person: Extract<P4Principal, { kind: "person" }>,
	server: string,
	where: WorkspaceId = k.pi,
): Promise<RadiusMachineId> {
	// The make made a thing of the Radius machine kind.
	return k.things.make(
		{
			kind: RadiusMachine.name,
			name: "Laptop",
			workspace: where,
			input: { server },
			by: { kind: "person", person: person.person },
		},
		context,
	) as Promise<RadiusMachineId>;
}

/** Runs `fn` with `person`'s `RadiusMachines`. */
function radiusAs<T>(
	person: P4Principal,
	fn: (machines: Reference<typeof RadiusMachines>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return k.host.root(async (ctx) => fn(await ctx.get(RadiusMachines, {}), ctx), context, { principal: person });
}

describe("making a Radius machine", () => {
	it("is an owner's, of one of their machines Radius lists now, whose name it keeps", async () => {
		const server = radius.add("Anna's laptop");
		const ann = await k.person("Ann");
		assert.equal(await refusal(makeAs(ann, server)), "ownerOnly", "an Editor who is no owner");
		const me = await owner();
		assert.equal(await refusal(makeAs(me, "00000000-0000-4000-8000-000000000000")), "notListed");
		const box = await makeAs(me, server);
		const store = await k.host.get(RadiusStore, {}, context);
		assert.deepEqual(await store.machines.get(box, context), { server, name: "Anna's laptop" });
	});

	it("gives Edit the machine and its last problem, Use nothing of it", async () => {
		const server = radius.add("Asleep", "offline");
		const box = await makeAs(await owner(), server);
		// Reached as Files reaches it: the machine is offline, so the connect fails and the problem says why.
		const keep = (await k.host.registry(MachineConnections, context)).value;
		await assert.rejects(
			k.host.root(async (root) => reachMachine(await root.get(Things, {}), keep, k.pi, box, root), context),
		);
		await k.holding(await owner(), k.pi, box, async (ref, ctx) => {
			assert.deepEqual(ref.machine!.value, { server, name: "Asleep" });
			const problem = await until(ref.problem!, (now) => now !== null, within("the problem", ctx));
			assert.equal(problem!.message.key, "machineOffline");
			assert.equal(problem!.details, "Radius answered 503", "the status alone");
		});
		const user = await k.person("Uma");
		await k.role(k.pi, k.pi, { kind: "person", person: user.person }, "participant");
		assert.deepEqual(
			(await k.granted(user, k.pi, box)).filter((name) => name === "machine" || name === "problem"),
			[],
		);
	});

	it("is forgotten when deleted, and stays enrolled at Radius", async () => {
		const server = radius.add("Laptop");
		const box = await makeAs(await owner(), server);
		await k.things.remove({ workspace: k.pi, thing: box }, context);
		const store = await k.host.get(RadiusStore, {}, context);
		// The delete hook runs after the delete commits.
		await eventually(
			() => store.machines.get(box, context),
			(row) => row === undefined,
		);
		assert.deepEqual(
			radius.machines.map((machine) => machine.serverId),
			[server],
		);
	});
});

describe("the owner's machines at Radius", () => {
	it("are listed, enrolled and removed by an owner only", async () => {
		const server = radius.add("Laptop");
		const ann = await k.person("Ann");
		assert.notEqual(await refusal(radiusAs(ann, (machines, ctx) => machines.list(ctx))), "admitted");
		const me = await owner();
		const listed = await radiusAs(me, (machines, ctx) => machines.list(ctx));
		assert.deepEqual(listed, [{ server, name: "Laptop", status: "online", lastSeenAt: "2026-12-01T10:00:00Z" }]);
		const enrollment = await radiusAs(me, (machines, ctx) => machines.enroll({ name: "Build box" }, ctx));
		assert.equal(enrollment.code, "code-1");
		assert.match(enrollment.install.sh, /curl .* \| sh/);
		assert.match(enrollment.install.ps1, /iex/);
		assert.deepEqual(radius.enrollments, [{ name: "Build box" }]);
		await radiusAs(me, (machines, ctx) => machines.remove({ server }, ctx));
		assert.deepEqual(radius.machines, [], "Radius forgot it");
		await radiusAs(me, (machines, ctx) => machines.remove({ server }, ctx));
	});

	it("are read as wire input: an answer of another shape is a problem", async () => {
		radius.breakListing({ servers: [{ serverId: 7 }] });
		const me = await owner();
		assert.equal(await refusal(radiusAs(me, (machines, ctx) => machines.list(ctx))), "radiusFailed");
	});

	it("say when this Pi isn't signed in to Radius, or Radius refuses its sign-in", async () => {
		const stale = await start(accessWith("stale"));
		const signedOut = await start(undefined);
		try {
			for (const [server, key] of [
				[stale, "radiusRefusedSignIn"],
				[signedOut, "signedOut"],
			] as const) {
				const { person, name } = await server.things.machineOwner({}, context);
				const listing = server.host.root(async (ctx) => (await ctx.get(RadiusMachines, {})).list(ctx), context, {
					principal: { kind: "person", person, name },
				});
				assert.equal(await refusal(listing), key);
			}
		} finally {
			await stale.close();
			await signedOut.close();
		}
	});
});

describe("a worker's way to a Radius machine", () => {
	it("is refused to all but a session's agent working there", async () => {
		const box = await makeAs(await owner(), radius.add("Laptop"));
		const target = (principal: P4Principal) =>
			k.host.root(
				async (ctx) => (await ctx.get(RadiusTargets, { workspace: k.pi, machine: box })).target(ctx),
				context,
				{ principal },
			);
		assert.equal(await refusal(target(await owner())), "notAgent");
		assert.equal(await refusal(target({ kind: "worker", session: ids.session("s1") })), "notAgent");
	});
});

/** Machine `box`'s target as session `session`'s agent gets it in `workspace`. */
function targetOf(session: SessionId, workspace: WorkspaceId, box: RadiusMachineId): Promise<RadiusTarget> {
	return k.host.root(async (ctx) => (await ctx.get(RadiusTargets, { workspace, machine: box })).target(ctx), context, {
		principal: { kind: "worker", session },
	});
}

/** The pi-env connections a case opened through the relay, closed after it. */
const opened: Connection[] = [];

afterEach(() => {
	for (const connection of opened.splice(0)) connection.close();
});

/** A new pi-env connection through the relay at `target`. */
function through(target: RadiusTarget): Connection {
	const connection = new Connection({ transport: (token, events) => relayed(target, token, events) });
	opened.push(connection);
	return connection;
}

describe("revocation ends access", { skip: DAEMON_SKIP }, () => {
	it("closes the channels of a worker holding its target once its Work is withdrawn, and refuses its next", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await makeAs(await owner(), radius.add("Laptop"), workspace);
		const target = await targetOf(session, workspace, box);
		await through(target).info();
		assert.equal(radius.open(), 1);
		await k.role(workspace, box, { kind: "agent", session }, "none");
		await eventually(() => assert.equal(radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /notAgent/, "the held target is refused");
	});

	it("closes a deleted machine's channels and refuses its targets", async () => {
		const session = ids.session("s2");
		const workspace = await k.workspace(session);
		const box = await makeAs(await owner(), radius.add("Laptop"), workspace);
		const target = await targetOf(session, workspace, box);
		await through(target).info();
		await k.things.remove({ workspace, thing: box }, context);
		await eventually(() => assert.equal(radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /staleTarget/, "the held target is refused");
	});
});

describe("signing out of Radius on a running server", { skip: DAEMON_SKIP }, () => {
	it("closes the open channels and refuses new ones and every request; signing in again works", async () => {
		const me = await owner();
		const box = await makeAs(me, radius.add("Laptop"));
		const channels = await k.host.get(RadiusChannels, {}, context);
		const target = await channels.target({ machine: box, holder: { kind: "server" } }, context);
		await through(target).info();
		assert.equal(radius.open(), 1);
		signing.access!.set(undefined);
		await eventually(() => assert.equal(radius.open(), 0, "the open channel closed"));
		await assert.rejects(through(target).info(), /signedOut/, "a new channel is refused");
		assert.equal(await refusal(radiusAs(me, (machines, ctx) => machines.list(ctx))), "signedOut");
		signing.access!.set(accessWith(BEARER));
		await through(target).info();
		assert.equal(radius.open(), 1, "signed in again");
	});
});
