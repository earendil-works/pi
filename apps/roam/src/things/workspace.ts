// Workspaces (target §8): every workspace is held through one contract, `Workspace` (params `{ workspace }`), served by
// the things layer with one admission; a session, a project and the coding app differ only in their workspace kind
// (`defineWorkspace`: `leaf`, `agent`, `make`, `input`, `showsThings`, `summary`), its hooks
// (`workspaceServer`) and its look (`workspacePage`). A workspace is no thing: its own line in `pi.things.workspaces`
// holds its kind, name, what it opens with, whether it is Private, and its maker beside its place in the tree. Roles
// decide (target §11): a party with a rung at a workspace is present there and below, and the contract's ticks name the
// lowest rung that has them, the same table for every workspace kind (a workspace kind declares no ticks and no rungs):
// Request at Participant for people, Move (moving and removing things, archiving, moving and removing workspaces below)
// and Rename at Editor, Hide at Editor for people and Admin for agents, Share at Admin. A workspace on a path to where
// the caller is present, where they aren't present themselves, is held inert: `info`, `children` toward their presence,
// nothing else (target §8, "Inert ancestors"). Its row's facts (when last touched, what it asks of its viewers, its
// summary) are `activity`, apart from `info` and followed only while read: a turn changes them, so only what draws them
// reads them.
// Two ticks are internal, granted by the admission, never by rung (decision 173): `present`, which gives `makes` and
// `activity`, to everyone present (an inert holder has neither), and `make`, which gives `makeThing` and
// `makeWorkspace`, while `makes` offers anything (each kind's `make` decides). The things layer declares one workspace
// kind itself, `pi.things.pi`, the root; every other workspace kind is a plugin's (target §8,
// "The built-in workspace kinds").

import {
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
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { ATTENTION, OpensWith, Party, RowSummary, THINGS_PLUGIN, WORKSPACE_KIND } from "./contract.ts";
import { reachesOf } from "./interface.ts";
import { type KindInfo, kindOf, type Make, type MakeDeclaration, makeOf } from "./kind.ts";
import { ChildRow, InviteUses } from "./lists.ts";
import { Makes } from "./makes.ts";
import { messages } from "./messages.ts";
import { MovedUses } from "./moves.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";
import { OfferedRoles } from "./plugin-roles.ts";
import { RaisedRequest, RequestFields } from "./request-contract.ts";
import { ADMIN_REACH, admin, editor, participant, Role, Rung } from "./rungs.ts";
import type { SummaryDeclaration } from "./summary.ts";

/**
 * A workspace as its holder sees it, by how they stand there. Present: its id, name and workspace kind; its parent's id
 * (`null` for Pi; its name comes from its own hold or row); what it opens with ("Opens with": a view or an app, holding
 * below; `null`: none); whether it is Private (rows from above stop here, an Admin row passes); and whether things from
 * above show here by default. Inert (on a path to where they are present, not present here): its id, name, kind,
 * parent and what it opens with (an app named on an inert ancestor draws the page for a guest below it). Its row's facts
 * are `WorkspaceActivity`.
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

/**
 * A workspace's row facts, for a present holder (target §14): when it was last touched, what it asks of its viewers and
 * its summary in its kind's summary in use.
 */
export const WorkspaceActivity = obj({ touchedAt: EpochMs, attention: oneOf(...ATTENTION), summary: RowSummary });

/** A workspace's row facts (see `WorkspaceActivity`). */
export type WorkspaceActivity = Static<typeof WorkspaceActivity>;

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

/** How long an invite link stays valid, in ms: a minute to 90 days (`Workspace.invite`'s `expires`). */
export const InviteExpires = int({ min: MINUTE, max: 90 * DAY });

/**
 * A workspace, held by anyone present there (target §8, §11): its info, what the caller may make here, the workspaces
 * right below (`children`: whole and live, followed only while watched: watching it is expanding the node), its row's
 * facts (`activity`, followed only while watched: a turn changes them, and no reader of `info` gets them), and every
 * change one of its ticks gives; held inert on a path to where they are present (`info`, `children` toward their
 * presence). `workspace` `""` holds Pi, whatever its id (`useWorkspace(PI_WORKSPACE)`). Method names differ from tick
 * names (decision 173): Request gives `raise` to people; Move gives `removeThing`, `moveThing` (things),
 * `archiveWorkspace`, `removeWorkspace` and `moveWorkspace` (a workspace right below; what a move would take is
 * `MovePreview`'s); Rename `setName` and `setOpensWith` (the workspace itself), `renameThing` and `setView` (things
 * here); Hide `hideThing` and `setShowsThings`; Share the plugin roles offered here (`roles`) and the people calls
 * (`setRole`, `setRoleExtra`, `unsetRole`, `takeBack`, `setPrivate`, `invite`, `inviteLink`, `revokeInvite`,
 * `makeGroup`, `removeGroup`; whom to give a role is `PickerList`'s); the internal tick `make` gives `makeThing` and
 * `makeWorkspace`.
 */
export const Workspace = thingsPlugin.remote("workspace", {
	// 2: `makeWorkspace` takes no starter things. 3: `removeGroup`. 4: the row facts leave `info` for `activity`. 5: the
	// plugin roles offered here (`roles`, given by `share`), which `setRole` checks `extras` against; `moveReport` and
	// `invitePreview` leave for the objects `MovePreview` and `InvitePreview`, `InviteAgents`; a child row's `leaf`.
	// 6: people with Request may raise a request. 7: a present child row's own access (`RowAccess`). 8: `inviteLink`.
	// 9: `setRole` changes the rung only (no `extras`); `setRoleExtra` one plugin role. 10: `takeBack` (an elevation
	// here); a present child row's `elevated` (`RowAccess`).
	version: 10,
	// `""` is Pi, resolved on the server: a page starts a reader's tree at `useWorkspace(PI_WORKSPACE)` without naming
	// Pi's id (a param can't be optional: Chord's params are required scalars).
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// The workspace the hold names: itself, or Pi's id for `""`, resolved by the admission for the object.
	admission: obj({ workspace: WorkspaceId }),
	state: {
		info: WorkspaceInfo,
		makes: Makes,
		children: listOf(ChildRow),
		activity: whileFollowed(WorkspaceActivity),
		roles: OfferedRoles,
	},
	methods: {
		/** Raises a request here as the signed-in person, whose Request tick is checked again at the write's turn. */
		raise: method(obj(RequestFields), RaisedRequest),
		/**
		 * Makes a thing of thing kind `kind` living here, as the caller: only a kind `makes` offers at the make's commit;
		 * `input` checked against the kind's schema on the server. A person maker is Admin of it (a session's agents get
		 * no row on it). Answers its id.
		 */
		makeThing: method(MakeArgs, obj({ thing: ThingId })),
		/**
		 * Makes a workspace of workspace kind `kind` right below here, as the caller: only a kind `makes` offers at the
		 * make's commit; `input` checked against the kind's schema on the server. Answers its id.
		 */
		makeWorkspace: method(MakeArgs, obj({ workspace: WorkspaceId })),
		/** Removes `thing`, living here: removing is deleting (its kind's `deleted` runs); a fixed one stays. */
		removeThing: method(obj({ thing: ThingId })),
		/**
		 * Moves `thing` from workspace `from`, where it lives, to here in one commit. Checked in the commit: Move here and
		 * at `from`, Share's check on the thing at `from` (a move changes who gets it), not hidden on the way, not fixed,
		 * one of an `override` kind per workspace.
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
		 * (target §8): Move here and in `to` and Share in `workspace` (a move changes who gets it); `to` live, holding workspaces, not it nor below it. The uses of groups
		 * managed by a workspace it leaves, at or below it, go with the move; answers how many.
		 */
		moveWorkspace: method(obj({ workspace: WorkspaceId, to: WorkspaceId }), MovedUses),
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
		 * Sets `party`'s rung here, or on `thing` (living or coming down here: Admin on it too): `role` a rung, or `none`
		 * (Remove from here, its plugin roles with it). One row per party and place or thing; the plugin roles it adds are
		 * kept, applied on the row as stored in the commit: its own row's there, else those the party has there from
		 * elsewhere (an own row above, a group's) that `roles` offers its audience there. Refused: a party the caller's
		 * pickers don't offer, a workspace-managed group outside its subtree, the owner's row at Pi. A row for a
		 * session's agents outside their session makes that session Private in the same commit.
		 */
		setRole: method(obj({ party: Party, role: Role, thing: opt(ThingId) })),
		/**
		 * Adds plugin role `extra` to `party`'s row here, or on `thing` (`on`), or takes it off, keeping its rung and the
		 * other plugin roles (as `setRole` keeps them); a party with no row of its own there gets one with its role
		 * there; nothing is written for a role already as asked. Refused as `setRole`, and for a party with no role there
		 * (`noRoleThere`), or an `extra`, on or off, that `roles` doesn't offer the party's audience here (on `thing`: its
		 * kind's) and its row there doesn't hold already (`roleUnknown`).
		 */
		setRoleExtra: method(obj({ party: Party, extra: str({ max: 200 }), on: bool(), thing: opt(ThingId) })),
		/** Removes `party`'s row here, or on `thing` ("Use inherited"). */
		unsetRole: method(obj({ party: Party, thing: opt(ThingId) })),
		/**
		 * Takes back `party`'s elevation here (target §11, "Elevations"): only it goes, the party's role row here stays as
		 * it is; none here takes nothing. An elevated session's agents hold Share here by it, so they drop their own.
		 */
		takeBack: method(obj({ party: Party })),
		/** Private: rows from above stop here (an Admin row from above passes). */
		setPrivate: method(obj({ private: bool() })),
		/**
		 * An invite link (target §10) to here or to `target`'s thing (Admin on it too), giving `role`, for `uses` (1 when
		 * left out), valid `expires` ms (7 days when left out), joining `group` too; `note` the inviter's ("for Leo"),
		 * offered to the newcomer, who names themself. Answers its address at the Pi's best public address
		 * (`PublicAddresses`: a relay's join address, the token in its path; a host name's invite page, the token in the
		 * fragment; with none, the base's invite path relative, the token in the fragment), the secret kept hashed, and
		 * its id. Checked in the write: the group's manager check passed by the caller, and a group a workspace
		 * manages used only at or below it.
		 */
		invite: method(
			obj({
				target: opt(obj({ thing: ThingId })),
				role: Rung,
				uses: opt(InviteUses),
				expires: opt(InviteExpires),
				note: opt(Name),
				group: opt(GroupId),
			}),
			obj({ url: str(), invite: str<InviteId>() }),
		),
		/**
		 * Open invite link `invite`, made here, as its address again (as `invite` answered it); `null` for a link gone,
		 * expired, or made before links were kept to show again.
		 */
		inviteLink: method(obj({ invite: str<InviteId>() }), union([obj({ url: str() }), nul()])),
		/**
		 * Ends invite link `invite`, made here, at once (a newcomer mid-sign-in included); `removePeople` also unsets the
		 * rows it wrote and removes the persons it made whom nothing else keeps. A session's agents take its people only
		 * while its people are shown (`InviteLink`: open, or used up or expired), checked in the commit (`linkNotShown`).
		 */
		revokeInvite: method(obj({ invite: str<InviteId>(), removePeople: bool() })),
		/** Makes a group this workspace manages; answers its id (no row: Share gives it one). */
		makeGroup: method(obj({ name: Name }), GroupId),
		/**
		 * Removes group `group`, which the caller manages (Share at its managing workspace, or an owner for one the
		 * people manage), asked through any workspace where the caller has Share: its memberships, every role row
		 * naming it and the invite links joining it go with its row; its members stay persons, and every hold of it is
		 * denied. Here, not on `Group`: a removal ends every hold of the group, so a call over one could not answer.
		 */
		removeGroup: method(obj({ group: GroupId })),
	},
	ticks: {
		present: { label: messages.message("tickPresent"), gives: ["makes", "activity"] },
		request: { label: messages.message("tickRequest"), gives: ["raise"] },
		make: { label: messages.message("tickMake"), gives: ["makeThing", "makeWorkspace"] },
		move: {
			label: messages.message("tickMove"),
			gives: ["removeThing", "moveThing", "archiveWorkspace", "removeWorkspace", "moveWorkspace"],
		},
		rename: { label: messages.message("tickRename"), gives: ["setName", "setOpensWith", "renameThing", "setView"] },
		hide: { label: messages.message("tickHide"), gives: ["hideThing", "setShowsThings"] },
		share: {
			label: messages.message("tickShare"),
			gives: [
				"roles",
				"setRole",
				"setRoleExtra",
				"unsetRole",
				"takeBack",
				"setPrivate",
				"invite",
				"inviteLink",
				"revokeInvite",
				"makeGroup",
				"removeGroup",
			],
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

/** What a workspace kind declares (target §8): its one input `I`. */
export type WorkspaceDeclaration<I extends Schema = Schema> = {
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
export type WorkspaceKind<I = unknown> = {
	readonly name: KindName;
	readonly info: WorkspaceKindInfo;
	/** The input's type (type only: absent at runtime). */
	readonly "~input"?: I;
};

/**
 * Declares workspace kind `name` (`<plugin>.<name>`, target §8): whether it is a leaf (a session), has a session's
 * agents, who may make one, its make input, whether things from above show at first and its rows' summary. Data only; its hooks come with `workspaceServer`, its look with `workspacePage`.
 */
export function defineWorkspace<const I extends Schema>(
	name: string,
	declaration: WorkspaceDeclaration<I>,
): WorkspaceKind<Static<I>> {
	// A workspace kind's name is made here.
	const kind = name as KindName;
	return { name: kind, info: { ...declaration, name: kind, make: makeOf(declaration.make, name) } };
}

/**
 * The `Workspace` contract as a kind of the things layer (`pi.things.workspace`): whom each tick is for (Request for
 * people only) and the lowest rung that has it, read through the one rung table as any kind's (target §8, ERNDL-1534).
 * The internal ticks are granted by the admission, never by rung (left at Admin's here and taken out of every answer).
 * No thing is of it, and nobody makes one: workspaces are made by their workspace kinds.
 */
const WORKSPACE_INFO: Omit<KindInfo, "table"> = {
	name: WORKSPACE_KIND,
	contract: Workspace,
	for: Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, name === "request" ? "people" : "all"])),
	here: Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, false])),
	atLeast: {
		...Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, ADMIN_REACH])),
		...reachesOf(WORKSPACE_KIND, {
			request: participant,
			move: editor,
			rename: editor,
			hide: { people: editor, agents: admin },
			share: admin,
		}),
	},
	roles: [],
	make: undefined,
	placeAtLeast: undefined,
	override: false,
	appliesOnlyBelow: false,
	input: obj({}),
	seed: undefined,
	interface: undefined,
	summary: undefined,
	versions: [{ contract: Workspace, implements: undefined, changes: new Set() }],
};

/** The `Workspace` contract as a kind (see `WORKSPACE_INFO`), checked as a kind's declaration is. */
export const WorkspaceContractKind = kindOf<typeof Workspace, Record<never, never>>(Workspace, WORKSPACE_INFO);

/**
 * The `Workspace` contract's entry where the World and the tick writes look kinds up (`store.ts`): beside the
 * registered kinds, never in `ThingKinds` (a workspace is no thing; nobody makes one of it), the things layer's.
 */
export const WORKSPACE_ITEM: TableItem<KindInfo> = { value: WorkspaceContractKind.info, plugin: THINGS_PLUGIN };

/** Pi, the root (target §8): made by the things store at its first start, never made otherwise. */
export const Pi = thingsPlugin.workspace("pi", {
	leaf: false,
	input: obj({}),
});
