// A kind's tests' server (testing.md, "What runs where: the tiers"): the kind's server facet beside the things plugin's on the
// things plugin's test host (`world`: a SQLite store, counted work), and the facets the kind needs beside it, with what
// a kind's cases set up there: people put into a workspace, workspaces with a session's agent put in, things of the
// kind, ticks given or withheld, a thing held by one caller or several at once, the counted work, a reload of the
// kind's facet, and the kind's harness part (its worker facet, built as a session's worker builds it) given real
// references held as the session's worker: its things, and the session's `Workspace` (this tier serves no agent thing:
// a part reading `agent` is tested with `testHarness`).

import assert from "node:assert/strict";
import {
	type Context,
	type Ctx,
	type Facet,
	type IdOf,
	type IdOfEither,
	isChordError,
	type JsonValue,
	memberNames,
	type P4Principal,
	type ParamsOf,
	type PluginFacet,
	type Reference,
	type SessionId,
	type ThingId,
	type ThingOrWorkspaceId,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids, type TestedPlugin, testPlugin } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { NO_KIND, type Party, type Source } from "../contract.ts";
import type { HarnessPart, HeldThing, SessionObjects } from "../contract.worker.ts";
import type { ThingKind } from "../kind.ts";
import type { Role } from "../rungs.ts";
import { NO_PARENT } from "../tables.ts";
import { ThingHarnessParts } from "../thing-harness.ts";
import { Workspace } from "../workspace.ts";
import { TestArea } from "./kinds.ts";
import { type Recording, type World, world } from "./world.ts";

/** A person's principal. */
export type Person = Extract<P4Principal, { kind: "person" }>;

/** Who sets things up in a kind's tests. */
export const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** The kind's plugin: its name, its root (for its worker facet), and its server facet. */
export type KindPlugin = { readonly name: string; readonly root: string; readonly server: Facet<P4Principal> };

/** Several callers holding one thing at once, until `release`. */
export type Holders<K extends ThingKind> = {
	readonly held: readonly { readonly ref: Reference<K["contract"]>; readonly ctx: Ctx<P4Principal> }[];
	release(): Promise<void>;
};

/** A kind's plugin and the things plugin on a test host, and what a kind's cases set up there. */
export type KindServer<K extends ThingKind> = {
	readonly host: World["host"];
	readonly world: World;
	readonly things: Reference<typeof ThingsStore>;
	/** Pi's workspace, the root. */
	readonly pi: WorkspaceId;
	/** Makes person `name`, an Editor in `workspace` (Pi by default); their principal. */
	person(name: string, workspace?: WorkspaceId): Promise<Person>;
	/** A workspace under Pi where session `session`'s agents are Editors (as in a session of their own). */
	workspace(session: SessionId): Promise<WorkspaceId>;
	/** Makes a thing of the kind named `name` in `where`, by the test (no maker's grant), with `input`; its id. */
	thingIn(where: WorkspaceId, name?: string, input?: JsonValue): Promise<IdOf<K>>;
	/**
	 * Sets `party`'s row at `where` (`thing` is `where`) or on `thing` there to `role` (`none` included); `undefined`
	 * removes it.
	 */
	role(where: WorkspaceId, thing: ThingOrWorkspaceId, party: Party, role: Role | undefined): Promise<unknown>;
	/** Runs `fn` with `principal`'s thing `thing` held in `where`. */
	holding<T>(
		principal: P4Principal,
		where: WorkspaceId,
		thing: ThingId,
		fn: (ref: Reference<K["contract"]>, ctx: Ctx<P4Principal>) => Promise<T>,
	): Promise<T>;
	/** What `principal` is granted on `thing` in `where` (ticks and members), sorted. */
	granted(principal: P4Principal, where: WorkspaceId, thing: ThingId): Promise<string[]>;
	/** Holds `thing` in `where` as each of `principals` at once, in order, until `release`. */
	holders(principals: readonly P4Principal[], where: WorkspaceId, thing: ThingId): Promise<Holders<K>>;
	/** The sum of metric `name` so far (`chord.query.runs`, ...); a host without the recorder throws. */
	count(name: string): number;
	/** Renews the kind's server facet, as after an edit: its objects restart. */
	reload(): Promise<void>;
	/**
	 * Runs `fn` with session `session`'s agent holding `things` in `workspace`: the part the kind's harness part gives
	 * for them and the session's objects (`workspace`'s `Workspace` held as the worker; no agent thing: reading it, or
	 * waiting for a give, throws), and the held things.
	 */
	giving<T>(
		at: { readonly session: SessionId; readonly workspace: WorkspaceId },
		things: readonly IdOf<K>[],
		fn: (part: HarnessPart, ctx: Ctx<P4Principal>, held: readonly HeldThing<K>[]) => Promise<T>,
	): Promise<T>;
	/** The kind's worker facet, built for session `session`'s worker as it builds it (once per session). */
	worker(session: SessionId): Promise<TestedPlugin<P4Principal>>;
	close(): Promise<void>;
};

/**
 * Starts `plugin`'s server facet, the plugin of `Kind`, beside the things plugin's and the facets `beside`; its host's
 * telemetry `recorded` (default: counted work) or `none` (a bench's memory and timing passes).
 */
export async function kindServer<K extends ThingKind>(
	plugin: KindPlugin,
	Kind: K,
	context: Context,
	beside: readonly PluginFacet<P4Principal>[] = [],
	recording: Recording = "recorded",
): Promise<KindServer<K>> {
	const w = await world(context, [...beside, { name: plugin.name, facet: plugin.server }], { recording });
	const { host } = w;
	const things = await host.get(ThingsStore, {}, context);
	const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	// A test's caller follows every state member it holds, as a page showing them does (ERNDL-1242: a `listOf` member
	// has a value only while followed); the watches end with the reference.
	const get = async (ctx: Ctx<P4Principal>, workspace: WorkspaceId, thing: ThingId) => {
		// A kind's contract has the things layer's params, which a generic contract's type cannot say.
		const params = { workspace, thing } as ParamsOf<K["contract"]>;
		// `ctx.get` of a generic contract answers a reference TypeScript cannot match to `Reference<K["contract"]>`.
		const ref = (await ctx.get(Kind.contract, params, { readyTimeout: 500 })) as Reference<K["contract"]>;
		await followAll(ref, memberNames(Kind.contract).state, ctx);
		return ref;
	};
	const workers = new Map<string, Promise<TestedPlugin<P4Principal>>>();
	const worker = (session: SessionId) => {
		const built = workers.get(session) ?? testPlugin(plugin.root, { kind: "worker", session }, context);
		workers.set(session, built);
		return built;
	};
	return {
		host,
		world: w,
		things,
		pi,
		person: async (name, workspace = pi) => {
			const person = await things.createPerson({ name, madeBy: BY }, context);
			await things.setRole(
				{ workspace, party: { kind: "person", person }, role: "editor", source: BY, by: BY },
				context,
			);
			return { kind: "person", person, name };
		},
		workspace: async (session) => {
			const id = await things.makeWorkspace(
				{ kind: TestArea.name, workspace: pi, name: session, input: {}, by: BY },
				context,
			);
			await things.setRole(
				{ workspace: id, party: { kind: "agent", session }, role: "editor", source: BY, by: BY },
				context,
			);
			return id;
		},
		thingIn: (where, name = "Thing", input = {}) =>
			// The make made a thing of `Kind`.
			things.make({ kind: Kind.name, name, workspace: where, input, by: BY }, context) as Promise<IdOf<K>>,
		role: (where, thing, party, role) => {
			const on = thing === where ? {} : { thing: thing as ThingId };
			return role === undefined
				? things.unsetRole({ workspace: where, party, ...on }, context)
				: things.setRole({ workspace: where, party, role, source: BY, by: BY, ...on }, context);
		},
		holding: (principal, where, thing, fn) =>
			host.root(async (ctx) => fn(await get(ctx, where, thing), ctx), context, { principal }),
		granted: (principal, where, thing) =>
			host.root(
				async (ctx) => {
					// A kind's contract is remote (`defineThing`'s), so its reference has `granted`.
					const ref = (await get(ctx, where, thing)) as unknown as { readonly granted: ReadonlySet<string> };
					return [...ref.granted].sort();
				},
				context,
				{ principal },
			),
		holders: (principals, where, thing) => holdAll<K>(host, principals, (ctx) => get(ctx, where, thing), context),
		count: (name) => w.count(name),
		reload: () => w.reload(plugin.name, context),
		giving: async ({ session, workspace }, idList, fn) => {
			const contributed = (await worker(session)).contributions(ThingHarnessParts);
			const entry = contributed.flatMap(({ value }) => value).find(({ kind }) => kind === Kind.name);
			if (entry === undefined) throw new Error(`${Kind.name}: the worker facet contributes no harness part`);
			const principal: P4Principal = { kind: "worker", session };
			return host.root(
				async (ctx) => {
					const held: HeldThing<K>[] = [];
					for (const thing of idList) {
						const ref = await get(ctx, workspace, thing);
						// A kind's contract is remote, so its reference has `granted`; the holding reads it the same
						// way.
						const granted = (ref as unknown as { readonly granted: ReadonlySet<string> }).granted;
						held.push({
							// `K` is one kind: `IdOfEither<K>` is its `IdOf`, which TypeScript can't resolve for a generic `K`.
							thing: thing as IdOfEither<K>,
							workspace,
							depth: 0,
							kind: Kind.name,
							implements: Kind.info.interface?.name ?? NO_KIND,
							ref,
							granted,
						});
					}
					const objects = await workerObjects(workspace, ctx);
					// The registry's part takes any kind's held things; these are its kind's (a kind this helper serves has a part).
					return fn(entry.part!(held as unknown as readonly HeldThing[], objects), ctx, held);
				},
				context,
				{ principal },
			);
		},
		worker,
		close: async () => {
			// Every worker that was built, and always the host: a failed build closes nothing else's.
			try {
				const built = await Promise.allSettled(workers.values());
				await Promise.allSettled(
					built.map((each) => (each.status === "fulfilled" ? each.value.close(context) : null)),
				);
			} finally {
				await w.close(context);
			}
		},
	};
}

/** Follows each of `members` `ref` has (a member not granted it has not), for as long as `ref` is held. */
async function followAll(ref: object, members: readonly string[], ctx: Ctx<P4Principal>): Promise<void> {
	// A reference's state members are watchables, its given ones `undefined` while not granted.
	const sources = ref as { readonly [member: string]: Watchable<JsonValue> | undefined };
	// Each with a listener that takes every frame, as a page's: a watch not started would keep its frames pending.
	for (const member of members) (await sources[member]?.watch(ctx))?.start(async () => {});
}

/** Holds one reference per principal, each in a root of its own, until `release`. */
async function holdAll<K extends ThingKind>(
	host: World["host"],
	principals: readonly P4Principal[],
	get: (ctx: Ctx<P4Principal>) => Promise<Reference<K["contract"]>>,
	context: Context,
): Promise<Holders<K>> {
	const released = Promise.withResolvers<void>();
	const held: { ref: Reference<K["contract"]>; ctx: Ctx<P4Principal> }[] = [];
	const roots: Promise<void>[] = [];
	const release = async () => {
		released.resolve();
		await Promise.all(roots);
	};
	try {
		for (const principal of principals) {
			const ready = Promise.withResolvers<void>();
			const root = host.root(
				async (ctx) => {
					held.push({ ref: await get(ctx), ctx });
					ready.resolve();
					await released.promise;
				},
				context,
				{ principal },
			);
			roots.push(root);
			await Promise.race([ready.promise, root]);
		}
	} catch (error) {
		// A hold refused: the earlier ones end before the refusal reaches the test.
		released.resolve();
		await Promise.allSettled(roots);
		throw error;
	}
	return { held, release };
}

/**
 * Asserts that `promise` rejects with a ChordError of `code`, and, with `key`, that the refusal carries the message of
 * that key (`details.message.key`) for the person who caused it.
 */
export async function refused(promise: Promise<unknown>, code = "forbidden", key?: string): Promise<void> {
	await assert.rejects(promise, (error: unknown) => {
		if (!isChordError(error) || error.code !== code) return false;
		if (key === undefined) return true;
		// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return details?.message?.key === key;
	});
}

/** A refusal's message key (`forbidden` only), else what failed: for a case naming its rule's assertion. */
export function refusalKey(error: unknown): string {
	if (!isChordError(error) || error.code !== "forbidden") return String(error);
	// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
	return String((error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key);
}

/** Runs tool `name` of `part` with `args` under `context`; its output's text. */
export async function runTool(part: HarnessPart, name: string, args: object, context: Context): Promise<string> {
	const tool = part.tools?.find((each) => each.name === name);
	if (tool === undefined) throw new Error(`no tool ${name}`);
	// Kinds' tools use neither Durable's execution API nor arguments beyond their schema's.
	const result = await tool.execute(args as never, {} as never, context);
	// A park has no output: kinds' tools never park.
	return (result.output ?? []).map((piece) => (piece.type === "text" ? piece.text : "")).join("");
}

/** The names of `part`'s tools, sorted. */
export function toolNames(part: HarnessPart): readonly string[] {
	return (part.tools ?? []).map((tool) => tool.name).toSorted();
}

/**
 * The session's objects a part gets on this tier, in `ctx` (as the session's worker): `workspace`'s `Workspace`, held
 * as the worker; no agent thing and no harness (reading `agent` or waiting for a give throws: `testHarness` has both).
 */
export async function workerObjects(workspace: WorkspaceId, ctx: Ctx<P4Principal>): Promise<SessionObjects> {
	const here = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
	return {
		here,
		get agent(): never {
			throw new Error("kind-server: this tier serves no agent thing (testHarness has one)");
		},
		given: () => {
			throw new Error("kind-server: this tier has no harness to give a part (testHarness has one)");
		},
	};
}
