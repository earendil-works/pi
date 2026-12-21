// The `Workspace` object (target §8): what a page or an agent holds of a workspace, one per workspace and caller,
// admitted by the caller's answer on the workspace (their role there: target §11): anyone present (a role there) is let
// in with the internal `present` and the `Workspace` ticks their rung has, and sees its info, what they may make there
// and the workspaces right below (`children`, a whole list followed only while watched), and its row's facts
// (`activity`, followed only while watched); one on a path to where they are present, not present here, is let in inert
// (no tick: `info`, `children` toward their presence, nothing else; target §8, "Inert ancestors"), anyone else denied
// (no existence oracle); each tick they hold grants its members (Request: `raise` for people; Move: `removeThing`,
// `moveThing`, `archiveWorkspace`, `removeWorkspace`, `moveWorkspace`; Rename: `setName`, `setOpensWith`,
// `renameThing`, `setView`; Hide: `hideThing`, `setShowsThings`; Share: `roles` (the plugin roles offered here),
// `setRole`, `unsetRole`, `setPrivate`, `invite`, `inviteLink`, `revokeInvite`, `makeGroup`, `removeGroup`), and the internal tick
// `make` (`makeThing`, `makeWorkspace`) is granted while `makes` offers anything (decision 173). Every change is one
// write of the things store; a role a person or an agent sets is by hand (source `manual`, no one's to take back) and
// records who set it (`by`), the server's the things layer's; a make keeps who did it as history.
// What the design checks at the commit (a make's kind, a move's two ends, an archive's Move, Share for a role) is
// checked in the write's own operation. An archived workspace is held by nobody: its line is no workspace of the
// World's until restored (target §8).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	type FacetHost,
	type FollowAttachment,
	INVITE_PATH,
	NO_TIME,
	nul,
	type OrderedValueObserver,
	type PiRoamPrincipal,
	type TickName,
	union,
	type Watchable,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { DENIED } from "./admission.ts";
import type { WorkspaceLine } from "./caches.ts";
import { actorOfPrincipal, callerOfKey, callerOfPrincipal, SERVER, sourceOfPrincipal } from "./callers.ts";
import {
	AccessHandles,
	attachToWorld,
	Gives,
	heldIdOf,
	OnPath,
	PiWorkspace,
	type PublicAddress,
	PublicAddresses,
	ThingsStore,
} from "./contract.server.ts";
import { NO_KIND } from "./contract.ts";
import { LineInfo } from "./line-infos.ts";
import { ChildRowOrder } from "./lists.ts";
import type { Makes } from "./makes.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { OfferedRoles } from "./plugin-roles.ts";
import { NO_VIEW } from "./tables.ts";
import { Workspace, WorkspaceActivity, type WorkspaceInfo } from "./workspace.ts";
import type { Ref } from "./world-view.ts";
import type { ViewHold } from "./world-views.ts";

/** What a holder of `Workspace` is admitted with: the workspace ticks granted (none: inert), the workspace's id. */
type WorkspaceAdmitted = { readonly granted: TickName<typeof Workspace>[]; readonly workspace: WorkspaceId };

/**
 * A workspace's line as `Workspace` follows it, from the World's line cache (`line-infos.ts`): what `info` shows of it,
 * and its row's facts (`activity`). One object per workspace, shared by its holders; both parts attach to the World
 * with the object (a `self.follow` source attaches at activation), but `activity` reaches a `Workspace` object only
 * while its own `activity` is followed.
 */
const WorkspaceLineInfo = thingsPlugin.local("workspace-line", {
	// 2: the row's facts leave `line` for `activity`.
	version: 2,
	params: { workspace: WorkspaceId },
	members: { line: union([LineInfo, nul()]), activity: whileFollowed(union([WorkspaceActivity, nul()])) },
});

/**
 * The plugin roles a workspace offers (`Workspace.roles`, `AccessRules.rolesAt`): the World's value for it, one object
 * per workspace, shared by its Share holders, live as what is available there or the kinds change.
 */
const PlaceRoles = thingsPlugin.local("place-roles", {
	version: 1,
	params: { workspace: WorkspaceId },
	members: { roles: OfferedRoles },
});

/**
 * The workspaces right below one as one caller sees them (`Workspace.children`): the World's children view of that
 * workspace and viewer, its rows the cached lines projected for the caller (present or inert).
 */
const ChildRows = thingsPlugin.local("child-rows", {
	// 2: a row's `leaf`. 3: a present row's own access. 4: its `elevated`.
	version: 4,
	params: { workspace: WorkspaceId, callerKey: CallerKey },
	members: { rows: ChildRowOrder },
});

/** Serves `Workspace` on `host`, and its sources. */
export function serveWorkspace(host: FacetHost<PiRoamPrincipal>): void {
	serveSources(host);
	host.serve(
		Workspace,
		({ workspace: named }, principal, { granted, workspace }, self) => {
			const key = callerKey(principal);
			const lines = self.get(WorkspaceLineInfo, { workspace });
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
			const addresses = self.registry(PublicAddresses);
			return {
				// Inert (no `present` granted: Chord exposes no `makes` and no method), the line's id, name, kind and parent.
				info: granted.has("present")
					? self.derive([lines.line], ([info]) => presentInfo(workspace, info))
					: self.derive([lines.line], ([info]) => inertInfo(workspace, info)),
				children,
				// Given by `present`: built only for a present holder.
				makes: () => self.derive([own], ([answer]) => answer?.makes ?? NOTHING),
				// Given by `present`, and followed: it runs, and crosses the link, only while a holder reads it.
				activity: () => self.derive([lines.activity], ([facts]) => facts ?? NO_ACTIVITY),
				// Given by `share`: built only for a Share holder.
				roles: () => self.get(PlaceRoles, { workspace }).roles,
				raise: (args, ctx) => store.raise({ ...args, workspace, caller, by: actor }, ctx),
				makeThing: async ({ kind, name, input }, ctx) => ({
					thing: await store.make({ kind, workspace, name, input, by: actor, caller }, ctx),
				}),
				makeWorkspace: async ({ kind, name, input }, ctx) => ({
					workspace: await store.makeWorkspace({ kind, workspace, name, input, by: actor, caller }, ctx),
				}),
				removeThing: ({ thing }, ctx) => store.remove({ workspace, thing, caller }, ctx),
				moveThing: ({ thing, from }, ctx) => store.move({ workspace, from, thing, caller }, ctx),
				archiveWorkspace: ({ workspace: below, archived }, ctx) =>
					store.setArchived({ parent: workspace, workspace: below, archived, caller }, ctx),
				removeWorkspace: async ({ workspace: below }, ctx) => {
					// Archived or not: its line on disk names this workspace its parent, checked at the write's turn.
					await store.removeWorkspace({ parent: workspace, workspace: below, caller }, ctx);
					return null;
				},
				moveWorkspace: ({ workspace: below, to }, ctx) =>
					store.moveWorkspace({ parent: workspace, workspace: below, to, caller }, ctx),
				setName: ({ name }, ctx) => store.renameWorkspace({ workspace, name, caller }, ctx),
				setOpensWith: ({ opensWith }, ctx) => store.setOpensWith({ workspace, opensWith, caller }, ctx),
				// Each checked at the write's turn: the tick here for the caller, then what the write needs (the thing living
				// here; for a switch, the thing coming down from above).
				renameThing: ({ thing, name }, ctx) => store.rename({ thing, name, from: { workspace, caller } }, ctx),
				setView: ({ thing, view }, ctx) =>
					store.setView({ thing, view: view ?? NO_VIEW, from: { workspace, caller } }, ctx),
				hideThing: ({ thing, shown }, ctx) =>
					store.setSwitch({ workspace, item: { kind: "thing", thing }, shown, caller }, ctx),
				setShowsThings: ({ shown }, ctx) => store.setDefaults({ workspace, showsThings: shown, caller }, ctx),
				setRole: ({ party, role, thing }, ctx) =>
					store.setRung(
						{ workspace, ...(thing === undefined ? {} : { thing }), party, role, source, by: actor, caller },
						ctx,
					),
				setRoleExtra: ({ party, extra, on, thing }, ctx) =>
					store.setRoleExtra(
						{ workspace, ...(thing === undefined ? {} : { thing }), party, extra, on, source, by: actor, caller },
						ctx,
					),
				unsetRole: ({ party, thing }, ctx) =>
					store.unsetRole({ workspace, ...(thing === undefined ? {} : { thing }), party, caller }, ctx),
				takeBack: ({ party }, ctx) => store.takeBack({ workspace, party, caller }, ctx),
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
					return { url: inviteUrl(made.link, addresses.value), invite: made.invite as InviteId };
				},
				inviteLink: async ({ invite }, ctx) => {
					const link = await store.inviteLink({ workspace, invite, caller }, ctx);
					return link === null ? null : { url: inviteUrl(link, addresses.value) };
				},
				revokeInvite: ({ invite, removePeople }, ctx) =>
					store.revokeInvite({ workspace, invite, removePeople, caller }, ctx),
				makeGroup: ({ name }, ctx) => store.makeWorkspaceGroup({ workspace, name, caller }, ctx),
				removeGroup: ({ group }, ctx) => store.removeGroup({ workspace, group, caller }, ctx),
			};
		},
		{ admit: admitWorkspace },
	);
}

/**
 * Invite link `link`'s address at the Pi's best public address (`PublicAddresses`): a relay's join address, the token
 * in the path (a link through a sign-in keeps a path and loses a fragment); a host name's invite address, the token
 * after `#`; with none, the base's invite address relative, which the page completes with its origin.
 */
function inviteUrl(link: string, addresses: readonly PublicAddress[]): string {
	const [best] = addresses;
	if (best === undefined) return `${INVITE_PATH}#${link}`;
	return best.kind === "relay" ? `${best.joinUrl}/${link}` : `${best.origin}${INVITE_PATH}#${link}`;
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
	principal: PiRoamPrincipal,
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

/** No line to show (a workspace gone meanwhile: its holders are denied in the same commit). */
const NO_LINE = { name: "", kind: NO_KIND, parent: null, opensWith: null } as const;

/**
 * A workspace's info as a present holder sees it: its line (its parent's id, its Opens with, whether it is Private, its
 * default for things from above).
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
	};
}

/** No row facts to show (a workspace gone meanwhile: its holders are denied in the same commit). */
const NO_ACTIVITY: WorkspaceActivity = { touchedAt: NO_TIME, attention: "none", summary: null };

/** A workspace's info as an inert holder sees it: its id, name, kind, parent's id and what it opens with. */
function inertInfo(workspace: WorkspaceId, line: LineInfo | null): WorkspaceInfo {
	const { name, kind, parent, opensWith } = line ?? NO_LINE;
	return { present: false, workspace, name, kind, parent, opensWith };
}

/** Serves `Workspace`'s sources: its line and its children, each following the World the store contributes. */
function serveSources(host: FacetHost<PiRoamPrincipal>): void {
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
			activity: self.follow<WorkspaceActivity | null>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.activity(workspace, observer, ctx), ctx),
			) as Watchable<WorkspaceActivity | null>,
		};
	});
	host.serve(PlaceRoles, ({ workspace }, self) => {
		const handles = self.registry(AccessHandles);
		// A store object that ended ends the attachment: the next store's handle attaches again.
		self.retryOn(handles);
		const source = { kind: "roles", workspace, asker: SERVER } as const;
		return {
			roles: self.follow<OfferedRoles>((observer, ctx) =>
				attachToWorld(
					handles,
					async (handle) => (await handle.value(source, observer, ctx)) as FollowAttachment<OfferedRoles>,
					ctx,
				),
			) as Watchable<OfferedRoles>,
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
