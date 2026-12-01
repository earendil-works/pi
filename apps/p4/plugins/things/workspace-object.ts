// The `Workspace` object (target §8): what a page or an agent holds of a workspace, one per workspace and caller,
// admitted by the caller's answer on the workspace's own thing (item 88: its own grants, written at itself, count there
// only): anyone present is let in with zero workspace ticks and sees its info and what they may make there; each
// workspace tick they hold grants its members (Link: `linkThing`, `unlinkThing`, `moveThing`, `archiveThing`; Hide:
// `hideThing`, `setShowsThings`; Rename: `renameThing`, `setView`; Manage people: `putIn`, `takeOut`, `hideParty`,
// `setShowsPeople`, `makeGroup`, `picker`, `invite`; Manage ticks: `setTick`, one cell's manual row), and the internal
// tick `make` (`makeThing`) is granted while `makes` offers anything (decision 173). Every change is one write of the
// things store; a person's or an agent's is by hand (source `manual`, no one's to take back), the server's the things
// plugin's; a make and an archive keep who did them (the person, the agent or the plugin) as history. What the design
// checks at the commit (a make's pair, a move's two ends, an archive's Link) is checked in the write's own operation.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	type FacetHost,
	invalid,
	type P4Principal,
	type Reference,
	type TickName,
	type Watchable,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { actorOfPrincipal, callerOfPrincipal, sourceOfPrincipal } from "./callers.ts";
import { Gives, INVITE_PATH, ThingsStore, type WorkspaceRow } from "./contract.server.ts";
import type { Origin } from "./contract.ts";
import type { Makes } from "./makes.ts";
import { messages } from "./messages.ts";
import type { Answer } from "./rules.ts";
import { DELETED, lastLink } from "./tree.ts";
import { type ArchivedInfo, Workspace, type WorkspaceInfo } from "./workspace.ts";

/** What a holder of `Workspace` is admitted with: the workspace ticks granted. */
type WorkspaceAdmitted = { readonly granted: TickName<typeof Workspace>[] };

/** Serves `Workspace` on `host`. */
export function serveWorkspace(host: FacetHost<P4Principal>): void {
	host.serve(
		Workspace,
		({ workspace }, principal, _admitted, self) => {
			const store = self.get(ThingsStore, {});
			const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
			// The caller's own answer here: the index keeps its object while it is unchanged, so the info is not
			// computed again when another thing's answer changes.
			const own = self.derive([gives], ([answers]) => answers[workspace] ?? null);
			const line = self.liveQuery(store.workspaces.one, { workspace }, { first: 1 });
			const parentArgs = self.derive([line], ([{ rows }]) => ({ workspace: rows[0]?.parent ?? "" }));
			const parent = self.liveQuery(store.workspaces.one, parentArgs, { first: 1 });
			const caller = callerOfPrincipal(principal);
			const source = sourceOfPrincipal(principal);
			const actor = actorOfPrincipal(principal);
			return {
				info: self.derive([line, parent, own], ([lines, parents, answer]) =>
					infoOf(workspace, lines.rows[0], parents.rows[0], answer ?? undefined),
				),
				makes: self.derive([own], ([answer]) => answer?.makes ?? NOTHING),
				makeThing: async ({ kind, name, input, without }, ctx) => ({
					thing: await store.make(
						{ kind, workspace, name, input, by: actor, ...(without === undefined ? {} : { without }), caller },
						ctx,
					),
				}),
				makeWorkspace: async ({ kind, name, input, without }, ctx) => ({
					workspace: await store.makeWorkspace(
						{ kind, workspace, name, input, by: actor, ...(without === undefined ? {} : { without }), caller },
						ctx,
					),
				}),
				linkThing: ({ thing, without }, ctx) =>
					store.link({ workspace, thing, ...(without === undefined ? {} : { without }), caller }, ctx),
				unlinkThing: async ({ thing, expect }, ctx) => {
					if (await isLinked(store, workspace, thing, ctx)) {
						return store.unlink({ workspace, thing, ...(expect === undefined ? {} : { expect }) }, ctx);
					}
					if (await isChild(store, workspace, thing, ctx)) {
						// A workspace has one place: confirmed as Remove, it is always its last (target §8).
						if (expect === "remove") throw lastLink(thing);
						await store.removeWorkspace({ workspace: thing }, ctx);
						return DELETED;
					}
					throw notLinkedHere(thing, workspace);
				},
				moveThing: ({ thing, from, without }, ctx) =>
					store.move({ workspace, from, thing, ...(without === undefined ? {} : { without }), caller }, ctx),
				archiveThing: ({ thing, archived }, ctx) =>
					store.setArchived({ parent: workspace, thing, archived, by: actor, caller }, ctx),
				hideThing: async ({ thing, shown }, ctx) => {
					if (await isLinked(store, workspace, thing, ctx)) {
						throw invalid("args", `things: ${thing} is linked in ${workspace}, not from above`, {
							message: messages.message("fromAboveOnly"),
						});
					}
					return store.setSwitch({ workspace, item: { kind: "thing", thing }, shown }, ctx);
				},
				setShowsThings: ({ shown }, ctx) => store.setDefaults({ workspace, showsThings: shown }, ctx),
				renameThing: async ({ thing, name }, ctx) => {
					await mustBeHere(store, workspace, thing, ctx);
					return store.rename({ thing, name }, ctx);
				},
				setView: async ({ thing, view }, ctx) => {
					await mustBeHere(store, workspace, thing, ctx);
					return store.setView({ thing, view }, ctx);
				},
				putIn: ({ party }, ctx) => store.putParty({ workspace, party, source, caller }, ctx),
				takeOut: ({ party }, ctx) => store.removeParty({ workspace, party }, ctx),
				hideParty: ({ party, shown }, ctx) =>
					store.setSwitch({ workspace, item: { kind: "party", party }, shown }, ctx),
				setShowsPeople: ({ shown }, ctx) => store.setDefaults({ workspace, showsPeople: shown }, ctx),
				makeGroup: ({ name }, ctx) => store.makeWorkspaceGroup({ workspace, name, source }, ctx),
				picker: ({ query }, ctx) => store.picker({ workspace, caller, query }, ctx),
				invite: async ({ name, role, uses, expires, group }, ctx) => {
					const link = await store.createInvite(
						{
							workspace,
							name,
							role,
							...(uses === undefined ? {} : { uses }),
							...(expires === undefined ? {} : { expires }),
							...(group === undefined ? {} : { group }),
							by: actor,
							caller,
						},
						ctx,
					);
					return { url: `${INVITE_PATH}#${link}` };
				},
				setTick: ({ thing, party, tick, value }, ctx) =>
					store.setTick(
						{ workspace, thing, party, tick, ...(value === "none" ? {} : { gives: value === "given" }), caller },
						ctx,
					),
			};
		},
		{ admit: admitWorkspace },
	);
}

/** Nothing to make: one value, so a caller with no Make keeps the same `makes`. */
const NOTHING: Makes = [];

/**
 * The admission of `Workspace`: the caller's answer on the workspace's own thing (through `Gives`, live), granted the
 * workspace ticks it holds and the internal tick `make` while its `makes` offers anything; none denies with `notGiven`.
 */
function admitWorkspace(
	{ workspace }: { readonly workspace: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<WorkspaceAdmitted>> {
	const gives = self.get(Gives, { workspace, caller: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => {
		const mine = answers[workspace];
		if (mine === undefined) return DENIED;
		// The answer on a workspace's own thing holds only the workspace ticks, which are `Workspace`'s.
		const granted = [...mine.ticks] as TickName<typeof Workspace>[];
		if (mine.makes !== undefined && mine.makes.length > 0) granted.push("make");
		return allow({ granted });
	});
}

/**
 * A workspace's info as its holder sees it: its parent named only if they are present there (item 96), whether it is
 * archived and the app it inherits (from the answer), and its Opens with and two defaults (from its line).
 */
function infoOf(
	workspace: string,
	line: WorkspaceRow | undefined,
	parent: WorkspaceRow | undefined,
	answer: Answer | undefined,
): WorkspaceInfo {
	return {
		workspace,
		name: line?.name ?? "",
		kind: line?.kind ?? "",
		parent: parentOf(line, parent, answer),
		archived: archivedOf(line, answer),
		app: answer?.app ?? null,
		// The line keeps "" for none (`setView` with "" clears it).
		view: line === undefined || line.view === "" ? null : line.view,
		showsThings: line?.showsThings ?? true,
		showsPeople: line?.showsPeople ?? true,
	};
}

/** Whether a workspace is archived (target §8): its own mark (when, by whom) from its line, from above by the index. */
function archivedOf(line: WorkspaceRow | undefined, answer: Answer | undefined): ArchivedInfo {
	if (line !== undefined && line.archivedBy !== null)
		return { kind: "here", at: line.archivedAt, by: line.archivedBy };
	return answer?.archived === "above" ? ABOVE : NO;
}

const NO: ArchivedInfo = { kind: "no" };
const ABOVE: ArchivedInfo = { kind: "above" };

/** Where a workspace's parent is, under the hidden-names rule: none for the root, named only where the caller is present. */
function parentOf(
	line: WorkspaceRow | undefined,
	parent: WorkspaceRow | undefined,
	answer: Answer | undefined,
): Origin | null {
	if (line === undefined || line.parent === "") return null;
	if (parent !== undefined && answer?.above?.includes(parent.workspace) === true) {
		return { kind: "above", workspace: parent.workspace, name: parent.name };
	}
	return { kind: "aboveUnnamed" };
}

/** Whether `thing` is linked in `workspace` (the links' key). */
async function isLinked(
	store: Reference<typeof ThingsStore>,
	workspace: string,
	thing: string,
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	return (await store.links.one.page({ workspace, thing }, 1, ctx)).items.length > 0;
}

/** Whether `thing` is a workspace right below `workspace`. */
async function isChild(
	store: Reference<typeof ThingsStore>,
	workspace: string,
	thing: string,
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	return (await store.workspaces.one.page({ workspace: thing }, 1, ctx)).items[0]?.parent === workspace;
}

/** Throws unless `thing` is linked in `workspace`, or a workspace right below it. */
async function mustBeHere(
	store: Reference<typeof ThingsStore>,
	workspace: string,
	thing: string,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	if (await isLinked(store, workspace, thing, ctx)) return;
	if (await isChild(store, workspace, thing, ctx)) return;
	throw notLinkedHere(thing, workspace);
}

/** The refusal of a thing that is not linked in `workspace`. */
function notLinkedHere(thing: string, workspace: string) {
	return invalid("args", `things: ${thing} is not linked in ${workspace}`, {
		message: messages.message("notLinkedHere"),
	});
}
