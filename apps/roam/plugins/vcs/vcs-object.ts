// `Vcs { session }` on the server: a session's review for a person or an agent present in it (`givesTo`). Each call
// naming a location reads what the caller reaches on its machine at the session (`MachineRules`: Use or Read for a
// person, Work for an agent; for Read the files plugin's `PlaceRules`, asked for nobody else), reaches the machine anew, places the folder and asks the backends, highest priority
// first, for the repository holding it. A person with Read alone reads only a repository inside the session's folders
// (the folder and the repository's root both in them), so a review never shows a diff from elsewhere on the machine. The
// comments are the session's (`CommentsStore`); only a comment's author changes or removes it, anyone present resolves.

import {
	type Admission,
	type AdmitSelf,
	allow,
	appendedPath,
	type Caller,
	type Context,
	type Ctx,
	callerKeyOf,
	deny,
	type FacetHost,
	type FolderPath,
	forbidden,
	invalid,
	isFullPath,
	type PiRoamPrincipal,
	type Reference,
	type RegistryValue,
	type SessionId,
	type TableItem,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { LocationInput } from "@earendil-works/pi-roam/v1/harness";
import { callerOfPrincipal, givesTo, placedFolder, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import {
	MachineConnections,
	type MachineHost,
	type MachineKeep,
	MachineRules,
	reachMachine,
} from "@earendil-works/pi-roam/v1/server/environments";
import { type PlaceReach, PlaceRules } from "@earendil-works/pi-roam/v1/server/files";
import { type VcsBackend, VcsBackends } from "./contract.server.ts";
import {
	type Anchor,
	type Comment,
	type CommentId,
	type NewAnchor,
	QUOTE_LINES_MAX,
	type Stack,
	Vcs,
	type VcsRange,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { sendDrafts } from "./send.ts";
import { CommentsStore } from "./store.ts";

/** A repository as a call found it: the machine's host, the backend reading it, its root. */
type Found = { readonly host: MachineHost; readonly backend: VcsBackend; readonly root: FolderPath };

/** Serves `Vcs` on `host`: for a person or an agent present in the session. */
export function serveVcs(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		Vcs,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(CommentsStore, {});
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const backends = self.registry(VcsBackends);
			const runtime = self.registry(ServerRuntime);
			/** The repository holding `at`'s folder, the machine rule checked first; none outside any. */
			const find = async (at: LocationInput, ctx: Ctx): Promise<Found | undefined> =>
				foundAt({ things, keep: keep.value, backends: backends.value }, session, at, caller, ctx);
			/** As `find`, refused outside any repository. */
			const must = async (at: LocationInput, ctx: Ctx): Promise<Found> => {
				const found = await find(at, ctx);
				if (found === undefined) throw noRepository(at.folder);
				return found;
			};
			/** Comment `comment`, refused unless the caller wrote it. */
			const own = async (comment: CommentId, ctx: Ctx): Promise<Comment> => {
				const row = await store.get({ session, comment }, ctx);
				if (callerKeyOf(row.author) !== callerKeyOf(caller)) throw notYours();
				return row;
			};
			return {
				comments: self.list("comments", [[store.comments.ofSession, { session }]]).value,
				list: async (_args, ctx) => store.list({ session }, ctx),
				stack: async ({ at }, ctx) => {
					const found = await find(at, ctx);
					if (found === undefined) return NONE;
					return { kind: "repository", stack: await found.backend.stack(found.host.env, found.root, ctx) };
				},
				files: async ({ at, range, folder }, ctx) => {
					const { host: on, backend, root } = await must(at, ctx);
					return backend.files(on.env, root, range, folder, ctx);
				},
				patch: async ({ at, range, path, previous, full }, ctx) => {
					const { host: on, backend, root } = await must(at, ctx);
					return backend.patch(on.env, root, range, { path, previous }, full ?? false, ctx);
				},
				comment: async ({ at, anchor, body }, ctx) => {
					const found = await must(at, ctx);
					return store.add(
						{
							session,
							anchor: await anchorOf(at.machine, found, anchor, ctx),
							body,
							...authorOf(ctx.principal, caller),
							state: caller.kind === "person" ? "draft" : "open",
						},
						ctx,
					);
				},
				reply: async ({ comment, body }, ctx) =>
					store.add(
						{
							session,
							parent: comment,
							body,
							...authorOf(ctx.principal, caller),
							state: caller.kind === "person" ? "draft" : "open",
						},
						ctx,
					),
				edit: async ({ comment, body }, ctx) => {
					await own(comment, ctx);
					await store.edit({ session, comment, body }, ctx);
					return null;
				},
				resolve: async ({ comment, resolved }, ctx) => {
					await store.setThread({ session, comment, state: resolved ? "resolved" : "open" }, ctx);
					return null;
				},
				remove: async ({ comment }, ctx) => {
					await own(comment, ctx);
					await store.remove({ session, comment }, ctx);
					return null;
				},
				send: async ({ requestId }, ctx) => {
					if (principal.kind !== "person") throw forbidden("vcs: only a person sends comments");
					const mine = (await store.list({ session }, ctx)).filter(
						(row) => row.state === "draft" && callerKeyOf(row.author) === callerKeyOf(caller),
					);
					if (mine.length === 0)
						throw invalid("args", "vcs: no drafts to send", { message: messages.message("nothingToSend") });
					await sendDrafts({ host: runtime.value.host, session, drafts: mine, requestId }, ctx);
					await store.open({ session, comments: mine.map((row) => row.comment) }, ctx);
					return { sent: mine.length };
				},
			};
		},
		{ admit: admitPresent },
	);
}

/** No repository: one value. */
const NONE = { kind: "none" } as const;

/** What a call finds a repository through: the World, the keeper, the backends and the place kinds' folders sources. */
type Finding = {
	readonly things: Reference<typeof Things>;
	readonly keep: MachineKeep;
	readonly backends: ReadonlyMap<string, TableItem<VcsBackend>>;
};

/** What a caller reaches on a machine from the session: for Read with the files plugin's rules, which say how far. */
type Reached =
	| Extract<PlaceReach, { readonly kind: "use" }>
	| (Extract<PlaceReach, { readonly kind: "read" }> & { readonly rules: RegistryValue<PlaceRules> });

/**
 * What `caller` reaches on `machine` in `session`, asked now; refused when it may not see the machine. Only Read asks
 * the files plugin: with that off, Use still reads its reviews.
 */
async function reachOf(session: SessionId, machine: MachineId, caller: Caller, ctx: Ctx): Promise<Reached> {
	const machines = await ctx.registry(MachineRules);
	const decision = await machines.value.decide({ workspace: session, machine, caller }, ctx);
	if (decision.kind === "use") return decision;
	if (decision.kind === "none") throw forbidden(decision.denial.text, { message: decision.denial.message });
	const rules = await ctx.registry(PlaceRules);
	const reach = await rules.value.reach({ workspace: session, machine, caller }, ctx);
	if (reach.kind === "none") throw forbidden(reach.denial.text, { message: reach.denial.message });
	return reach.kind === "use" ? reach : { ...reach, rules };
}

/**
 * The repository holding `at`'s folder for `caller` in `session`: what the caller reaches there read now before the
 * machine is reached for anything else, the folder placed in the machine's spelling (for Read inside the session's
 * folders), then the backends asked, highest priority first (for Read, a root outside them is refused).
 */
async function foundAt(
	{ things, keep, backends }: Finding,
	session: SessionId,
	at: LocationInput,
	caller: Caller,
	ctx: Ctx,
): Promise<Found | undefined> {
	const machine: MachineId = at.machine;
	const reach = await reachOf(session, machine, caller, ctx);
	const on = await reached(things, keep, session, machine, ctx);
	// For Read the folder as it resolves, refused outside; for Use as given (a missing one is in no repository).
	const folder =
		reach.kind === "use"
			? at.folder
			: await reach.rules.value.realPath({ workspace: session, machine, caller, path: at.folder }, ctx);
	const placed = await placedFolder(on.env, folder, ctx);
	if (!placed.ok) throw noRepository(at.folder);
	const ordered = [...backends.values()].map((item) => item.value).sort((a, b) => b.priority - a.priority);
	if (ordered.length === 0)
		throw invalid("args", "vcs: no backend is installed", { message: messages.message("noBackend") });
	for (const backend of ordered) {
		const root = await backend.root(on.env, placed.value, ctx);
		if (root === undefined) continue;
		if (reach.kind === "read" && !reach.rules.value.inside({ folders: reach.folders, path: root }))
			throw reach.rules.value.outside(root);
		return { host: on, backend, root };
	}
	return undefined;
}

/** Machine `machine`'s host as the server reaches it in `session` now; refused when it can't. */
async function reached(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	session: SessionId,
	machine: MachineId,
	context: Context,
): Promise<MachineHost> {
	let host: MachineHost | undefined;
	try {
		host = await reachMachine(things, keep, session, machine, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw invalid("args", `vcs: machine ${machine} can't be reached: ${String(error)}`, {
			message: messages.message("unreachable"),
		});
	}
	if (host === undefined)
		throw invalid("args", `vcs: no machine ${machine}`, { message: messages.message("unreachable") });
	return host;
}

/**
 * A new thread's anchor in repository `found` on `machine`: its lines' text read from the file on disk where the asker
 * gave none (the new side only: the old one is no file), its range all of the stack's changes where it gave none.
 */
async function anchorOf(machine: MachineId, found: Found, anchor: NewAnchor, ctx: Ctx): Promise<Anchor> {
	const endLine = Math.max(anchor.line, anchor.endLine);
	const range = anchor.range ?? fullRange(await found.backend.stack(found.host.env, found.root, ctx));
	const quote = anchor.quote ?? (await linesOf(found, anchor.path, anchor.line, endLine, ctx));
	return { machine, root: found.root, path: anchor.path, side: anchor.side, line: anchor.line, endLine, quote, range };
}

/** All of `stack`'s changes: its oldest revision to its newest; refused for a stack without any. */
function fullRange(stack: Stack): VcsRange {
	const newest = stack.revisions[0];
	const oldest = stack.revisions.at(-1);
	if (newest === undefined || oldest === undefined)
		throw invalid("args", "vcs: the repository has no changes to comment on", {
			message: messages.message("noChanges"),
		});
	return { from: oldest.revision, to: newest.revision };
}

/** Lines `line` to `endLine` (1-based) of file `path` of repository `found` as it is on disk, at most `QUOTE_LINES_MAX`. */
async function linesOf(found: Found, path: string, line: number, endLine: number, ctx: Ctx): Promise<string[]> {
	// A repository's path: no step out of its root, never a full path.
	// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
	if (path.split("/").some((part) => part === ".." || part === "") || isFullPath(path))
		throw invalid("args", `vcs: ${path} is no path in the repository`);
	// The root is placed, so it has a system to join by.
	const text = await found.host.env.readTextFile(appendedPath(found.root, path)!, ctx);
	if (!text.ok) throw invalid("args", `vcs: ${path}: ${text.error.message}`);
	const lines = text.value.split("\n");
	if (line > lines.length)
		throw invalid("args", `vcs: ${path} has ${lines.length} lines; line ${line} is past its end`);
	return lines.slice(line - 1, Math.min(endLine, line - 1 + QUOTE_LINES_MAX)).map((each) => each.slice(0, 4000));
}

/**
 * Who writes a comment, and their name now: the call's, not the object's, which was made before a rename maybe (a
 * person's; an agent is "Agent", which the page says in its language).
 */
function authorOf(principal: PiRoamPrincipal | undefined, caller: Caller): { author: Caller; authorName: string } {
	return { author: caller, authorName: principal?.kind === "person" ? principal.name : "" };
}

/** The refusal of a folder in no repository a backend reads. */
function noRepository(folder: string) {
	return invalid("args", `vcs: ${folder} is in no repository`, { message: messages.message("noRepository", folder) });
}

/** The refusal of a change of somebody else's comment. */
function notYours() {
	return forbidden("vcs: only a comment's author changes it", { message: messages.message("notYours") });
}

/** The denial of a caller not present in the session (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("vcs: not present in this session", messages.message("notPresent"));

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/**
 * The admission of a person or an agent present in session `session` (a row of its own in the answers, live;
 * `session` is the caller's text, so an inherited property of the answers is no row).
 */
function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
