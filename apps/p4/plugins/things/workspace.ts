// Workspaces (target §8): every workspace is held through one contract, `Workspace` (params `{ workspace }`), served by
// the things layer with one admission (everyone present, with zero workspace ticks); a session, a project and the
// coding app differ only in their workspace kind (`defineWorkspace`: `leaf`, `agent`, `madeIn`, `makers`, `input`,
// `defaultTicks`, `showsPeople`, `showsThings`, `views`), its hooks (`workspaceServer`) and its look
// (`workspacePage`). A workspace is no thing: its own line in `p4.things.workspaces` holds its kind,
// name and maker beside its place in the tree. Everyone present sees `info`, `makes` and `children`; the workspace
// ticks give only management methods (Link, Hide, Rename; Manage people's calls and `invite`; Manage ticks' `setTick`,
// the contract changing in place at version 1 until p4's first deploy). A workspace on a path to where the caller is
// present, where they aren't present themselves, is held inert: `info` without facts, `children` toward their presence,
// nothing else (target §8, "Inert ancestors"). Two ticks are internal, granted by the admission, never written, listed
// or given by default (decision 173): `present`, which gives `makes`, to everyone present (an inert holder has no
// `makes`), and `make`, which gives `makeThing` and `makeWorkspace`, while `makes` offers anything (Make ticks are
// reserved names, `makes.ts`). The things plugin declares its two workspace kinds itself,
// `p4.things.pi`, the root, and `p4.things.plain`.

import {
	arr,
	bool,
	EpochMs,
	evolve,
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
	ThingOrWorkspaceId,
	type TickName,
	ticksOf,
	union,
	unknown,
	type ViewId,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ATTENTION, Party, RowSummary, THINGS_PLUGIN, WORKSPACE_KIND } from "./contract.ts";
import { checkDefaults } from "./declaration.ts";
import { type KindInfo, kindOf, type Make, type MakeDeclaration, type Makers, makeOf } from "./kind.ts";
import { ChildRow } from "./lists.ts";
import { isMakeTick, Makes, type MakeTick } from "./makes.ts";
import { messages } from "./messages.ts";
import { MovedUses, MoveReport } from "./moves.ts";
import { thingsPlugin } from "./plugin.ts";
import { ADMIN_REACH, editor } from "./rungs.ts";
import type { SummaryDeclaration } from "./summary.ts";

/**
 * What a new link of a thing leaves out of its kind's default ticks (target §8: `without` only subtracts): per party
 * the ticks not to write, or all of them.
 */
export const Without = obj({
	everyone: opt(union([arr(str()), lit("all")])),
	agents: opt(union([arr(str()), lit("all")])),
});

/** What a new link leaves out of the default ticks (see `Without`). */
export type Without = Static<typeof Without>;

/**
 * A workspace as its holder sees it, by how they stand there. Present: its id, name and workspace kind; its parent's id
 * (`null` for Pi; its name comes from its own hold or row); the view it opens with ("Opens with", `setView` on its
 * parent; `null`: none); whether things and people from above show here by default; and its row's facts (when it was
 * last touched, what it asks of its viewers, its summary). Inert (on a path to where they are
 * present, not present here): its id, name, kind and parent only.
 */
export const WorkspaceInfo = union([
	obj({
		present: lit(true),
		workspace: WorkspaceId,
		name: str(),
		kind: KindName,
		parent: union([WorkspaceId, nul()]),
		view: union([str<ViewId>(), nul()]),
		showsThings: bool(),
		showsPeople: bool(),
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
	}),
]);

/** A workspace as its holder sees it (see `WorkspaceInfo`). */
export type WorkspaceInfo = Static<typeof WorkspaceInfo>;

/** A minute, in ms: the shortest an invite is valid (a link is sent before it is used). */
const MINUTE = 60_000;

/** A day, in ms: an invite is valid at most 90 of them (the wire's bound: a link is not a standing door). */
const DAY = 24 * 60 * MINUTE;

/**
 * A make's request over the wire: the kind (a thing kind, or a workspace kind), the name, its input, what to leave out.
 */
const MakeArgs = obj({
	kind: KindName,
	name: str({ min: 1, max: 200 }),
	input: unknown(),
	without: opt(Without),
});

/** `Workspace` as version 1 declared it (see `Workspace`). */
const WorkspaceV1 = thingsPlugin.remote("workspace", {
	version: 1,
	// `""` is Pi, resolved on the server: a page starts a reader's tree at `useWorkspace()` without naming Pi's id (a
	// param can't be optional: Chord's params are required scalars).
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	// The workspace the hold names: itself, or Pi's id for `""`, resolved by the admission for the object.
	admission: obj({ workspace: WorkspaceId }),
	state: { info: WorkspaceInfo, makes: Makes, children: listOf(ChildRow) },
	methods: {
		/**
		 * Makes a thing of thing kind `kind` linked here, as the caller: only a kind `makes` offers at the make's commit;
		 * `input` checked against the kind's schema on the server; the default ticks but those `without` names. Answers
		 * its id.
		 */
		makeThing: method(MakeArgs, obj({ thing: ThingId })),
		/**
		 * Makes a workspace of workspace kind `kind` right below here, as the caller: only a kind `makes` offers at the
		 * make's commit; `input` checked against the kind's schema on the server; the kind's default ticks but those
		 * `without` names. Answers its id.
		 */
		makeWorkspace: method(MakeArgs, obj({ workspace: WorkspaceId })),
		/**
		 * Links thing `thing`, linked in a workspace above where the caller has Link and is let in on it and not hidden
		 * between, here, with its kind's default ticks but those `without` names.
		 */
		linkThing: method(obj({ thing: ThingId, without: opt(Without) })),
		/**
		 * Unlinks thing `thing` here (its link's tick rows go; the last link deletes it). `expect` is what a person
		 * confirmed, compared in the commit: `remove` on what has become the thing's last link is refused (`last_link`);
		 * `delete` when another link appeared only removes this one. Answers which happened. A workspace is no thing:
		 * `removeWorkspace`.
		 */
		unlinkThing: method(
			obj({ thing: ThingId, expect: opt(oneOf("remove", "delete")) }),
			obj({ kind: oneOf("removed", "deleted") }),
		),
		/**
		 * Moves `thing` from workspace `from`, where it is linked, to here in one commit: its link there goes with that
		 * link's tick rows, and it is linked here with its kind's default ticks but those `without` names. Checked in the
		 * commit: Link here and at `from`, the caller let in on the thing at `from`, not linked here, not a workspace.
		 */
		moveThing: method(obj({ thing: ThingId, from: WorkspaceId, without: opt(Without) })),
		/**
		 * Archives `workspace`, right below, with everything in it (it is unreadable until restored), or restores
		 * `workspace`, archived below with every workspace between it and here (target §8, "Archived workspaces").
		 */
		archiveWorkspace: method(obj({ workspace: WorkspaceId, archived: bool() }), obj({ archived: bool() })),
		/** Removes `workspace`, right below (archived or not), with everything in it (target §8). */
		removeWorkspace: method(obj({ workspace: WorkspaceId })),
		/**
		 * Moves `workspace`, a live workspace right below, with everything in it to right below `to` in one commit
		 * (target §8): Link here and in `to`; `to` live, holding workspaces, one its kind's `madeIn` names, not it nor
		 * below it. The uses of groups managed by a workspace it leaves, at or below it, go with the move; answers how
		 * many.
		 */
		moveWorkspace: method(obj({ workspace: WorkspaceId, to: WorkspaceId }), MovedUses),
		/**
		 * What moving `workspace`, right below, to right below `to` would take from it (`MoveReport`), under the same
		 * check as `moveWorkspace`; nothing written.
		 */
		moveReport: method(obj({ workspace: WorkspaceId, to: WorkspaceId }), MoveReport),
		/** Shows or hides `thing`, which comes from above, here and below. */
		hideThing: method(obj({ thing: ThingId, shown: bool() })),
		/** The default for things from above here: shown or hidden until switched. */
		setShowsThings: method(obj({ shown: bool() })),
		/** Renames `thing`, linked here. */
		renameThing: method(obj({ thing: ThingId, name: str({ min: 1, max: 200 }) })),
		/** Sets the view `thing`, linked here, opens with ("Opens with"); `""` clears it. */
		setView: method(obj({ thing: ThingId, view: str<ViewId>({ max: 200 }) })),
		/** Renames `workspace`, a live workspace right below. */
		renameWorkspace: method(obj({ workspace: WorkspaceId, name: str({ min: 1, max: 200 }) })),
		/** Sets the view `workspace`, a live workspace right below, opens with ("Opens with"); `""` clears it. */
		setWorkspaceView: method(obj({ workspace: WorkspaceId, view: str<ViewId>({ max: 200 }) })),
		/** Puts a person, a group or one session's agent in here: one the picker offers the caller. */
		putIn: method(obj({ party: Party })),
		/** Takes a party put in here out. */
		takeOut: method(obj({ party: Party })),
		/** Shows or hides a person, group or agent from above here and below (a person hidden by every route). */
		hideParty: method(obj({ party: Party, shown: bool() })),
		/** The default for people from above here: shown or hidden until switched. */
		setShowsPeople: method(obj({ shown: bool() })),
		/** Makes a group this workspace manages, put in here; answers its id. */
		makeGroup: method(obj({ name: str({ min: 1, max: 200 }) }), GroupId),
		/**
		 * An invite link into here (target §10): `member` puts its redeemer in by name, `guest` into this workspace's
		 * Guests group; for one use (the default) or several, valid `expires` ms (7 days when left out), joining `group`
		 * too; `note` the inviter's ("for Leo"), offered to the newcomer, who names themself. Answers its path, the
		 * secret only in the fragment (kept hashed). Checked in the write: the group's manager check passed by the
		 * caller, and a group a workspace manages used only at or below it.
		 */
		invite: method(
			obj({
				note: opt(str({ min: 1, max: 200 })),
				role: oneOf("member", "guest"),
				uses: opt(oneOf("one", "several")),
				expires: opt(int({ min: MINUTE, max: 90 * DAY })),
				group: opt(GroupId),
			}),
			obj({ url: str() }),
		),
		/**
		 * Sets one cell (target §11): `party`'s `tick` on `thing` (the workspace itself, or a thing available here) in
		 * this workspace, its manual row given, withheld or none; every other source's rows stay. Given only where the
		 * thing is linked here (or on the workspace itself); never a management tick to the Agents row, never an owner's
		 * Manage ticks withheld, never a row of a Guests group, a workspace-managed group only at or below its manager.
		 */
		setTick: method(
			obj({ thing: ThingOrWorkspaceId, party: Party, tick: str(), value: oneOf("none", "given", "withheld") }),
		),
	},
	ticks: {
		present: { label: messages.message("tickPresent"), gives: ["makes"] },
		make: { label: messages.message("tickMake"), gives: ["makeThing", "makeWorkspace"] },
		link: {
			label: messages.message("tickLink"),
			gives: [
				"linkThing",
				"unlinkThing",
				"moveThing",
				"archiveWorkspace",
				"removeWorkspace",
				"moveWorkspace",
				"moveReport",
			],
		},
		hide: { label: messages.message("tickHide"), gives: ["hideThing", "setShowsThings"] },
		rename: {
			label: messages.message("tickRename"),
			gives: ["renameThing", "setView", "renameWorkspace", "setWorkspaceView"],
		},
		managePeople: {
			label: messages.message("tickManagePeople"),
			gives: ["putIn", "takeOut", "hideParty", "setShowsPeople", "makeGroup", "invite"],
		},
		manageTicks: { label: messages.message("tickManageTicks"), gives: ["setTick"] },
	},
});

/**
 * A workspace, held by anyone present there (target §8): its info, what the caller may make here, the workspaces right
 * below (`children`: whole and live, followed only while watched: watching it is expanding the node), and every change
 * one of its ticks gives; held inert on a path to where they are present (`info` without facts, `children` toward their
 * presence). `workspace` `""` holds Pi, whatever its id (`useWorkspace()`). Method names differ from tick names
 * (decision 173): Link gives `linkThing`, `unlinkThing`, `moveThing` (things only), `archiveWorkspace` and
 * `removeWorkspace` (a workspace right below); Hide `hideThing`/`setShowsThings`; Rename `renameThing`/`setView`
 * (things) and `renameWorkspace`/`setWorkspaceView` (a live workspace right below); Manage people the people calls
 * (`putIn`, `takeOut`, `hideParty`, `setShowsPeople`, `makeGroup`, `invite`, `putGuestsBack`; whom to put in is
 * `PickerList`'s); Manage ticks `setTick`; the internal tick `make` gives `makeThing` and `makeWorkspace`. Version 1 is
 * its history's base (`WorkspaceV1`): a workspace's stored tick rows carry their version, so each later version is an
 * `evolve` of it, and a row written at 1 still reads (`tickMapping`).
 */
export const Workspace = evolve(WorkspaceV1, (e) =>
	e
		/**
		 * Puts this workspace's own Guests group back in (target §10): what the invite dialog offers when a guest link is
		 * refused because Guests are taken out. Nothing while it is in, or before its first guest made it.
		 */
		.addMethod("putGuestsBack", obj({}), nul())
		.changeTick("managePeople", {
			gives: ["putIn", "takeOut", "hideParty", "setShowsPeople", "makeGroup", "invite", "putGuestsBack"],
		}),
);

/**
 * The workspace's internal ticks (decision 173): granted by the admission (`present` to everyone present, `make` while
 * `makes` offers anything), never stored, listed for an owner, given by default or shown in Who may.
 */
const INTERNAL_TICKS: ReadonlySet<string> = new Set(["present", "make"]);

/** The workspace's internal ticks (see `INTERNAL_TICKS`). */
type InternalTick = "present" | "make";

/** A workspace tick (decisions 80, 148, 163): `Workspace`'s stored ticks, each for people and agents alike. */
export type WorkspaceTick = Exclude<TickName<typeof Workspace>, InternalTick>;

/** The management ticks: given only to named parties (decision 164), never by default to the agents. */
type ManagementTick = "managePeople" | "manageTicks";

/** The management ticks (see `ManagementTick`), as the declaration check reads them. */
const MANAGEMENT: ReadonlySet<string> = new Set<ManagementTick>(["managePeople", "manageTicks"]);

/** Whether `tick` is a management tick (decision 164): given only to named parties. */
export function isManagementTick(tick: string): boolean {
	return MANAGEMENT.has(tick);
}

/**
 * A workspace kind's default ticks: workspace ticks and Make ticks, the agents' never a management tick (decision
 * 164).
 */
export type WorkspaceDefaultTicks = {
	readonly everyone?: readonly (WorkspaceTick | MakeTick)[];
	readonly agents?: readonly (Exclude<WorkspaceTick, ManagementTick> | MakeTick)[];
	readonly guests?: readonly (WorkspaceTick | MakeTick)[];
};

/** What a workspace kind declares (target §8): its one input `I`, its default ticks, its views' ids `W`. */
export type WorkspaceDeclaration<I extends Schema = Schema, W extends readonly ViewId[] = readonly ViewId[]> = {
	/** `true`: it holds things and people, never workspaces (a session). */
	readonly leaf: boolean;
	/** `true`: its named agent party (`{ kind: "agent", session: <its id> }`) is put in in the make's commit. */
	readonly agent?: boolean;
	readonly makers: Makers;
	/** Who may make one (left out: only its plugin's server code; target §8). */
	readonly make?: MakeDeclaration;
	/** The workspace kinds of the workspaces it may be made in, as plain names (absent: any that holds workspaces). */
	readonly madeIn?: readonly KindName[];
	/** The make step's input, its one schema: `making` resolves what it needs inside itself, and nothing is stored. */
	readonly input: I;
	/** The workspace ticks and Make ticks the new workspace starts with, written at itself, for everyone and agents. */
	readonly defaultTicks?: WorkspaceDefaultTicks;
	/** Whether people and things from above show at first (`true` when left out). */
	readonly showsPeople?: boolean;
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
 * agents, who makes it and where (`madeIn`), its make input, its default ticks (the workspace's ticks and Make ticks),
 * whether people and things from above show at first and its own views' ids. Data only; its hooks come with
 * `workspaceServer`, its look with `workspacePage`.
 */
export function defineWorkspace<const I extends Schema, const W extends readonly ViewId[] = readonly []>(
	name: string,
	declaration: WorkspaceDeclaration<I, W>,
): WorkspaceKind<Static<I>, W> {
	checkWorkspaceKind(name, declaration);
	// A workspace kind's name is made here.
	const kind = name as KindName;
	return { name: kind, info: { ...declaration, name: kind, make: makeOf(declaration.make, name) } };
}

/**
 * Declaration policy the types state but JavaScript callers can skip (target §8): a workspace kind's default ticks are
 * the workspace's stored ticks (checked as a kind's) or Make ticks, and the agents' never name a management tick
 * (decision 164).
 */
function checkWorkspaceKind(
	name: string,
	{ defaultTicks = {} }: { readonly defaultTicks?: WorkspaceDefaultTicks },
): void {
	const stored = (ticks: readonly string[] | undefined) => ticks?.filter((tick) => !isMakeTick(tick));
	checkDefaults(
		name,
		{
			everyone: stored(defaultTicks.everyone),
			agents: stored(defaultTicks.agents),
			guests: stored(defaultTicks.guests),
		},
		(tick) => (Object.hasOwn(WORKSPACE_INFO.for, tick) ? WORKSPACE_INFO.for[tick] : undefined),
	);
	for (const tick of defaultTicks.agents ?? []) {
		if (MANAGEMENT.has(tick)) throw new Error(`${name}.defaultTicks.agents: "${tick}" goes to named parties only`);
	}
}

/**
 * The `Workspace` contract as a kind of the things layer (`p4.things.workspace`): what the World reads
 * of a workspace's own tick rows (their version, whom each tick is for). Its ticks are for all (a setup agent may hold
 * them, decision 81). No thing is of it, and nobody makes one: workspaces are made by their workspace kinds.
 */
const WORKSPACE_INFO: Omit<KindInfo, "table"> = {
	name: WORKSPACE_KIND,
	contract: Workspace,
	// Read from the contract: every stored workspace tick, for all (the internal ones have none: never written).
	for: Object.fromEntries(
		ticksOf(Workspace)
			.filter(({ name }) => !INTERNAL_TICKS.has(name))
			.map(({ name }) => [name, "all" as const]),
	),
	// Admin's for every tick: no workspace tick is read by rung here.
	atLeast: Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, ADMIN_REACH])),
	defaultTicks: {},
	makers: "plugin",
	make: undefined,
	linkable: false,
	override: false,
	input: obj({}),
	seed: undefined,
	views: [],
	interface: undefined,
	summary: undefined,
	// Its history (`Workspace`): version 2 added `putGuestsBack` (Manage people gives it).
	versions: [
		{ contract: WorkspaceV1, implements: undefined, changes: new Set() },
		{ contract: Workspace, implements: undefined, changes: new Set(["putGuestsBack:args", "putGuestsBack:result"]) },
	],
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
	makers: "plugin",
	input: obj({}),
});

/** A plain workspace (a project, Family): holds things, people and workspaces; made by people. */
export const Plain = thingsPlugin.workspace("plain", {
	leaf: false,
	makers: "people",
	make: { atLeast: editor },
	input: obj({}),
});
