// The make path (target §4, §8): what `makeThing`, `Workspace.makeThing`, `Workspace.makeWorkspace` and a kind's one
// thing go through. A make is of a thing kind or of a workspace kind, each looked up in its own registry (`ThingKinds`,
// `WorkspaceKinds`), its hooks contribution taken with it: the registration the whole make keeps to. The input is
// checked against the registered kind's `input`, a trust boundary; for a caller over the wire, the kind it asks for is
// checked against its `makes` before anything is written; a new id; the make is written down (`pending-makes.ts`, phase
// `making`) when the kind has a `making` hook; `making` runs if the registration is still the one the input was checked
// by (a throw makes nothing). A thing kind's `making` may answer its view. A workspace kind's gets the new workspace
// and its parent and resolves its one input inside itself; it may answer whether things and people from above show, its
// view, the default ticks it leaves out (beside the request's `without`: both only subtract), the things it is made
// with and its requirements. Each such thing (target §8, "Things a workspace is made with": a thing kind registered
// now, one per kind, fixed or a starter thing) gets a new id, its kind's data and hooks read with its input's check,
// all before the first of their `making`; then each kind's `making` runs in turn, each part written down as the
// workspace was. Then one commit writes the thing (or the workspace's line), its link, the default ticks but those
// `without` names, the maker's rows (decision 90), every thing the workspace is made with (its one link in the new
// workspace, marked `fixed` when it is fixed, its kind's default ticks but its `without`, the maker's rows), and the
// `made` job of every part whose kind has a `made` (a workspace kind's with no input: the make stores none). The commit
// is checked first: for a caller over the wire, that `makes` still offers the kind there (so presence and Make still
// hold); for every caller, that every part's registration is still that one (an uninstall, a reinstall or a reload of
// its plugin refuses it; another plugin's reload doesn't), the tree's rules (the parent and every workspace above it
// there, a leaf holds no workspaces, `madeIn`, one nearest-stacking thing per workspace) and the workspace kind's
// requirements (`requires.ts`). When a `making` throws or the commit is refused, every part whose `making` started has
// its kind's `deleted` run as the lifecycle's `p4.things.retire` job (started under the store's own
// context, so a cancelled call still clears what it prepared); a part whose `making` never started clears nothing, and
// no `made` runs.

import {
	type Ctx,
	forbidden,
	invalid,
	type KindName,
	type P4Principal,
	type PluginName,
	type Schema,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import type { Checked, Permission } from "./checks.ts";
import type { KindHook } from "./contract.server.ts";
import type { Caller, Source } from "./contract.ts";
import { pluginOfName } from "./contract.ts";
import type { Making, WorkspaceMakingAnswer, WorkspaceThing } from "./hooks.ts";
import type { KindInfo } from "./kind.ts";
import { type Makes, mayMake } from "./makes.ts";
import { messages } from "./messages.ts";
import type { MadeAs, PendingMake, PendingMakesRun } from "./pending-makes.ts";
import { checkModels, checkRequirements, type ModelOffered, type Requirement } from "./requires.ts";
import { type Changes, NO_VIEW } from "./tables.ts";
import { type Made, makeRefusal, makeWorkspaceRefusal, type TreeWrites } from "./tree.ts";
import type { Without, WorkspaceKindInfo } from "./workspace.ts";

/**
 * What the make path needs of the store: the registries now, one write (its check, when given, at the write's turn in
 * its commit), the tree's writes and the pending makes.
 */
export type MakeStore = {
	kinds(): ReadonlyMap<KindName, TableItem<KindInfo>>;
	workspaceKinds(): ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;
	hooks(): ReadonlyMap<KindName, TableItem<KindHook>>;
	write<R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Ctx<P4Principal>, checked?: Checked): Promise<R>;
	/** What `caller` may make in `workspace` now (one question of the World, not live). */
	makes(workspace: WorkspaceId, caller: Caller, ctx: Ctx<P4Principal>): Promise<Makes>;
	/** Whether a new session's agents in a workspace are offered a model (a `model` requirement). */
	readonly offered: ModelOffered;
	readonly tree: TreeWrites;
	readonly pending: PendingMakesRun;
};

/**
 * What a make is asked for (target §8's `makeThing` and `makeWorkspace`, with names): a thing of a thing kind, or a
 * workspace of a workspace kind (`makes`); `caller` when it comes over the wire (`Workspace.makeThing`,
 * `Workspace.makeWorkspace`): only a kind the caller's `makes` offers there at the commit is made. No request names a
 * thing a workspace is made with: only a workspace kind's `making` does.
 */
export type MakeRequest<O extends "thing" | "workspace" = "thing" | "workspace"> = {
	readonly makes: O;
	readonly kind: KindName;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly input: unknown;
	readonly by: Source;
	readonly without?: Without;
	readonly caller?: Caller;
};

/** The kind a make is of, as the make path resolves it: a thing kind's data or a workspace kind's, and its plugin. */
export type MakeTarget =
	| { readonly kind: "thing"; readonly info: KindInfo; readonly plugin: PluginName }
	| { readonly kind: "workspace"; readonly info: WorkspaceKindInfo; readonly plugin: PluginName };

/**
 * How a make is written: `commit` writes it and answers the id that stands; `structure` throws why it may not, in the
 * write's check after the caller's permission (`undefined`: the commit decides it in its body, a store write).
 */
export type MakeWrite = {
	readonly commit: (tx: Tx, made: Made, target: MakeTarget) => Promise<ThingOrWorkspaceId>;
	readonly structure: ((reads: Reads, made: Made, target: MakeTarget) => void) | undefined;
};

/**
 * One part of a make (the thing or workspace asked for, or one of the things the workspace is made with): what its jobs
 * know of it, its kind's hooks as registered when the make read them, and whether its `making` started (only then did
 * it prepare anything to clear).
 */
type Part = { readonly make: PendingMake; readonly hooks: KindHook | undefined; started: boolean };

/** A thing a workspace is made with, prepared for the commit: its part, what the tree writes, its input as checked. */
type PreparedThing = { readonly part: Part; readonly made: Made<ThingId>; readonly input: unknown };

/**
 * Makes what `request` asks for (the file's head), written by `write` (the tree's `make`/`makeWorkspace` decided by the
 * write's check, by default; the one thing's `makeOne`, which decides in its body). Answers the id that stands.
 */
export async function make<O extends "thing" | "workspace">(
	store: MakeStore,
	request: MakeRequest<O>,
	ctx: Ctx<P4Principal>,
	write: MakeWrite = {
		commit: (tx, made, target) => committed(store.tree, tx, made, target),
		structure: (reads, made, target) => refusalOf(store, reads, made, target),
	},
): Promise<MadeId<O>> {
	// The kind as its plugin registered it, read before the first wait: its data (`target`) and its hooks contribution,
	// the registration the make keeps to (a kind's data and hooks come from one contributor, so a reload or an
	// uninstall replaces the contribution; another plugin's reload leaves it, as `one.ts` keys).
	const target = targetOf(store, request);
	checkInput(target.info.input, request.input, request.kind);
	const thing = newId(target);
	const own: Part = {
		make: { thing, workspace: request.workspace, kind: request.kind },
		hooks: store.hooks().get(request.kind)?.value,
		started: false,
	};
	const wire = request.caller === undefined || request.caller.kind === "server" ? undefined : request.caller;
	// The kind is checked before anything is written or prepared, and again in the commit (target §8).
	if (wire !== undefined && !mayMake(await store.makes(request.workspace, wire, ctx), { name: request.kind })) {
		throw mayNotMake(request);
	}
	const parts = [own];
	try {
		const args =
			target.kind === "workspace"
				? {
						thing,
						workspace: thing as WorkspaceId,
						parent: request.workspace,
						input: request.input,
						by: request.by,
					}
				: { thing, workspace: request.workspace, input: request.input, by: request.by };
		const answer = answerOf(target, await prepare(store, own, args, ctx));
		// Things a workspace is made with: only a workspace kind's `making` names any (`newId` made a workspace's id).
		const things = await prepareThings(store, thing as WorkspaceId, answer.things, request.by, parts, ctx);
		// Just before the commit: what no commit can read (the models a new session's agents there are offered).
		await checkModels(answer.requires, store.offered, ctx);
		const made: Made = {
			...request,
			thing,
			without: subtracted(request.without, answer.without),
			view: answer.view,
			showsThings: answer.showsThings,
			showsPeople: answer.showsPeople,
			fixed: false,
			plugin: target.plugin,
		};
		const stands = await store.write(
			async (tx) => {
				const id = await write.commit(tx, made, target);
				if (id !== thing) return id;
				// A workspace kind's `made` gets no input: the make stores none.
				if (own.hooks?.made !== undefined) {
					const madeAs: MadeAs =
						target.kind === "thing" ? { of: "thing", input: request.input } : { of: "workspace" };
					store.pending.commit(tx, own.make, madeAs, request.by);
				}
				for (const one of things) {
					await store.tree.make(tx, one.made);
					if (one.part.hooks?.made !== undefined) {
						store.pending.commit(tx, one.part.make, { of: "thing", input: one.input }, request.by);
					}
				}
				return id;
			},
			ctx,
			{
				...(wire === undefined ? {} : { permission: offered(request, wire) }),
				structure: (asks: Asks) => {
					for (const part of parts) unchanged(store, part);
					write.structure?.(asks.reads, made, target);
					checkRequirements(asks, answer.requires);
				},
			},
		);
		// Another one thing won meanwhile: what `making` prepared for this id is cleared.
		if (stands !== thing) await undo(store, parts);
		else for (const part of parts) store.pending.settled(part.make.thing);
		// The id `newId` made for the request's sort (a workspace's for a workspace kind), or the one thing that won.
		return stands as MadeId<O>;
	} catch (error) {
		await undo(store, parts);
		throw error;
	}
}

/** The id a make of sort `O` answers: a thing's or a workspace's. */
export type MadeId<O extends "thing" | "workspace"> = O extends "thing" ? ThingId : WorkspaceId;

/** A new id of `target`'s sort: where a requested thing's or workspace's id is made. */
function newId(target: MakeTarget): ThingOrWorkspaceId {
	const id = crypto.randomUUID();
	return target.kind === "workspace" ? (id as WorkspaceId) : (id as ThingId);
}

/** What `making` answered (none: no `making`, or it answered nothing), as the commit takes it. */
type Prepared = {
	readonly view: ViewId;
	readonly showsThings: boolean | undefined;
	readonly showsPeople: boolean | undefined;
	readonly without: Without | undefined;
	readonly things: readonly WorkspaceThing[];
	readonly requires: readonly Requirement[];
};

/**
 * `answer` as the commit takes it for `target`: a thing kind's view only; a workspace kind's view, switches, `without`,
 * the things it is made with and requirements (target §8).
 */
function answerOf(target: MakeTarget, answer: WorkspaceMakingAnswer): Prepared {
	const view = answer?.view ?? NO_VIEW;
	if (target.kind === "thing" || answer === undefined) {
		return { view, showsThings: undefined, showsPeople: undefined, without: undefined, things: [], requires: [] };
	}
	return {
		view,
		showsThings: answer.showsThings,
		showsPeople: answer.showsPeople,
		without: answer.without,
		things: answer.things ?? [],
		requires: answer.requires ?? [],
	};
}

/**
 * Runs `part`'s `making` with `args`, written down first (its `p4.things.making` job) and only while
 * its registration is the one the make read (a changed one refuses the make before anything was prepared: no
 * `deleted`). Answers what it answered.
 */
async function prepare(
	store: MakeStore,
	part: Part,
	args: Making<unknown, ThingOrWorkspaceId> & { readonly parent?: WorkspaceId },
	ctx: Ctx<P4Principal>,
): Promise<WorkspaceMakingAnswer> {
	const making = part.hooks?.making;
	if (making === undefined) return undefined;
	// Both sorts share `p4.things.making`; only an ordinary Thing (no `parent` argument) may acquire
	// secrets before commit.
	await store.pending.begin({ ...part.make, makes: args.parent === undefined ? "thing" : "workspace" }, ctx);
	unchanged(store, part);
	part.started = true;
	return await making(args, ctx);
}

/**
 * The things `things` new workspace `workspace` is made with, by `by` (target §8: fixed ones and starter things), added
 * to `parts`, then each prepared in turn (its kind's `making`). Before any of their `making` starts, each gets a new
 * id, and its kind's data and hooks are read in one step with its input's check, the registration the make keeps to
 * (`unchanged`); refused (`invalid`): a kind no plugin registers now, two of one kind, an input its kind's schema
 * refuses.
 */
async function prepareThings(
	store: MakeStore,
	workspace: WorkspaceId,
	things: readonly WorkspaceThing[],
	by: Source,
	parts: Part[],
	ctx: Ctx<P4Principal>,
): Promise<readonly PreparedThing[]> {
	const kinds = new Set<KindName>();
	const resolved = things.map(({ kind, name, input, without, fixed }) => {
		if (kinds.has(kind.name)) throw invalid("args", `things: two things of ${kind.name} for one workspace`);
		kinds.add(kind.name);
		const registered = store.kinds().get(kind.name);
		if (registered === undefined) throw invalid("args", `things: no kind ${kind.name} for a workspace's thing`);
		checkInput(registered.value.input, input, kind.name);
		// A thing the workspace is made with: its id is made here.
		const thing = crypto.randomUUID() as ThingId;
		const part: Part = {
			make: { thing, workspace, kind: kind.name },
			hooks: store.hooks().get(kind.name)?.value,
			started: false,
		};
		const made: Made<ThingId> = {
			thing,
			kind: kind.name,
			name,
			workspace,
			by,
			without,
			view: NO_VIEW,
			fixed,
			plugin: pluginOfName(registered.value.name),
		};
		return { part, made, input };
	});
	parts.push(...resolved.map(({ part }) => part));
	const prepared: PreparedThing[] = [];
	for (const { part, made, input } of resolved) {
		const answer = await prepare(store, part, { thing: made.thing, workspace, input, by }, ctx);
		prepared.push({ part, input, made: { ...made, view: answer?.view ?? NO_VIEW } });
	}
	return prepared;
}

/**
 * Throws (`invalid`, `makeRefused`) unless `part`'s kind's registration (its hooks contribution, by identity: a kind's
 * data and hooks come from one contributor, so a reload or an uninstall replaces it) is still the one the make read:
 * checked right before its `making` starts and in the commit's check, at its turn, whoever makes it.
 */
function unchanged(store: MakeStore, part: Part): void {
	if (store.hooks().get(part.make.kind)?.value === part.hooks) return;
	throw invalid("args", `things: ${part.make.kind} changed while it was made`, {
		message: messages.message("makeRefused"),
	});
}

/**
 * The make does not stand (a `making` threw, its commit was refused, another one thing won): each part whose `making`
 * started has its kind's `deleted` written down; every part's `making` job settles.
 */
async function undo(store: MakeStore, parts: readonly Part[]): Promise<void> {
	for (const { make, started } of parts) {
		if (started) await store.pending.undo({ thing: make.thing, kind: make.kind });
		else store.pending.settled(make.thing);
	}
}

/** Throws (`invalid`) unless `input` fits `schema`, kind `kind`'s input: a trust boundary of the kind's. */
function checkInput(schema: Schema, input: unknown, kind: KindName): void {
	const failed = checkValue(schema, input);
	if (failed !== undefined) throw invalid("args", `things: input of ${kind}: ${failed}`);
}

/** The default ticks both `a` and `b` leave out (target §8: both only subtract), per party; `"all"` wins. */
function subtracted(a: Without | undefined, b: Without | undefined): Without | undefined {
	if (a === undefined) return b;
	if (b === undefined) return a;
	const everyone = bothOf(a.everyone, b.everyone);
	const agents = bothOf(a.agents, b.agents);
	return { ...(everyone === undefined ? {} : { everyone }), ...(agents === undefined ? {} : { agents }) };
}

/** The ticks two `without` entries of one party leave out together. */
function bothOf(a: Without["everyone"], b: Without["everyone"]): Without["everyone"] {
	if (a === "all" || b === "all") return "all";
	if (a === undefined) return b;
	if (b === undefined) return a;
	return [...new Set([...a, ...b])];
}

/** The refusal of a make `makes` doesn't offer (target §8): `forbidden`, `mayNotMake`. */
function mayNotMake(request: MakeRequest): Error {
	return forbidden(`things: no Make for ${request.kind} in ${request.workspace}`, {
		message: messages.message("mayNotMake"),
	});
}

/**
 * The commit's check for a caller over the wire (target §8): `makes` offers them the kind in the workspace, at the
 * write's turn; refused with `mayNotMake`.
 */
function offered(request: MakeRequest, caller: Caller): Permission {
	return {
		allowed: (asks) => {
			const makes = asks.answer(request.workspace, request.workspace, caller)?.makes ?? [];
			return mayMake(makes, { name: request.kind });
		},
		refusal: () => mayNotMake(request),
	};
}

/** Why `made` may not be made now, read through the write's step (`tree.ts`'s refusals): its target's rules. */
function refusalOf(store: MakeStore, reads: Reads, made: Made, target: MakeTarget): void {
	if (target.kind === "thing") makeRefusal(reads, made, target.info);
	else makeWorkspaceRefusal(reads, (kind) => store.workspaceKinds().get(kind)?.value, made, target.info);
}

/** The tree's write of `made`: a workspace kind's line, or a thing kind's thing and link. */
async function committed(tree: TreeWrites, tx: Tx, made: Made, target: MakeTarget): Promise<ThingOrWorkspaceId> {
	// `newId` made `made.thing` of the target's sort.
	if (target.kind === "workspace") await tree.makeWorkspace(tx, made as Made<WorkspaceId>, target.info);
	else await tree.make(tx, made as Made<ThingId>);
	return made.thing;
}

/**
 * The kind `request` asks for, of its sort: a thing kind as `ThingKinds` has it, a workspace kind as `WorkspaceKinds`
 * has it; `invalid` for one no plugin registers.
 */
function targetOf(store: MakeStore, request: MakeRequest): MakeTarget {
	if (request.makes === "thing") {
		const registered = store.kinds().get(request.kind);
		if (registered === undefined) throw invalid("args", `things: no kind ${request.kind}`);
		return { kind: "thing", info: registered.value, plugin: pluginOfName(registered.value.name) };
	}
	const registered = store.workspaceKinds().get(request.kind);
	if (registered === undefined) throw invalid("args", `things: no workspace kind ${request.kind}`);
	return { kind: "workspace", info: registered.value, plugin: pluginOfName(registered.value.name) };
}
