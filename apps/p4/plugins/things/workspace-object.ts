// The `Workspace` object (target §8): what a page or an agent holds of a workspace, one per workspace and caller,
// admitted by the caller's answer on the workspace (their role there: target §11): anyone present (a role there) is
// let in with the internal `present` and the `Workspace` ticks their rung has, and sees its info, what they may make
// there and the workspaces right below (`children`, a whole list followed only while watched); one on a path to where
// they are present, not present here, is let in inert (no tick: `info` without facts, `children` toward their presence,
// nothing else; target §8, "Inert ancestors"), anyone else denied (no existence oracle); each tick they hold grants its
// members (Move: `removeThing`, `moveThing`, `archiveWorkspace`, `removeWorkspace`, `moveWorkspace`, `moveReport`;
// Rename: `setName`, `setOpensWith`, `renameThing`, `setView`; Hide: `hideThing`, `setShowsThings`; Share: `setRole`,
// `unsetRole`, `setPrivate`, `invite`, `revokeInvite`, `makeGroup`), and the internal tick `make` (`makeThing`,
// `makeWorkspace`) is granted while `makes` offers anything (decision 173). Every change is one write of the things
// store; a role a person or an agent sets is by hand (source `manual`, no one's to take back) and records who set it
// (`by`), the server's the things plugin's; a make keeps who did it (the person, the agent or the plugin) as history.
// What the design checks at the commit (a make's kind, a move's two ends, an archive's Move, Share for a role) is
// checked in the write's own operation. An archived workspace is held by nobody: its line is no workspace of the
// World's until restored (target §8).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	ChildRowOrder,
	type Ctx,
	type FacetHost,
	invalid,
	NO_TIME,
	nul,
	type OrderedValueObserver,
	type P4Principal,
	type Reference,
	type ThingId,
	type TickName,
	union,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import type { WorkspaceLine } from "./caches.ts";
import { actorOfPrincipal, callerOfKey, callerOfPrincipal, sourceOfPrincipal } from "./callers.ts";
import {
	AccessHandles,
	attachToWorld,
	Gives,
	heldIdOf,
	INVITE_PATH,
	OnPath,
	PiWorkspace,
	ThingKinds,
	ThingsStore,
} from "./contract.server.ts";
import { NO_KIND } from "./contract.ts";
import { LineInfo } from "./line-infos.ts";
import type { Makes } from "./makes.ts";
import { messages } from "./messages.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { NO_VIEW } from "./tables.ts";
import { Workspace, type WorkspaceInfo } from "./workspace.ts";
import type { Ref } from "./world-view.ts";
import type { ViewHold } from "./world-views.ts";

/** What a holder of `Workspace` is admitted with: the workspace ticks granted (none: inert), the workspace's id. */
type WorkspaceAdmitted = { readonly granted: TickName<typeof Workspace>[]; readonly workspace: WorkspaceId };

/** A workspace's line as `Workspace.info` follows it, from the World's line cache (`line-infos.ts`). */
const WorkspaceLineInfo = thingsPlugin.local("workspace-line", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { line: union([LineInfo, nul()]) },
});

/**
 * The workspaces right below one as one caller sees them (`Workspace.children`): the World's children view of that
 * workspace and viewer, its rows the cached lines projected for the caller (present or inert).
 */
const ChildRows = thingsPlugin.local("child-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: ChildRowOrder },
});

/** Serves `Workspace` on `host`, and its sources. */
export function serveWorkspace(host: FacetHost<P4Principal>): void {
	serveSources(host);
	host.serve(
		Workspace,
		({ workspace: named }, principal, { granted, workspace }, self) => {
			const key = callerKey(principal);
			const line = self.get(WorkspaceLineInfo, { workspace }).line;
			const children = self.list("children", self.get(ChildRows, { workspace, callerKey: key }).rows).value;
			const store = self.get(ThingsStore, {});
			// The admission's own source (`""` for Pi: one source per hold), its answer keyed by the resolved id.
			const gives = self.get(Gives, { workspace: named, callerKey: key }).answers;
			// The caller's own answer here: the index keeps its object while it is unchanged, so the info is not
			// computed again when another thing's answer changes.
			const own = self.derive([gives], ([answers]) => answers[workspace] ?? null);
			const caller = callerOfPrincipal(principal);
			const source = sourceOfPrincipal(principal);
			const actor = actorOfPrincipal(principal);
			const kinds = self.registry(ThingKinds);
			return {
				// Inert (no `present` granted: Chord exposes no `makes` and no method), the line's id, name, kind and parent.
				info: granted.has("present")
					? self.derive([line], ([info]) => presentInfo(workspace, info))
					: self.derive([line], ([info]) => inertInfo(workspace, info)),
				children,
				// Given by `present`: built only for a present holder.
				makes: () => self.derive([own], ([answer]) => answer?.makes ?? NOTHING),
				makeThing: async ({ kind, name, input }, ctx) => ({
					thing: await store.make({ kind, workspace, name, input, by: actor, caller }, ctx),
				}),
				makeWorkspace: async ({ kind, name, input, things }, ctx) => ({
					workspace: await store.makeWorkspace(
						{ kind, workspace, name, input, by: actor, ...(things === undefined ? {} : { things }), caller },
						ctx,
					),
				}),
				removeThing: ({ thing }, ctx) => store.remove({ workspace, thing, caller }, ctx),
				moveThing: ({ thing, from }, ctx) => store.move({ workspace, from, thing, caller }, ctx),
				archiveWorkspace: ({ workspace: below, archived }, ctx) =>
					store.setArchived({ parent: workspace, workspace: below, archived, caller }, ctx),
				removeWorkspace: async ({ workspace: below }, ctx) => {
					// Archived or not: its line on disk names this workspace its parent, checked at the write's turn.
					await store.removeWorkspace({ parent: workspace, workspace: below }, ctx);
					return null;
				},
				moveWorkspace: ({ workspace: below, to }, ctx) =>
					store.moveWorkspace({ parent: workspace, workspace: below, to, caller }, ctx),
				moveReport: ({ workspace: below, to }, ctx) =>
					store.moveReport({ parent: workspace, workspace: below, to, caller }, ctx),
				setName: ({ name }, ctx) => store.renameWorkspace({ workspace, name, caller }, ctx),
				setOpensWith: ({ opensWith }, ctx) => store.setOpensWith({ workspace, opensWith, caller }, ctx),
				renameThing: async ({ thing, name }, ctx) => {
					if (!(await livesHere(store, workspace, thing, ctx))) throw notHere(thing, workspace);
					return store.rename({ thing, name }, ctx);
				},
				setView: async ({ thing, view }, ctx) => {
					if (!(await livesHere(store, workspace, thing, ctx))) throw notHere(thing, workspace);
					return store.setView({ thing, view: view ?? NO_VIEW }, ctx);
				},
				hideThing: async ({ thing, shown }, ctx) => {
					// Only things from above are hidden; never one of an `override` kind (hiding it would bring back the
					// one above: Override here instead; target §8). Showing one where things from above show not is fine.
					if (await livesHere(store, workspace, thing, ctx)) {
						throw invalid("args", `things: ${thing} lives in ${workspace}, not above`, {
							message: messages.message("fromAboveOnly"),
						});
					}
					const [row] = (await store.things.one.page({ thing }, 1, ctx)).items;
					if (!shown && row !== undefined && kinds.value.get(row.kind)?.value.override === true) {
						throw invalid("args", `things: ${row.kind} overrides: it is never hidden`, {
							message: messages.message("overrideNotHidden"),
						});
					}
					return store.setSwitch({ workspace, item: { kind: "thing", thing }, shown }, ctx);
				},
				setShowsThings: ({ shown }, ctx) => store.setDefaults({ workspace, showsThings: shown }, ctx),
				setRole: ({ party, role, extras, thing }, ctx) =>
					store.setRole(
						{
							workspace,
							...(thing === undefined ? {} : { thing }),
							party,
							role,
							...(extras === undefined ? {} : { extras }),
							source,
							by: actor,
							caller,
						},
						ctx,
					),
				unsetRole: ({ party, thing }, ctx) =>
					store.unsetRole({ workspace, ...(thing === undefined ? {} : { thing }), party, caller }, ctx),
				setPrivate: ({ private: closed }, ctx) => store.setPrivate({ workspace, private: closed, caller }, ctx),
				invite: async ({ target, role, uses, expires, note, group }, ctx) => {
					const made = await store.createInvite(
						{
							workspace,
							...(target === undefined ? {} : { target: target.thing }),
							role,
							...(uses === undefined ? {} : { uses }),
							...(expires === undefined ? {} : { expires }),
							...(note === undefined ? {} : { note }),
							...(group === undefined ? {} : { group }),
							by: actor,
							caller,
						},
						ctx,
					);
					return { url: `${INVITE_PATH}#${made.link}`, invite: made.invite as InviteId };
				},
				revokeInvite: ({ invite, removePeople }, ctx) =>
					store.revokeInvite({ workspace, invite, removePeople, caller }, ctx),
				makeGroup: ({ name }, ctx) => store.makeWorkspaceGroup({ workspace, name, caller }, ctx),
			};
		},
		{ admit: admitWorkspace },
	);
}

/** Nothing to make: one value, so a caller with no Make keeps the same `makes`. */
const NOTHING: Makes = [];

/**
 * The admission of `Workspace`: the caller's answer on the workspace (through `Gives`, live: their role there), granted
 * `present`, the workspace ticks it holds and `make` while its `makes` offers anything; with no answer, inert while the
 * workspace is on a path to where they are present (`OnPath`, live: granted nothing); else denied with `notGiven`,
 * the refusal of a workspace that doesn't exist. `""` is Pi.
 */
function admitWorkspace(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<WorkspaceAdmitted>> {
	const caller = callerKey(principal);
	// For `""` (Pi) the sources resolve it themselves (the World); its own answer is keyed by Pi's id.
	const gives = self.get(Gives, { workspace, callerKey: caller }).answers;
	const onPath = self.get(OnPath, { workspace, callerKey: caller }).onPath;
	return self.derive([heldIdOf(workspace, self), gives, onPath], ([id, answers, inert]) => {
		const mine = answers[id];
		if (mine === undefined) return inert ? allow({ granted: [], workspace: id }) : DENIED;
		// The answer on a workspace holds the `Workspace` ticks, `present` and `make` among them (`AccessRules.ownAnswer`).
		return allow({ granted: mine.ticks as TickName<typeof Workspace>[], workspace: id });
	});
}

/** A line's `touchedAt` when there is no line to show. */
const NEVER_TOUCHED = NO_TIME;

/** No line to show (a workspace gone meanwhile: its holders are denied in the same commit). */
const NO_LINE = { name: "", kind: NO_KIND, parent: null, opensWith: null } as const;

/**
 * A workspace's info as a present holder sees it: its line (its parent's id, its Opens with, whether it is Private, its
 * default for things from above, its facts).
 */
function presentInfo(workspace: WorkspaceId, line: LineInfo | null): WorkspaceInfo {
	return {
		present: true,
		workspace,
		name: line?.name ?? "",
		kind: line?.kind ?? NO_KIND,
		parent: line?.parent ?? null,
		opensWith: line?.opensWith ?? null,
		private: line?.private ?? false,
		showsThings: line?.showsThings ?? true,
		touchedAt: line?.touchedAt ?? NEVER_TOUCHED,
		attention: line?.attention ?? "none",
		summary: line?.summary ?? null,
	};
}

/** A workspace's info as an inert holder sees it: its id, name, kind, parent's id and what it opens with. */
function inertInfo(workspace: WorkspaceId, line: LineInfo | null): WorkspaceInfo {
	const { name, kind, parent, opensWith } = line ?? NO_LINE;
	return { present: false, workspace, name, kind, parent, opensWith };
}

/** Serves `Workspace`'s sources: its line and its children, each following the World the store contributes. */
function serveSources(host: FacetHost<P4Principal>): void {
	host.serve(PiWorkspace, (_params, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			pi: self.follow<WorkspaceId>((_observer, ctx) =>
				// Fixed for the store's life: nothing is ever told after.
				attachToWorld(handles, async (handle) => ({ value: handle.pi(), detach: () => {} }), ctx),
			) as Watchable<WorkspaceId>,
		};
	});
	host.serve(WorkspaceLineInfo, ({ workspace }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		return {
			line: self.follow<LineInfo | null>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.line(workspace, observer, ctx), ctx),
			) as Watchable<LineInfo | null>,
		};
	});
	host.serve(ChildRows, ({ workspace, callerKey: caller }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		// Whose eyes: the person, the session's agent, or the server (`ChildrenViewer`).
		const viewer = callerOfKey(caller);
		/** The attachment now: what the windows project through. */
		let hold: ViewHold | undefined;
		return {
			rows: self.ordered(
				async (observer: OrderedValueObserver<Ref>, ctx) => {
					const attached = await attachToWorld(
						handles,
						(handle) => handle.children({ workspace, viewer }, observer, ctx),
						ctx,
					);
					hold = attached;
					return {
						value: attached.value,
						detach: () => {
							attached.detach();
							if (hold === attached) hold = undefined;
						},
					};
				},
				// Chord projects only while an attachment stands: the hold it resolved with. A children view holds lines.
				{ project: (ref: Ref) => hold!.projectChild(ref as WorkspaceLine) },
			),
		};
	});
}

/** Whether `thing` lives in `workspace` (its place's key). */
async function livesHere(
	store: Reference<typeof ThingsStore>,
	workspace: WorkspaceId,
	thing: ThingId,
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	return (await store.places.one.page({ workspace, thing }, 1, ctx)).items.length > 0;
}

/** The refusal of a thing that doesn't live in `workspace`. */
function notHere(thing: ThingId, workspace: WorkspaceId) {
	return invalid("args", `things: ${thing} does not live in ${workspace}`, {
		message: messages.message("notHere"),
	});
}
