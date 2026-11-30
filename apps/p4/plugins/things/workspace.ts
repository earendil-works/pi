// The workspace family (target §8): every workspace is a thing of `things.workspace`, one family with one contract,
// `Workspace` (params `{ workspace }`; `WorkspaceKind.contract === Workspace`), and the same workspace ticks; a
// session, a project and the coding app differ only in their family member and its data (`leaf`, `agent`, `madeIn`,
// `makers`, `input`, `resolved`, `defaultGrants`, `showsPeople`, `showsThings`). Everyone present is let in with zero
// workspace ticks and sees `info`; the workspace ticks give only management methods (Link, Hide, Rename here; Manage
// people's calls and Manage ticks' `setTick` come with their items, the contract changing in place at version 1 until
// p4's first deploy, D234). The things plugin declares the family itself (its params differ from other kinds') and
// its two family members of this item: `things.pi`, the root, and `things.plain`.

import {
	arr,
	bool,
	type Contract,
	type FacetHost,
	lit,
	type MessageData,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	remote,
	type Schema,
	Server,
	type Static,
	str,
	type TickName,
	ticksOf,
	union,
} from "@earendil-works/p4/v1";
import type { ComponentType } from "react";
import { Origin, WORKSPACE_KIND } from "./contract.ts";
import { type FamilyMember, type FamilyParts, familyMembers, familyOf, memberOf } from "./family.ts";
import type { WorkspaceMaking } from "./hooks.ts";
import { checkKind, type DefaultGrants, type KindInfo, kindOf, type Makers } from "./kind.ts";
import { messages } from "./messages.ts";

/**
 * What a new link of a thing leaves out of its kind's default grants (target §8: `without` only subtracts): per party
 * the ticks not to write, or all of them.
 */
export const Without = obj({
	everyone: opt(union([arr(str()), lit("all")])),
	agents: opt(union([arr(str()), lit("all")])),
});

/** What a new link leaves out of the default grants (see `Without`). */
export type Without = Static<typeof Without>;

/**
 * A workspace as everyone present sees it: its id, name and family member, and its parent under the hidden-names rule
 * (decision 96): `above` with its name where the caller is present, `aboveUnnamed` where not, `null` for a root.
 */
export const WorkspaceInfo = obj({
	workspace: str(),
	name: str(),
	familyMember: str(),
	parent: union([Origin, nul()]),
});

/** A workspace as everyone present sees it (see `WorkspaceInfo`). */
export type WorkspaceInfo = Static<typeof WorkspaceInfo>;

/**
 * A workspace, held by anyone present there (target §8): its info, and every change one of its ticks gives. Method
 * names differ from tick names (decision 173): Link gives `linkThing`/`unlinkThing`, Hide `hideThing`/`setShowsThings`,
 * Rename `renameThing`/`setView`. Manage people and Manage ticks give no member until ERNDL-1244's people part and
 * ERNDL-1247 add theirs.
 */
export const Workspace = remote("things.workspace", {
	version: 1,
	params: { workspace: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { info: WorkspaceInfo },
	methods: {
		/**
		 * Links thing `thing`, linked in a workspace above where the caller has Link and is let in on it and not hidden
		 * between, here, with its kind's default grants but those `without` names.
		 */
		linkThing: method(obj({ thing: str(), without: opt(Without) })),
		/** Unlinks `thing` here (its link's grants go; the last link deletes it); a workspace right below is removed. */
		unlinkThing: method(obj({ thing: str() })),
		/** Shows or hides `thing`, which comes from above, here and below. */
		hideThing: method(obj({ thing: str(), shown: bool() })),
		/** The default for things from above here: shown or hidden until switched. */
		setShowsThings: method(obj({ shown: bool() })),
		/** Renames `thing`, linked here or a workspace right below. */
		renameThing: method(obj({ thing: str(), name: str({ min: 1, max: 200 }) })),
		/** Sets the view `thing` (linked here or a workspace right below) opens with ("Opens with"); `""` clears it. */
		setView: method(obj({ thing: str(), view: str({ max: 200 }) })),
	},
	ticks: {
		link: { label: messages.message("tickLink"), gives: ["linkThing", "unlinkThing"] },
		hide: { label: messages.message("tickHide"), gives: ["hideThing", "setShowsThings"] },
		rename: { label: messages.message("tickRename"), gives: ["renameThing", "setView"] },
		managePeople: { label: messages.message("tickManagePeople") },
		manageTicks: { label: messages.message("tickManageTicks") },
	},
});

/** A workspace tick (decisions 80, 148, 163): `Workspace`'s, each for people and agents alike. */
export type WorkspaceTick = TickName<typeof Workspace>;

/**
 * What a workspace family member supplies on each host: hooks on the server (its `making` gets the new workspace and
 * its parent: `WorkspaceMaking`, the family's), its look on the page (types only).
 */
export type WorkspaceParts = FamilyParts & {
	readonly server: Record<never, never>;
	readonly worker: Record<never, never>;
	readonly page: { readonly title: MessageData; readonly Icon: ComponentType };
};

/** What a workspace family member declares (target §8); its default grants name ticks `T` (the family version's). */
export type WorkspaceMemberData<I extends Schema = Schema, T extends string = WorkspaceTick> = {
	readonly version: number;
	/** `true`: it holds things and people, never workspaces (a session). */
	readonly leaf: boolean;
	readonly makers: Makers;
	/** The make step's input. */
	readonly input: I;
	/** The workspace ticks the new workspace starts with, written at itself, for everyone and the agents. */
	readonly defaultGrants?: DefaultGrants<T>;
	/** Whether people and things from above show at first (`true` when left out). */
	readonly showsPeople?: boolean;
	readonly showsThings?: boolean;
};

/** How a version of the workspace family (contract `C`) declares its members: defaults by `C`'s workspace ticks. */
type DeclareWorkspaceMember<C extends Contract> = <const I extends Schema>(
	name: string,
	data: WorkspaceMemberData<I, TickName<C>>,
) => FamilyMember<
	WorkspaceParts,
	WorkspaceMemberData<I, TickName<C>>,
	Record<never, never>,
	Static<I>,
	WorkspaceMaking<Static<I>>,
	WorkspaceMaking<unknown>,
	typeof WORKSPACE_KIND
>;

declare module "./family.ts" {
	/** The workspace family's declarer sort: each version's members checked against that version's ticks. */
	// biome-ignore lint/correctness/noUnusedVariables: a merged declaration repeats the interface's type parameters.
	interface MemberDeclarers<C extends Contract, P extends FamilyParts> {
		readonly workspace: DeclareWorkspaceMember<C>;
	}
}

/** The workspace family's things data: its ticks are for all (a setup agent may hold them, decision 81). */
const WORKSPACE_INFO: KindInfo = {
	name: WORKSPACE_KIND,
	contract: Workspace,
	// Read from the contract: every workspace tick, for all.
	for: Object.fromEntries(ticksOf(Workspace).map(({ name }) => [name, "all" as const])),
	defaultGrants: {},
	makers: "people",
	workspaces: "one",
	stacking: "all",
	input: obj({}),
	one: undefined,
	family: "many",
};

/** The workspace family, `things.workspace`: its contract is `Workspace`. */
export const WorkspaceKind = familyOf<
	typeof Workspace,
	Record<never, never>,
	WorkspaceParts,
	"workspace",
	WorkspaceMaking<unknown>
>(
	workspaceKind(),
	// A version's members are checked against that version's ticks (its `info`: the evolved one for a next version).
	(kind) => (name, data) => {
		checkKind({ ...kind.info, defaultGrants: data.defaultGrants ?? {} });
		return memberOf(WORKSPACE_KIND, name, data);
	},
);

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

/** Contributes the things plugin's own workspace family members on `self` (its server facet). */
export function serveWorkspaceMembers(_host: FacetHost<P4Principal>, self: Parameters<typeof familyMembers>[0]): void {
	familyMembers(self, WorkspaceKind.familyMembers.server, [Pi.server({}), Plain.server({})]);
}
