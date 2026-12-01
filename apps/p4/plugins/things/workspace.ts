// The workspace family (target §8): every workspace is a thing of `things.workspace`, one family with one contract,
// `Workspace` (params `{ workspace }`; `WorkspaceKind.contract === Workspace`), and the same workspace ticks; a
// session, a project and the coding app differ only in their family member and its data (`leaf`, `agent`, `madeIn`,
// `makers`, `input`, `resolved`, `defaultTicks`, `showsPeople`, `showsThings`, `app`). Everyone present is let in with
// zero workspace ticks and sees `info` and `makes`; the workspace ticks give only management methods (Link, Hide,
// Rename; Manage people's calls and Manage ticks' `setTick` come with their items, the contract changing in place at
// version 1 until p4's first deploy). Make is no stored tick: Make ticks are reserved names (`makes.ts`), and the
// contract's internal tick `make`, which gives `makeThing`, is granted by the admission while `makes` offers anything
// (decision 173): never written, listed or given by default. The things plugin declares the family itself (its params
// differ from other kinds') and its two family members `things.pi`, the root, and `things.plain`.

import {
	arr,
	bool,
	type Contract,
	int,
	lit,
	type MessageData,
	method,
	nul,
	obj,
	oneOf,
	opt,
	remote,
	type Schema,
	Server,
	type Static,
	str,
	type TickName,
	ticksOf,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import type { ComponentType } from "react";
import { Origin, Party, Source, WORKSPACE_KIND } from "./contract.ts";
import { type FamilyMember, type FamilyParts, familyOf, memberOf } from "./family.ts";
import type { WorkspaceMaking } from "./hooks.ts";
import { checkKind, type DefaultTicks, type KindInfo, kindOf, type Makers } from "./kind.ts";
import { isMakeTick, Makes, type MakeTick } from "./makes.ts";
import { messages } from "./messages.ts";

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
 * Whether a workspace is archived (target §8, "Archived workspaces"): no; here, by its own mark (when and by whom); or
 * above, below a workspace archived by its own mark (never named: the hidden-names rule).
 */
export const ArchivedInfo = union([
	obj({ kind: lit("no") }),
	obj({ kind: lit("here"), at: int(), by: Source }),
	obj({ kind: lit("above") }),
]);

/** Whether a workspace is archived (see `ArchivedInfo`). */
export type ArchivedInfo = Static<typeof ArchivedInfo>;

/**
 * The app a workspace inherits (target §8, "The inherited app"): the nearest workspace at or above it (itself included)
 * whose family member declares an app view (`workspace`, its id: ids above aren't secret), that view and family
 * member, the highest workspace from it down to this one the caller is present in, and the family members strictly
 * between it and this one.
 */
export const AppInfo = obj({
	view: str(),
	familyMember: str(),
	workspace: str(),
	highest: str(),
	between: arr(str()),
});

/** The app a workspace inherits (see `AppInfo`). */
export type AppInfo = Static<typeof AppInfo>;

/**
 * A workspace as everyone present sees it: its id, name and family member; its parent under the hidden-names rule
 * (decision 96): `above` with its name where the caller is present, `aboveUnnamed` where not, `null` for a root;
 * whether it is archived; the app it inherits; and whether things and people from above show here by default.
 */
export const WorkspaceInfo = obj({
	workspace: str(),
	name: str(),
	familyMember: str(),
	parent: union([Origin, nul()]),
	archived: ArchivedInfo,
	app: union([AppInfo, nul()]),
	showsThings: bool(),
	showsPeople: bool(),
});

/** A workspace as everyone present sees it (see `WorkspaceInfo`). */
export type WorkspaceInfo = Static<typeof WorkspaceInfo>;

/**
 * A workspace, held by anyone present there (target §8): its info and what the caller may make here, and every change
 * one of its ticks gives. Method names differ from tick names (decision 173): Link gives `linkThing`, `unlinkThing`,
 * `moveThing` and `archiveThing`; Hide `hideThing`/`setShowsThings`; Rename `renameThing`/`setView`; Manage people the
 * people calls (`putIn`, `takeOut`, `hideParty`, `setShowsPeople`, `makeGroup`, `picker`); the internal tick `make`
 * gives `makeThing`. Manage ticks gives no member until ERNDL-1247 adds `setTick`.
 */
export const Workspace = remote("things.workspace", {
	version: 1,
	params: { workspace: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: WorkspaceInfo, makes: Makes },
	methods: {
		/**
		 * Makes a thing of `kind` (of family member `familyMember`, for a family) here, as the caller: only a pair
		 * `makes` offers at the make's commit; `input` checked against the kind's (or family member's) schema on the
		 * server; the default ticks but those `without` names. Answers its id.
		 */
		makeThing: method(
			obj({
				kind: str(),
				familyMember: opt(str()),
				name: str({ min: 1, max: 200 }),
				input: unknown(),
				without: opt(Without),
			}),
			obj({ thing: str() }),
		),
		/**
		 * Links thing `thing`, linked in a workspace above where the caller has Link and is let in on it and not hidden
		 * between, here, with its kind's default ticks but those `without` names.
		 */
		linkThing: method(obj({ thing: str(), without: opt(Without) })),
		/**
		 * Unlinks `thing` here (its link's tick rows go; the last link deletes it); a workspace right below is removed.
		 * `expect` is what a person confirmed, compared in the commit: `remove` on what has become the thing's last link
		 * is refused (`last_link`); `delete` when another link appeared only removes this one. Answers which happened.
		 */
		unlinkThing: method(
			obj({ thing: str(), expect: opt(oneOf("remove", "delete")) }),
			obj({ kind: oneOf("removed", "deleted") }),
		),
		/**
		 * Moves `thing` from workspace `from`, where it is linked, to here in one commit: its link there goes with that
		 * link's tick rows, and it is linked here with its kind's default ticks but those `without` names. Checked in the
		 * commit: Link here and at `from`, the caller let in on the thing at `from`, not linked here, not a workspace.
		 */
		moveThing: method(obj({ thing: str(), from: str(), without: opt(Without) })),
		/** Archives or restores `thing`, a workspace right below (target §8, "Archived workspaces"). */
		archiveThing: method(obj({ thing: str(), archived: bool() }), obj({ archived: bool() })),
		/** Shows or hides `thing`, which comes from above, here and below. */
		hideThing: method(obj({ thing: str(), shown: bool() })),
		/** The default for things from above here: shown or hidden until switched. */
		setShowsThings: method(obj({ shown: bool() })),
		/** Renames `thing`, linked here or a workspace right below. */
		renameThing: method(obj({ thing: str(), name: str({ min: 1, max: 200 }) })),
		/** Sets the view `thing` (linked here or a workspace right below) opens with ("Opens with"); `""` clears it. */
		setView: method(obj({ thing: str(), view: str({ max: 200 }) })),
		/** Puts a person, a group or one session's agent in here: one the picker offers the caller. */
		putIn: method(obj({ party: Party })),
		/** Takes a party put in here out. */
		takeOut: method(obj({ party: Party })),
		/** Shows or hides a person, group or agent from above here and below (a person hidden by every route). */
		hideParty: method(obj({ party: Party, shown: bool() })),
		/** The default for people from above here: shown or hidden until switched. */
		setShowsPeople: method(obj({ shown: bool() })),
		/** Makes a group this workspace manages, put in here; answers its id. */
		makeGroup: method(obj({ name: str({ min: 1, max: 200 }) }), str()),
		/** The parties the caller may put in here whose name has `query` in it, by name. */
		picker: method(obj({ query: str({ max: 200 }) }), arr(obj({ party: Party, name: str() }))),
	},
	ticks: {
		make: { label: messages.message("tickMake"), gives: ["makeThing"] },
		link: {
			label: messages.message("tickLink"),
			gives: ["linkThing", "unlinkThing", "moveThing", "archiveThing"],
		},
		hide: { label: messages.message("tickHide"), gives: ["hideThing", "setShowsThings"] },
		rename: { label: messages.message("tickRename"), gives: ["renameThing", "setView"] },
		managePeople: {
			label: messages.message("tickManagePeople"),
			gives: ["putIn", "takeOut", "hideParty", "setShowsPeople", "makeGroup", "picker"],
		},
		manageTicks: { label: messages.message("tickManageTicks") },
	},
});

/**
 * The workspace's internal ticks (decision 173): granted by the admission (`make` while `makes` offers anything), never
 * stored, listed for an owner, given by default or shown in Who may.
 */
const INTERNAL_TICKS: ReadonlySet<string> = new Set(["make"]);

/** The workspace's internal ticks (see `INTERNAL_TICKS`). */
type InternalTick = "make";

/** A workspace tick (decisions 80, 148, 163): `Workspace`'s stored ticks, each for people and agents alike. */
export type WorkspaceTick = Exclude<TickName<typeof Workspace>, InternalTick>;

/** The management ticks: given only to named parties (decision 164), never by default to the agents. */
type ManagementTick = "managePeople" | "manageTicks";

/** The management ticks (see `ManagementTick`), as the declaration check reads them. */
const MANAGEMENT: ReadonlySet<string> = new Set<ManagementTick>(["managePeople", "manageTicks"]);

/**
 * A workspace family member's default ticks: workspace ticks `T` and Make ticks, the agents' never a management tick
 * (decision 164).
 */
export type WorkspaceDefaultTicks<T extends string> = {
	readonly everyone?: readonly (T | MakeTick)[];
	readonly agents?: readonly (Exclude<T, ManagementTick> | MakeTick)[];
	readonly guests?: readonly (T | MakeTick)[];
};

/**
 * What a workspace family member supplies on each host: hooks on the server (its `making` gets the new workspace and
 * its parent: `WorkspaceMaking`, the family's), its look on the page (types only).
 */
export type WorkspaceParts = FamilyParts & {
	readonly server: Record<never, never>;
	readonly worker: Record<never, never>;
	readonly page: { readonly title: MessageData; readonly Icon: ComponentType };
};

/**
 * What a workspace family member declares (target §8): input `I`, its resolved input `R` (what `made` gets); its
 * default ticks name ticks `T` (the family version's) and Make ticks.
 */
export type WorkspaceMemberData<I extends Schema = Schema, R extends Schema = I, T extends string = WorkspaceTick> = {
	readonly version: number;
	/** `true`: it holds things and people, never workspaces (a session). */
	readonly leaf: boolean;
	/** `true`: its named agent party (`{ kind: "agent", session: <its id> }`) is put in in the make's commit. */
	readonly agent?: boolean;
	readonly makers: Makers;
	/** The family members of the workspaces it may be made in, as plain names (absent: any that holds workspaces). */
	readonly madeIn?: readonly string[];
	/** The make step's input. */
	readonly input: I;
	/** What `making` resolves the input to: stored with the pending make, what `made` gets (absent: the input's). */
	readonly resolved?: R;
	/** The workspace ticks and Make ticks the new workspace starts with, written at itself, for everyone and agents. */
	readonly defaultTicks?: WorkspaceDefaultTicks<T>;
	/** Whether people and things from above show at first (`true` when left out). */
	readonly showsPeople?: boolean;
	readonly showsThings?: boolean;
	/** The id of its app view: the workspaces below inherit it (target §8, "The inherited app"). */
	readonly app?: string;
};

/** How a version of the workspace family (contract `C`) declares its members: defaults by `C`'s workspace ticks. */
export type DeclareWorkspaceMember<C extends Contract> = <const I extends Schema, const R extends Schema = I>(
	name: string,
	data: WorkspaceMemberData<I, R, Exclude<TickName<C>, InternalTick>>,
) => FamilyMember<
	WorkspaceParts,
	WorkspaceMemberData<I, R, Exclude<TickName<C>, InternalTick>>,
	Record<never, never>,
	Static<I>,
	WorkspaceMaking<Static<I>, Static<R>>,
	typeof WORKSPACE_KIND
>;

/** The workspace family's things data: its ticks are for all (a setup agent may hold them, decision 81). */
const WORKSPACE_INFO: KindInfo = {
	name: WORKSPACE_KIND,
	contract: Workspace,
	// Read from the contract: every stored workspace tick, for all (the internal ones have none: never written).
	for: Object.fromEntries(
		ticksOf(Workspace)
			.filter(({ name }) => !INTERNAL_TICKS.has(name))
			.map(({ name }) => [name, "all" as const]),
	),
	defaultTicks: {},
	// Each family member's `makers` caps it below (a session: anyone; a project: people; Pi: plugin).
	makers: "anyone",
	workspaces: "one",
	stacking: "all",
	input: obj({}),
	one: undefined,
	family: "many",
	interface: undefined,
	versions: [{ contract: Workspace, implements: undefined, changes: new Set() }],
};

/** The workspace family, `things.workspace`: its contract is `Workspace`. */
export const WorkspaceKind = familyOf<typeof Workspace, Record<never, never>, WorkspaceParts, "workspace">(
	workspaceKind(),
	// A version's members are checked against that version's ticks (its `info`: the evolved one for a next version).
	(kind) => (name, data) => {
		checkWorkspaceMember(kind.info, name, data);
		return memberOf(WORKSPACE_KIND, name, data);
	},
);

/**
 * Declaration policy the types state but JavaScript callers can skip (target §8): a member's default ticks are the
 * family version's stored ticks (`info`'s, checked as a kind's) or Make ticks, and the agents' never name a management
 * tick (decision 164).
 */
function checkWorkspaceMember(
	info: KindInfo,
	name: string,
	{ defaultTicks = {} }: { readonly defaultTicks?: DefaultTicks },
): void {
	const stored = (ticks: readonly string[] | undefined) => ticks?.filter((tick) => !isMakeTick(tick));
	checkKind({
		...info,
		defaultTicks: {
			everyone: stored(defaultTicks.everyone),
			agents: stored(defaultTicks.agents),
			guests: stored(defaultTicks.guests),
		},
	});
	for (const tick of defaultTicks.agents ?? []) {
		if (MANAGEMENT.has(tick)) throw new Error(`${name}.defaultTicks.agents: "${tick}" goes to named parties only`);
	}
}

/** The workspace family as a kind of `Workspace`. */
function workspaceKind() {
	return kindOf<typeof Workspace, Record<never, never>>(Workspace, WORKSPACE_INFO);
}

/** Pi, the root (target §8): made by the things store at its first start, never made otherwise. */
export const Pi = WorkspaceKind.familyMember("things.pi", {
	version: 1,
	leaf: false,
	makers: "plugin",
	input: obj({}),
});

/** A plain workspace (a project, Family): holds things, people and workspaces; made by people. */
export const Plain = WorkspaceKind.familyMember("things.plain", {
	version: 1,
	leaf: false,
	makers: "people",
	input: obj({}),
});
