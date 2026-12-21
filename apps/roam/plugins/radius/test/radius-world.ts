// Pi Roam's real server (`testServer`, all built-ins unless given `leaveOut`) connected through the Radius plugin to
// the stand-in (`radius.ts`, `PI_ROAM_RADIUS_GATEWAY`), and what the cases do there: hold the Radius thing as someone,
// run a sync pass and wait for it, read the Radius machines living in Pi, delete or rename one by hand as the owner,
// give a party a role, hold a Radius machine, and hold Radius's models in Pi; read the MCP servers living in Pi, and
// read or leave (in a stopped store, as a stop between two writes would) the plugin's MCP server document.

import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type Host,
	type KindName,
	type Party,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	type ThingId,
	until,
	type WithTicks,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { OneThing, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	TEST_PLACES,
	type TestServer,
	type TestServerOptions,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusAccess, type RadiusAccessValue } from "../contract.server.ts";
import { RadiusAccount, RadiusMachine, type RadiusMachineId, RadiusModels } from "../contract.ts";
import type { Kept } from "../kept-thing.ts";
import { MODELS_KEY } from "../provider-sync.ts";
import { RadiusStore } from "../store.ts";
import { RadiusSync } from "../sync.ts";
import { type StandInRadius, startRadius } from "./radius.ts";

/** Radius's sign-in, machines, models and MCP server, plus the registries they contribute to. */
export const RADIUS_BUILT_INS = [
	"radius",
	"auth",
	"secrets",
	"sign-in",
	"environments",
	"providers",
	"mcp",
	"backup",
	"ports",
	"shell-env",
];

/** A person's principal. */
export type Person = Extract<PiRoamPrincipal, { kind: "person" }>;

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
	managing<T>(
		fn: (account: Managed, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		principal?: PiRoamPrincipal,
	): Promise<T>;
	/** A sync pass, waited for. */
	sync(): Promise<void>;
	/** The Radius machines living in Pi, by name. */
	inPi(): Promise<readonly InPi[]>;
	/** The Radius machine of Radius server `server` living in Pi, once a sync made it. */
	machineOf(server: string): Promise<RadiusMachineId>;
	/** Runs `fn` with Pi's `Workspace` held as the owner: what their page does by hand. */
	ownerAtPi<T>(fn: (pi: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T>;
	/** Sets `party`'s row at `workspace`, or on `thing` there, to `role`. */
	role(workspace: WorkspaceId, party: Party, role: Role, thing?: ThingId): Promise<void>;
	/** A workspace right below Pi where session `session`'s agents are Editors (as in a session of their own). */
	workspace(session: SessionId): Promise<WorkspaceId>;
	/** Holds Radius machine `thing` in `workspace` as `principal`. */
	holding<T>(
		principal: PiRoamPrincipal,
		workspace: WorkspaceId,
		thing: RadiusMachineId,
		fn: (ref: Reference<typeof RadiusMachine.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T>;
	/**
	 * Runs `fn` with Radius's models in Pi held on `server` (the world's by default) by the owner, with Manage, their
	 * list followed, once the plugin made them.
	 */
	holdingModels<T>(
		fn: (ref: Reference<typeof RadiusModels.contract>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
		server?: TestServer,
	): Promise<T>;
	close(): Promise<void>;
};

/**
 * Starts the stand-in and a server whose Radius it is (not connected), with the test plugins in `plugins` beside the
 * places test plugin.
 */
export async function radiusWorld(
	options: Pick<TestServerOptions, "leaveOut" | "admin" | "builtIn" | "plugins"> = {},
): Promise<RadiusWorld> {
	const radius = await startRadius();
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	const plugins = [TEST_PLACES, ...(options.plugins ?? [])];
	const t = await testServer({ ...options, plugins }, context).catch(async (error: unknown) => {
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
		holdingModels: async (fn, server = t) => {
			const thing = thingIdFor(pi, RadiusModels, MODELS_KEY);
			const things = await thingsStore(server.host, context);
			await eventually(
				() => things.thing(thing, context),
				(row) => row !== undefined,
			);
			return server.host.root(
				async (ctx) => {
					const ref = await ctx.get(RadiusModels.contract, { workspace: pi, thing });
					const watched = await ref.models.watch(ctx);
					try {
						return await fn(ref, ctx);
					} finally {
						await watched.stop();
					}
				},
				context,
				{ principal: owner },
			);
		},
		close: async () => {
			try {
				await t.close(context);
			} finally {
				await radius.close();
				delete process.env.PI_ROAM_RADIUS_GATEWAY;
			}
		},
	};
}

/** A sync pass on the server `host`, waited for. */
export async function syncNow(host: Host<PiRoamPrincipal>): Promise<void> {
	await (await host.get(RadiusSync, {}, context)).wake({}, context);
}

/** The Radius machines living in workspace `pi` of the server `host`, by name. */
export async function machinesIn(host: Host<PiRoamPrincipal>, pi: WorkspaceId): Promise<readonly InPi[]> {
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
async function oneOf(kind: KindName, ctx: Ctx<PiRoamPrincipal>): Promise<ThingId> {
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

/** An MCP server in Pi: its id and name. */
export type McpInPi = { readonly thing: ThingId; readonly name: string };

/** The MCP servers living in workspace `pi` of the server `host`. */
export async function mcpServersIn(host: Host<PiRoamPrincipal>, pi: WorkspaceId): Promise<readonly McpInPi[]> {
	const store = await thingsStore(host, context);
	const here = await store.placesIn(pi, context);
	return here.filter((place) => place.kind === McpServerKind.name).map(({ thing, name }) => ({ thing, name }));
}

/**
 * The plugin's MCP server document (its switch and place) in the store at a data directory, read from the documents'
 * table by owner (no `/v1` read gives it): its one row, a checkpoint each write.
 */
const KEPT_ROW = `SELECT d.id AS id, r.seq AS seq, r.content AS content FROM chord_documents d
	JOIN chord_revisions r ON r.document_id = d.id
	WHERE d.owner = 'pi.radius.mcp-sync' AND d.kind = 'pi.radius.mcp-server' AND d.retired_at IS NULL
	ORDER BY r.seq DESC LIMIT 1`;

/** The plugin's MCP server document in the store at `dataDir`. */
export function keptMcpIn(dataDir: string): Kept {
	using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { readOnly: true });
	return JSON.parse((db.prepare(KEPT_ROW).get() as { content: string }).content) as Kept;
}

/** Leaves the plugin's MCP server document at `kept` in the stopped store at `dataDir`, as a stop between writes would. */
export function leaveKeptMcp(dataDir: string, kept: Kept): void {
	using db = new DatabaseSync(join(dataDir, "server", "store.sqlite"));
	const { id, seq } = db.prepare(KEPT_ROW).get() as { id: number; seq: number };
	db.prepare("UPDATE chord_revisions SET content = ? WHERE document_id = ? AND seq = ?").run(
		JSON.stringify(kept),
		id,
		seq,
	);
}
