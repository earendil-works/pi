// The Radius machines' cases' server: p4's real server (`testServer`, every built-in plugin, the Radius plugin among
// them) whose Radius is the stand-in (`radius.ts`, `P4_RADIUS_GATEWAY`), connected through the real plugin; with what
// the cases do there: hold the Radius thing as someone, run a sync pass and wait for it, read the Radius machines
// living in Pi, delete or rename one by hand as the owner, give a party a role, and hold a Radius machine.

import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	idOf,
	type JsonValue,
	type KindName,
	type P4Principal,
	type Party,
	type Reference,
	type Role,
	type SessionId,
	type ThingId,
	until,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { OneThing, Things } from "@earendil-works/p4/v1/server";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import {
	owner as machineOwner,
	Place,
	TEST_PLACES,
	type TestServer,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { RadiusAccount, RadiusMachine, type RadiusMachineId } from "../contract.ts";
import { LOGIN_FLOW, RadiusLogin } from "../own.ts";
import { RadiusStore } from "../store.ts";
import { RadiusSync } from "../sync.ts";
import { type StandInRadius, startRadius } from "./radius.ts";

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** The Radius thing as a Manage holder holds it. */
export type Managed = WithTicks<typeof RadiusAccount.contract, ["manage"]>;

/** A Radius machine living in Pi: its id, its name, its Radius server id. */
export type InPi = { readonly thing: RadiusMachineId; readonly name: string; readonly server: string };

/** The server, the stand-in, and what the cases do there. */
export type RadiusWorld = {
	readonly t: TestServer;
	readonly radius: StandInRadius;
	readonly pi: WorkspaceId;
	readonly owner: Person;
	/** Connects the Pi (the owner's command, approved at once): the access then. */
	signIn(): Promise<RadiusAccessValue>;
	/** Runs `fn` with the Radius thing held as `principal` (the owner by default) with Manage. */
	managing<T>(fn: (account: Managed, ctx: Ctx<P4Principal>) => Promise<T>, principal?: P4Principal): Promise<T>;
	/** A sync pass, waited for. */
	sync(): Promise<void>;
	/** The Radius machines living in Pi, by name. */
	inPi(): Promise<readonly InPi[]>;
	/** The Radius machine of Radius server `server` living in Pi, once a sync made it. */
	machineOf(server: string): Promise<RadiusMachineId>;
	/** Runs `fn` with Pi's `Workspace` held as the owner: what their page does by hand. */
	ownerAtPi<T>(fn: (pi: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>): Promise<T>;
	/** Sets `party`'s row at `workspace`, or on `thing` there, to `role`. */
	role(workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId): Promise<void>;
	/** A workspace right below Pi where session `session`'s agents are Editors (as in a session of their own). */
	workspace(session: SessionId): Promise<WorkspaceId>;
	/** Holds Radius machine `thing` in `workspace` as `principal`. */
	holding<T>(
		principal: P4Principal,
		workspace: WorkspaceId,
		thing: RadiusMachineId,
		fn: (ref: Reference<typeof RadiusMachine.contract>, ctx: Ctx<P4Principal>) => Promise<T>,
	): Promise<T>;
	close(): Promise<void>;
};

/** Starts the stand-in and a server whose Radius it is (not connected). */
export async function radiusWorld(): Promise<RadiusWorld> {
	const radius = await startRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	const t = await testServer({ plugins: [TEST_PLACES] }, context).catch(async (error: unknown) => {
		await radius.close();
		throw error;
	});
	const owner = await machineOwner(t, context);
	const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const store = await thingsStore(t.host, context);
	const inPi = () => machinesIn(t.host, pi);
	return {
		t,
		radius,
		pi,
		owner,
		signIn: () => signInRadius(t.host, context),
		managing: (fn, principal = owner) =>
			t.host.root(
				async (ctx) => {
					const thing = await oneOf(RadiusAccount.name, ctx);
					const managed = withTicks(await ctx.get(RadiusAccount.contract, { workspace: pi, thing }), "manage");
					if (managed === undefined) throw new Error("test: no Manage on the Radius thing");
					return fn(managed, ctx);
				},
				context,
				{ principal },
			),
		sync: () => syncNow(t.host),
		inPi,
		machineOf: async (server) => {
			await syncNow(t.host);
			const found = (await inPi()).find((one) => one.server === server);
			if (found === undefined) throw new Error(`test: no Radius machine of ${server} in Pi`);
			return found.thing;
		},
		ownerAtPi: (fn) =>
			t.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace: pi }), ctx), context, {
				principal: owner,
			}),
		role: async (workspace, party, role, thing) => {
			await store.setRole(
				{ workspace, party, role, source: BY, by: BY, ...(thing === undefined ? {} : { thing }) },
				context,
			);
		},
		workspace: async (session) => {
			const made = await store.makeWorkspace(
				{ kind: Place.name, workspace: pi, name: session, input: {}, by: BY },
				context,
			);
			await store.setRole(
				{ workspace: made, party: { kind: "agent", session }, role: "editor", source: BY, by: BY },
				context,
			);
			return made;
		},
		holding: (principal, workspace, thing, fn) =>
			t.host.root(async (ctx) => fn(await ctx.get(RadiusMachine.contract, { workspace, thing }), ctx), context, {
				principal,
			}),
		close: async () => {
			try {
				await t.close(context);
			} finally {
				await radius.close();
				delete process.env.P4_RADIUS_GATEWAY;
			}
		},
	};
}

/** A sync pass on the server `host`, waited for. */
export async function syncNow(host: Host<P4Principal>): Promise<void> {
	await (await host.get(RadiusSync, {}, context)).wake({}, context);
}

/** The Radius machines living in workspace `pi` of the server `host`, by name. */
export async function machinesIn(host: Host<P4Principal>, pi: WorkspaceId): Promise<readonly InPi[]> {
	const store = await thingsStore(host, context);
	const machines = await host.get(RadiusStore, {}, context);
	const here = await store.placesIn(pi, context);
	const found: InPi[] = [];
	for (const place of here) {
		if (place.kind !== RadiusMachine.name) continue;
		// A place of the Radius machine kind: a Radius machine.
		const thing = place.thing as RadiusMachineId;
		const facts = await machines.machines.get(thing, context);
		found.push({ thing, name: place.name, server: facts?.server ?? "" });
	}
	return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** The one thing of `kind` in Pi, once made. */
async function oneOf(kind: KindName, ctx: Ctx<P4Principal>): Promise<ThingId> {
	return until((await ctx.get(OneThing, { kind })).thing, (thing) => thing !== "", within(`the one ${kind}`, ctx));
}

/** The base's Radius access now, once it passes `done`. */
export async function accessUntil(
	t: TestServer,
	done: (access: RadiusAccessValue | undefined) => boolean,
	what: string,
): Promise<RadiusAccessValue | undefined> {
	return until(await t.host.registry(RadiusAccess, context), done, within(what, context));
}

/**
 * Signs the one Radius account in workspace `pi` of the server `host` in again as `who`, with `credential` (pi-ai's
 * OAuth credential of the Radius provider, a stand-in's `credential()`).
 */
export async function signInAgainAs(
	host: Host<P4Principal>,
	pi: WorkspaceId,
	who: Person,
	credential: JsonValue,
): Promise<void> {
	const [account] = (await (await thingsStore(host, context)).placesIn(pi, context)).filter(
		(place) => place.kind === RadiusLogin.name,
	);
	await host.root(
		async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: who.person });
			const attempt = await signIns.hold({ flow: LOGIN_FLOW, credential }, ctx);
			const thing = idOf(RadiusLogin, account!);
			const ref = await ctx.get(RadiusLogin.contract, { workspace: pi, thing: thing! });
			await withTicks(ref, "manage")!.signInAgain({ attempt }, ctx);
		},
		context,
		{ principal: who },
	);
}
