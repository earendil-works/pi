// Workspaces (target §8): every workspace is held through one contract, `Workspace` (params `{ workspace }`), served by
// the things layer with one admission; a session, a project and the coding app differ only in their workspace kind
// (`defineWorkspace`: `leaf`, `agent`, `make`, `input`, `showsThings`, `views`, `summary`), its hooks
// (`workspaceServer`) and its look (`workspacePage`). A workspace is no thing: its own line in `pi.things.workspaces`
// holds its kind, name, what it opens with, whether it is Private, and its maker beside its place in the tree. Roles
// decide (target §11): a party with a rung at a workspace is present there and below, and the contract's ticks name the
// lowest rung that has them, the same table for every workspace kind (a workspace kind declares no ticks and no rungs):
// Move (moving and removing things, archiving, moving and removing workspaces below) and Rename at Editor, Hide at
// Editor for people and Admin for agents, Share at Admin. A workspace on a path to where the caller is present, where
// they aren't present themselves, is held inert: `info` without facts, `children` toward their presence, nothing else
// (target §8, "Inert ancestors"). Two ticks are internal, granted by the admission, never by rung (decision 173):
// `present`, which gives `makes`, to everyone present (an inert holder has no `makes`), and `make`, which gives
// `makeThing` and `makeWorkspace`, while `makes` offers anything (each kind's `make` decides). Changed in place at
// version 1 (the roles build starts from fresh data). The things plugin declares its two workspace kinds itself,
// `pi.things.pi`, the root, and `pi.things.plain`.

import {
	arr,
	bool,
	EpochMs,
	GroupId,
	int,
	KindName,
	listOf,
	lit,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type Schema,
	Server,
	type Static,
	str,
	type TableItem,
	ThingId,
	ticksOf,
	union,
	unknown,
	type ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ATTENTION, OpensWith, Party, RowSummary, THINGS_PLUGIN, WORKSPACE_KIND } from "./contract.ts";
import { reachesOf } from "./interface.ts";
import { type KindInfo, kindOf, type Make, type MakeDeclaration, makeOf } from "./kind.ts";
import { ChildRow, InviteUses } from "./lists.ts";
import { Makes } from "./makes.ts";
import { messages } from "./messages.ts";
import { MovedUses, MoveReport } from "./moves.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { ADMIN_REACH, admin, editor, Role, Rung } from "./rungs.ts";
import type { SummaryDeclaration } from "./summary.ts";

/**
 * A workspace as its holder sees it, by how they stand there. Present: its id, name and workspace kind; its parent's id
 * (`null` for Pi; its name comes from its own hold or row); what it opens with ("Opens with": a view or an app, holding
 * below; `null`: none); whether it is Private (rows from above stop here, an Admin row passes); whether things from
 * above show here by default; and its row's facts (when it was last touched, what it asks of its viewers, its summary).
 * Inert (on a path to where they are present, not present here): its id, name, kind, parent and what it opens with (an
 * app named on an inert ancestor draws the page for a guest below it).
 */
export const WorkspaceInfo = union([
	obj({
		present: lit(true),
		workspace: WorkspaceId,
		name: str(),
		kind: KindName,
		parent: union([WorkspaceId, nul()]),
		opensWith: OpensWith,
		private: bool(),
		showsThings: bool(),
		touchedAt: EpochMs,
		attention: oneOf(...ATTENTION),
		summary: RowSummary,
	}),
	obj({
		present: lit(false),
		workspace: WorkspaceId,
		name: str(),
		kind: KindName,
		parent: union([WorkspaceId, nul()]),
		opensWith: OpensWith,
	}),
]);

/** A workspace as its holder sees it (see `WorkspaceInfo`). */
export type WorkspaceInfo = Static<typeof WorkspaceInfo>;

/** A minute, in ms: the shortest an invite is valid (a link is sent before it is used). */
const MINUTE = 60_000;

/** A day, in ms: an invite is valid at most 90 of them (the wire's bound: a link is not a standing door). */
const DAY = 24 * 60 * MINUTE;

/** The most characters a name people give a thing, a workspace, a person or a group has (the wire's bound). */
export const NAME_MAX = 200;

/** A name people give a thing or a workspace: 1 to `NAME_MAX` characters. */
const Name = str({ min: 1, max: NAME_MAX });

/** A make's request over the wire: the kind (a thing kind, or a workspace kind), the name, its input. */
const MakeArgs = obj({ kind: KindName, name: Name, input: unknown() });

/**
 * A thing a new workspace starts with (`makeWorkspace`'s `things`): made in the workspace's own commit, each checked
 * against what the caller may make in the new workspace, as its maker (Admin there).
 */
export const StarterThing = obj({ kind: KindName, name: Name, input: unknown() });

/** A thing a new workspace starts with (see `StarterThing`). */
export type StarterThing = Static<typeof StarterThing>;

/**
 * A workspace, held by anyone present there (target §8, §11): its info, what the caller may make here, the workspaces
 * right below (`children`: whole and live, followed only while watched: watching it is expanding the node), and every
 * change one of its ticks gives; held inert on a path to where they are present (`info` without facts, `children`
 * toward their presence). `workspace` `""` holds Pi, whatever its id (`useWorkspace(PI_WORKSPACE)`). Method names
 * differ from tick names (decision 173): Move gives `removeThing`, `moveThing` (things), `archiveWorkspace`,
 * `removeWorkspace`, `moveWorkspace` and `moveReport` (a workspace right below); Rename `setName` and `setOpensWith`
 * (the workspace itself), `renameThing` and `setView` (things here); Hide `hideThing` and `setShowsThings`; Share the
 * people calls (`setRole`, `unsetRole`, `setPrivate`, `invite`, `revokeInvite`, `makeGroup`; whom to give a role is
 * `PickerList`'s); the internal tick `make` gives `makeThing` and `makeWorkspace`.
 */
export const Workspace = thingsPlugin.remote("workspace", {
	version: 1,
	// `""` is Pi, resolved on the server: a page starts a reader's tree at `useWorkspace(PI_WORKSPACE)` without naming
	// Pi's id (a param can't be optional: Chord's params are required scalars).
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// The workspace the hold names: itself, or Pi's id for `""`, resolved by the admission for the object.
	admission: obj({ workspace: WorkspaceId }),
	state: { info: WorkspaceInfo, makes: Makes, children: listOf(ChildRow) },
	methods: {
		/**
		 * Makes a thing of thing kind `kind` living here, as the caller: only a kind `makes` offers at the make's commit;
		 * `input` checked against the kind's schema on the server. The maker is Admin of it. Answers its id.
		 */
		makeThing: method(MakeArgs, obj({ thing: ThingId })),
		/**
		 * Makes a workspace of workspace kind `kind` right below here, as the caller: only a kind `makes` offers at the
		 * make's commit; `input` checked against the kind's schema on the server; `things` made in it in the same commit,
		 * each one the caller may make there as its maker (Admin). Answers its id.
		 */
		makeWorkspace: method(
			obj({ kind: KindName, name: Name, input: unknown(), things: opt(arr(StarterThing)) }),
			obj({ workspace: WorkspaceId }),
		),
		/** Removes `thing`, living here: removing is deleting (its kind's `deleted` runs); a fixed one stays. */
		removeThing: method(obj({ thing: ThingId })),
		/**
		 * Moves `thing` from workspace `from`, where it lives, to here in one commit. Checked in the commit: Move here and
		 * at `from`, the caller let in on the thing at `from`, not hidden on the way, not fixed, one of an `override`
		 * kind per workspace.
		 */
		moveThing: method(obj({ thing: ThingId, from: WorkspaceId })),
		/**
		 * Archives `workspace`, right below, with everything in it (it is unreadable until restored), or restores
		 * `workspace`, archived below with every workspace between it and here (target §8, "Archived workspaces").
		 */
		archiveWorkspace: method(obj({ workspace: WorkspaceId, archived: bool() }), obj({ archived: bool() })),
		/** Removes `workspace`, right below (archived or not), with everything in it (target §8). */
		removeWorkspace: method(obj({ workspace: WorkspaceId })),
		/**
		 * Moves `workspace`, a live workspace right below, with everything in it to right below `to` in one commit
		 * (target §8): Move here and in `to`; `to` live, holding workspaces, not it nor below it. The uses of groups
		 * managed by a workspace it leaves, at or below it, go with the move; answers how many.
		 */
		moveWorkspace: method(obj({ workspace: WorkspaceId, to: WorkspaceId }), MovedUses),
		/**
		 * What moving `workspace`, right below, to right below `to` would take from it (`MoveReport`), under the same
		 * check as `moveWorkspace`; nothing written.
		 */
		moveReport: method(obj({ workspace: WorkspaceId, to: WorkspaceId }), MoveReport),
		/** Renames this workspace (its own name: Rename here). */
		setName: method(obj({ name: Name })),
		/** What this workspace opens with: a view or an app, holding below; `null` clears it. */
		setOpensWith: method(obj({ opensWith: OpensWith })),
		/** Renames `thing`, living here. */
		renameThing: method(obj({ thing: ThingId, name: Name })),
		/** Sets the view `thing`, living here, opens with ("Opens with"); `null` clears it. */
		setView: method(obj({ thing: ThingId, view: union([str<ViewId>({ max: 256 }), nul()]) })),
		/**
		 * Hides or shows one thing from above here (and below), never a thing living here; hiding (`shown: false`) one of
		 * an `override` kind hides every one of its kind from above here, but one shown here by its own switch (none
		 * falls back to one further up).
		 */
		hideThing: method(obj({ thing: ThingId, shown: bool() })),
		/**
		 * The default for things from above here: shown, or all hidden (override kinds' too: the place has only what it
		 * makes) until switched.
		 */
		setShowsThings: method(obj({ shown: bool() })),
		/**
		 * Sets `party`'s row here, or on `thing` (living or coming down here: Admin on it too): `role` a rung, or `none`
		 * (Remove from here); `extras` plugin roles. One row per party and place or thing, replaced. Refused: a party
		 * the caller's pickers don't offer, a workspace-managed group outside its subtree, the owner's row at Pi. A row
		 * for a session's agents outside their session makes that session Private in the same commit.
		 */
		setRole: method(obj({ party: Party, role: Role, extras: opt(arr(str({ max: 200 }))), thing: opt(ThingId) })),
		/** Removes `party`'s row here, or on `thing` ("Use inherited"). */
		unsetRole: method(obj({ party: Party, thing: opt(ThingId) })),
		/** Private: rows from above stop here (an Admin row from above passes). */
		setPrivate: method(obj({ private: bool() })),
		/**
		 * An invite link (target §10) to here or to `target`'s thing (Admin on it too), giving `role`, for `uses` (1 when
		 * left out), valid `expires` ms (7 days when left out), joining `group` too; `note` the inviter's ("for Leo"),
		 * offered to the newcomer, who names themself. Answers its path, the secret only in the fragment (kept hashed),
		 * and its id. Checked in the write: the group's manager check passed by the caller, and a group a workspace
		 * manages used only at or below it.
		 */
		invite: method(
			obj({
				target: opt(obj({ thing: ThingId })),
				role: Rung,
				uses: opt(InviteUses),
				expires: opt(int({ min: MINUTE, max: 90 * DAY })),
				note: opt(Name),
				group: opt(GroupId),
			}),
			obj({ url: str(), invite: str<InviteId>() }),
		),
		/**
		 * What a newcomer coming in by an invite like this (here or to `target`'s thing, giving `role`, joining `group`)
		 * would get on each thing here the caller is let in on: the people ticks per thing, by the World's own rules
		 * (Share's invite preview); and, apart, the things implementing `agentsOn` this place's own agents (a session's)
		 * work on now (a tick there), the same whatever the link, so a page asks for them once. Checked as `invite` is;
		 * nothing written.
		 */
		invitePreview: method(
			obj({ target: opt(obj({ thing: ThingId })), role: Rung, group: opt(GroupId), agentsOn: opt(KindName) }),
			obj({
				things: arr(obj({ thing: ThingId, ticks: arr(str()) })),
				agents: arr(ThingId),
			}),
		),
		/**
		 * Ends invite link `invite`, made here, at once (a newcomer mid-sign-in included); `removePeople` also unsets the
		 * rows it wrote (the people stay persons).
		 */
		revokeInvite: method(obj({ invite: str<InviteId>(), removePeople: bool() })),
		/** Makes a group this workspace manages; answers its id (no row: Share gives it one). */
		makeGroup: method(obj({ name: Name }), GroupId),
	},
	ticks: {
		present: { label: messages.message("tickPresent"), gives: ["makes"] },
		make: { label: messages.message("tickMake"), gives: ["makeThing", "makeWorkspace"] },
		move: {
			label: messages.message("tickMove"),
			gives: ["removeThing", "moveThing", "archiveWorkspace", "removeWorkspace", "moveWorkspace", "moveReport"],
		},
		rename: { label: messages.message("tickRename"), gives: ["setName", "setOpensWith", "renameThing", "setView"] },
		hide: { label: messages.message("tickHide"), gives: ["hideThing", "setShowsThings"] },
		share: {
			label: messages.message("tickShare"),
			gives: ["setRole", "unsetRole", "setPrivate", "invite", "invitePreview", "revokeInvite", "makeGroup"],
		},
	},
});

/**
 * The workspace's internal ticks (decision 173): granted by the admission (`present` to everyone present, `make` while
 * `makes` offers anything), never by rung.
 */
const INTERNAL_TICKS: ReadonlySet<string> = new Set(["present", "make"]);

/** Whether `tick` is one of the workspace's internal ticks (see `INTERNAL_TICKS`): granted by the admission. */
export function isInternalTick(tick: string): boolean {
	return INTERNAL_TICKS.has(tick);
}

/** What a workspace kind declares (target §8): its one input `I`, its views' ids `W`. */
export type WorkspaceDeclaration<I extends Schema = Schema, W extends readonly ViewId[] = readonly ViewId[]> = {
	/** `true`: it holds things and people, never workspaces (a session). */
	readonly leaf: boolean;
	/**
	 * `true`: it has a session's agents (the session workspace kind): the things layer writes their row
	 * `(S, agent:S, Editor)` in the make's commit.
	 */
	readonly agent?: boolean;
	/** Who may make one (left out: only its plugin's server code; target §8). */
	readonly make?: MakeDeclaration;
	/** The make step's input, its one schema: `making` resolves what it needs inside itself, and nothing is stored. */
	readonly input: I;
	/** Whether things from above show at first (`true` when left out). */
	readonly showsThings?: boolean;
	/**
	 * The ids of its own views, in order (the first is its default; an all-workspace view named by id counts as one):
	 * what its `workspacePage` registers, exactly (target §8). None when left out.
	 */
	readonly views?: W;
	/** Its rows' summary (`defineSummary`, target §14): a session's, shown to anyone who sees it. */
	readonly summary?: SummaryDeclaration;
};

/**
 * A workspace kind as the things layer reads it from the plugin that registered it: its name and declaration, `make`
 * as the things layer reads it (`for` filled in).
 */
export type WorkspaceKindInfo = Omit<WorkspaceDeclaration, "make"> & {
	readonly name: KindName;
	readonly make: Make | undefined;
};

/**
 * A workspace kind (target §8): its name and its data; its input `I` rides on it in the types (what its `making` gets,
 * what its make step hands over).
 */
export type WorkspaceKind<I = unknown, W extends readonly ViewId[] = readonly ViewId[]> = {
	readonly name: KindName;
	readonly info: WorkspaceKindInfo;
	/** The input's type (type only: absent at runtime). */
	readonly "~input"?: I;
	/** Its view ids, in order (type only: `info.views` at runtime), which type its `workspacePage`. */
	readonly "~views"?: W;
};

/**
 * Declares workspace kind `name` (`<plugin>.<name>`, target §8): whether it is a leaf (a session), has a session's
 * agents, who may make one, its make input, whether things from above show at first, its own views' ids and its rows'
 * summary. Data only; its hooks come with `workspaceServer`, its look with `workspacePage`.
 */
export function defineWorkspace<const I extends Schema, const W extends readonly ViewId[] = readonly []>(
	name: string,
	declaration: WorkspaceDeclaration<I, W>,
): WorkspaceKind<Static<I>, W> {
	// A workspace kind's name is made here.
	const kind = name as KindName;
	return { name: kind, info: { ...declaration, name: kind, make: makeOf(declaration.make, name) } };
}

/**
 * The `Workspace` contract as a kind of the things layer (`pi.things.workspace`): whom each tick is for (all: a setup
 * agent holds them as a person does) and the lowest rung that has it, read through the one rung table as any kind's
 * (target §8, ERNDL-1534). The internal ticks are granted by the admission, never by rung (left at Admin's here and
 * taken out of every answer). No thing is of it, and nobody makes one: workspaces are made by their workspace kinds.
 */
const WORKSPACE_INFO: Omit<KindInfo, "table"> = {
	name: WORKSPACE_KIND,
	contract: Workspace,
	for: Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, "all" as const])),
	atLeast: {
		...Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, ADMIN_REACH])),
		...reachesOf(WORKSPACE_KIND, {
			move: editor,
			rename: editor,
			hide: { people: editor, agents: admin },
			share: admin,
		}),
	},
	roles: [],
	make: undefined,
	override: false,
	onePerPlace: false,
	input: obj({}),
	seed: undefined,
	views: [],
	interface: undefined,
	summary: undefined,
	versions: [{ contract: Workspace, implements: undefined, changes: new Set() }],
};

/** The `Workspace` contract as a kind (see `WORKSPACE_INFO`), checked as a kind's declaration is. */
export const WorkspaceContractKind = kindOf<typeof Workspace, Record<never, never>>(Workspace, WORKSPACE_INFO);

/**
 * The `Workspace` contract's entry where the World and the tick writes look kinds up (`store.ts`): beside the
 * registered kinds, never in `ThingKinds` (a workspace is no thing; nobody makes one of it), the things plugin's.
 */
export const WORKSPACE_ITEM: TableItem<KindInfo> = { value: WorkspaceContractKind.info, plugin: THINGS_PLUGIN };

/** Pi, the root (target §8): made by the things store at its first start, never made otherwise. */
export const Pi = thingsPlugin.workspace("pi", {
	leaf: false,
	input: obj({}),
});

/**
 * A plain workspace (a project, Family): holds things, people and workspaces; made by Editors, Private when its make
 * asks (`private`: people from above never see it; its maker is Admin there, so it is theirs alone until they share it).
 */
export const Plain = thingsPlugin.workspace("plain", {
	leaf: false,
	make: { atLeast: editor },
	input: obj({ private: opt(bool()) }),
});
