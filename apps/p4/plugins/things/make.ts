// The make path (target §4, §8): what `makeThing`, `Workspace.makeThing`, `Workspace.makeWorkspace` and a kind's one
// thing go through. A make is of a thing kind or of a workspace kind, each looked up in its own registry
// (`ThingKinds`, `WorkspaceKinds`). The input is checked against the registered kind's `input`, a trust boundary; for a
// caller over the wire, the kind it asks for is checked against its `makes` before anything is written; a new id; the
// make is written down (`pending-makes.ts`, phase `making`) when the kind has a `making` hook; `making` runs (a throw
// makes nothing; a workspace kind's gets the new workspace and its parent, and may answer its resolved input,
// `showsThings` and its view; a workspace kind that declares a resolved input and gets none from `making` is refused
// unless the input fits it; an answer's `view` becomes the thing's Opens with); then one commit writes the thing (with
// its interface: target §7) or the workspace's line, its link, the default ticks but those `without` names, the maker's
// rows (decision 90), and the pending make as committed. The commit is checked first: for a caller over the wire, that
// `makes` still offers the kind there (so presence and Make still hold); for every caller, that the kind's registration
// is the one the make started with (an uninstall, a reinstall or a reload of its plugin refuses it; another plugin's
// reload doesn't), and the tree's rules (the parent and every workspace above it there, a leaf holds no workspaces,
// `madeIn`, one nearest-stacking thing per workspace). When `making` throws or the commit is refused, the kind's
// `deleted` runs as the lifecycle's `things.retire` job (started under the store's own context, so a cancelled call
// still clears what it prepared). After the commit `made` runs, retried until it succeeds (`pending-makes.ts`).

import {
	type Ctx,
	forbidden,
	invalid,
	type P4Principal,
	type Schema,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { KindHook } from "./contract.server.ts";
import { type Caller, type Source, WORKSPACE_KIND } from "./contract.ts";
import type { Making, WorkspaceMakingAnswer } from "./hooks.ts";
import type { KindInfo } from "./kind.ts";
import { type Makes, mayMake } from "./makes.ts";
import { messages } from "./messages.ts";
import { hookArgsOf, type PendingMake, type PendingMakesRun } from "./pending-makes.ts";
import type { Checked } from "./store.ts";
import type { Changes } from "./tables.ts";
import type { Made, TreeWrites } from "./tree.ts";
import type { Without, WorkspaceKindInfo } from "./workspace.ts";

/**
 * What the make path needs of the store: the registries now, one write (checked first in the same operation of the
 * index, when given), the tree's writes and the pending makes.
 */
export type MakeStore = {
	kinds(): ReadonlyMap<string, TableItem<KindInfo>>;
	workspaceKinds(): ReadonlyMap<string, TableItem<WorkspaceKindInfo>>;
	hooks(): ReadonlyMap<string, TableItem<KindHook>>;
	write<R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Ctx<P4Principal>, checked?: Checked<R>): Promise<R>;
	/** What `caller` may make in `workspace` now (one question of the access index, not live). */
	makes(workspace: string, caller: Caller, ctx: Ctx<P4Principal>): Promise<Makes>;
	readonly tree: TreeWrites;
	readonly pending: PendingMakesRun;
};

/**
 * What a make is asked for (target §8's `makeThing` and `makeWorkspace`, with names): a thing of a thing kind, or a
 * workspace of a workspace kind (`of`); `caller` when it comes over the wire (`Workspace.makeThing`,
 * `Workspace.makeWorkspace`): only a kind the caller's `makes` offers there at the commit is made.
 */
export type MakeRequest = {
	readonly of: "thing" | "workspace";
	readonly kind: string;
	readonly workspace: string;
	readonly name: string;
	readonly input: unknown;
	readonly by: Source;
	readonly without?: Without;
	readonly caller?: Caller;
};

/**
 * The kind a make is of, as the make path resolves it: a thing kind's data, or a workspace kind's (with the schema of
 * the input its `making` resolves), its registration (its registry entry: compared at the commit) and its plugin.
 */
export type MakeTarget =
	| { readonly of: "thing"; readonly info: KindInfo; readonly input: Schema; readonly plugin: string }
	| {
			readonly of: "workspace";
			readonly info: WorkspaceKindInfo;
			readonly input: Schema;
			readonly resolved: Schema | undefined;
			readonly plugin: string;
	  };

/**
 * Makes what `request` asks for (the file's head); `commit` writes it (the tree's `make`/`makeWorkspace`, or the one
 * thing's `makeOne`) and answers the id that stands. Answers it.
 */
export async function make(
	store: MakeStore,
	request: MakeRequest,
	ctx: Ctx<P4Principal>,
	commit: (tx: Tx, changes: Changes, made: Made, target: MakeTarget) => Promise<string> = (
		tx,
		changes,
		made,
		target,
	) => committed(store.tree, tx, changes, made, target),
): Promise<string> {
	// The kind as its plugin registered it: one generation, read before the first wait.
	const target = targetOf(store, request);
	// The registration the commit compares: the kind's hooks contribution and its data's (a reloaded facet registers
	// both anew under the same declaration); another plugin's reload leaves both as they are (as `one.ts` keys).
	const generation = generationOf(store, request);
	// A trust boundary of the kind's: its input is checked against the schema it declared.
	const failed = checkValue(target.input, request.input);
	if (failed !== undefined) throw invalid("args", `things: input of ${request.kind}: ${failed}`);
	const wire = request.caller === undefined || request.caller.kind === "server" ? undefined : request.caller;
	// The kind is checked before anything is written or prepared, and again in the commit (target §8).
	if (wire !== undefined && !mayMake(await store.makes(request.workspace, wire, ctx), { name: request.kind })) {
		throw mayNotMake(request);
	}
	const thing = crypto.randomUUID();
	const hooks = store.hooks().get(request.kind)?.value;
	const pending: PendingMake = { thing, workspace: request.workspace, kind: request.kind, of: request.of };
	// The jobs a make needs, only where the kind has the hook: a crash's cleanup, and the `made` after the commit.
	if (hooks?.making !== undefined) await store.pending.begin(pending, ctx);
	// Whether its `making` started: only then did it prepare anything to clear.
	let started = false;
	// A registration that changed since the make started refuses it: before `making`, and in the commit.
	const unchanged = () => {
		if (!sameGeneration(generationOf(store, request), generation)) {
			throw invalid("args", `things: ${request.kind} changed while it was made`, {
				message: messages.message("makeRefused"),
			});
		}
	};
	const undo = () =>
		started ? store.pending.undo({ thing, kind: request.kind }) : Promise.resolve(store.pending.settled(thing));
	try {
		let answered: WorkspaceMakingAnswer<unknown> | undefined;
		if (hooks?.making !== undefined) {
			unchanged();
			started = true;
			// The registry keeps a kind's hooks without its type: a workspace kind's `making` answers the wider
			// `WorkspaceMakingAnswer`, any other the `MakingAnswer` it contains.
			const args = hookArgsOf(pending, request.input, request.by) as Making<unknown>;
			answered = (await hooks.making(args, ctx)) ?? undefined;
		}
		const answer = prepared(answered, target, request.input);
		const made: Made = {
			...request,
			thing,
			without: request.without,
			view: answer.view,
			showsThings: answer.showsThings,
			plugin: target.plugin,
		};
		const stands = await store.write(
			async (tx, changes) => {
				unchanged();
				const id = await commit(tx, changes, made, target);
				if (id === thing && hooks?.made !== undefined) store.pending.commit(tx, pending, answer.input, request.by);
				return id;
			},
			ctx,
			wire === undefined ? undefined : offered(request, wire, ctx),
		);
		// Another one thing won meanwhile: what `making` prepared for this id is cleared.
		if (stands !== thing) await undo();
		else store.pending.settled(thing);
		return stands;
	} catch (error) {
		await undo();
		throw error;
	}
}

/** What `making` answered: the resolved input, the view and whether things from above show. */
type Prepared = { readonly input: unknown; readonly view: string; readonly showsThings: boolean | undefined };

/**
 * `making`'s `answer` (none: no `making`, or it answered nothing) as the commit takes it, for `target` made with
 * `input` (as checked). A workspace kind that
 * declares a `resolved` input gets the input as checked only if it fits that schema (`making` answered none): `made`
 * must get what the declaration says (target §8). A resolution of `null` stands as `null`.
 */
function prepared(answer: WorkspaceMakingAnswer<unknown>, target: MakeTarget, input: unknown): Prepared {
	const resolved = answer?.input;
	if (resolved === undefined && target.of === "workspace" && target.resolved !== undefined) {
		const unresolved = checkValue(target.resolved, input);
		if (unresolved !== undefined) {
			throw invalid("args", `things: ${target.info.name}'s making resolved no input: ${unresolved}`);
		}
	}
	return {
		input: resolved === undefined ? input : resolved,
		view: answer?.view ?? "",
		showsThings: answer?.showsThings,
	};
}

/** What a make's commit compares with what it started with: the kind's hooks contribution and its data's. */
type Generation = { readonly hooks: object | undefined; readonly data: object | undefined };

/** The registrations of `request`'s kind now (see `Generation`). */
function generationOf(store: MakeStore, request: MakeRequest): Generation {
	const data =
		request.of === "thing" ? store.kinds().get(request.kind)?.value : store.workspaceKinds().get(request.kind)?.value;
	return { hooks: store.hooks().get(request.kind)?.value, data };
}

/** Whether two generations are the same registrations, by identity. */
function sameGeneration(a: Generation, b: Generation): boolean {
	return a.hooks === b.hooks && a.data === b.data;
}

/** The refusal of a make `makes` doesn't offer (target §8): `forbidden`, `mayNotMake`. */
function mayNotMake(request: MakeRequest): Error {
	return forbidden(`things: no Make for ${request.kind} in ${request.workspace}`, {
		message: messages.message("mayNotMake"),
	});
}

/**
 * The commit's check for a caller over the wire (target §8): `makes` offers them the kind in the workspace now, asked
 * in the same operation as the write; refused with `mayNotMake`.
 */
function offered(request: MakeRequest, caller: Caller, ctx: Ctx<P4Principal>): Checked<string> {
	return {
		allowed: async (asks) => {
			const makes = (await asks.answer(request.workspace, request.workspace, caller, ctx))?.makes ?? [];
			return mayMake(makes, { name: request.kind });
		},
		refused: () => {
			throw mayNotMake(request);
		},
	};
}

/** The tree's write of `made`: a workspace kind's line, or a thing kind's thing and link. */
async function committed(tree: TreeWrites, tx: Tx, changes: Changes, made: Made, target: MakeTarget): Promise<string> {
	if (target.of === "workspace") await tree.makeWorkspace(tx, changes, made, target.info);
	else await tree.make(tx, changes, made);
	return made.thing;
}

/**
 * The kind `request` asks for, of its sort: a thing kind as `ThingKinds` has it (the `Workspace` contract's own entry is
 * no kind anyone makes), a workspace kind as `WorkspaceKinds` has it; `invalid` for one no plugin registers.
 */
function targetOf(store: MakeStore, request: MakeRequest): MakeTarget {
	if (request.of === "thing") {
		const registered = request.kind === WORKSPACE_KIND ? undefined : store.kinds().get(request.kind);
		if (registered === undefined) throw invalid("args", `things: no kind ${request.kind}`);
		return { of: "thing", info: registered.value, input: registered.value.input, plugin: registered.plugin };
	}
	const registered = store.workspaceKinds().get(request.kind);
	if (registered === undefined) throw invalid("args", `things: no workspace kind ${request.kind}`);
	const { value, plugin } = registered;
	return { of: "workspace", info: value, input: value.input, resolved: value.resolved, plugin };
}
