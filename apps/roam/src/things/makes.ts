// What a caller may make in a workspace (target §8, `makes`).
// In a workspace that holds no workspaces, no kind whose things only shape workspaces made below (`appliesOnlyBelow`:
// session defaults in a session would shape nothing). The make catalog is built once per registries' generation;
// `makes` is computed from it and the caller's rung, never stored.

import { arr, type ConfigLayer, KindName, type Static, type TableItem } from "@earendil-works/pi-roam/v1";
import { covers } from "./declaration.ts";
import type { KindInfo, Make } from "./kind.ts";
import type { KindFacts } from "./kind-facts.ts";
import type { PolicyNow } from "./policy.ts";
import type { Audience } from "./rung-table.ts";
import { type Role, type Rung, reaches } from "./rungs.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/** What a caller may make in a workspace: the names of the kinds (thing kinds and workspace kinds), sorted. */
export const Makes = arr(KindName);

/** What a caller may make in a workspace (see `Makes`). */
export type Makes = Static<typeof Makes>;

/** Whether `makes` offers kind `Kind` (a thing kind or a workspace kind). */
export function mayMake(makes: Makes, Kind: { readonly name: KindName }): boolean {
	return makes.includes(Kind.name);
}

/** A workspace kind's data the make rules read. */
export type CatalogWorkspaceKind = {
	readonly leaf: boolean;
	/** Whether it has a session's agents: its workspaces are sessions (the agents' picker's; their own row at make). */
	readonly agent: boolean;
};

/**
 * One registered kind as the rules read it: who may make one (`undefined`: only its plugin), whether it gives agents a
 * tick; a thing kind's `override` (a nearer one overrides, one per place) and `appliesOnlyBelow` (its things only shape
 * workspaces made below); a workspace kind's data.
 */
export type CatalogKind = {
	readonly name: KindName;
	readonly make: Make | undefined;
	readonly agents: boolean;
	/** Why the installed policy refuses making one (`undefined`: it doesn't). */
	readonly policy: PolicyRefusal | undefined;
} & (
	| { readonly kind: "thing"; readonly override: boolean; readonly appliesOnlyBelow: boolean }
	| { readonly kind: "workspace"; readonly workspace: CatalogWorkspaceKind }
);

/** The registered kinds as `makes` reads them, one per registries' generation (kinds by name). */
export type MakeCatalog = {
	readonly kinds: readonly CatalogKind[];
	/** The `override` thing kinds' names: the only kinds the one-here rule asks about at a place. */
	readonly overrides: readonly KindName[];
	/** Workspace kind `kind`'s data; `undefined` while no plugin registers it. */
	workspaceKind(kind: KindName): CatalogWorkspaceKind | undefined;
	/** Kind `kind` (a thing kind or a workspace kind); `undefined` while no plugin registers it. */
	kind(kind: KindName): CatalogKind | undefined;
};

/**
 * The catalog of `kinds` (the registered thing kinds) and `workspaceKinds` (the registered workspace kinds) under the
 * installed policy `now`.
 */
export function catalogOf(
	kinds: ReadonlyMap<KindName, TableItem<KindInfo & { readonly policy: KindFacts }>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
	now: PolicyNow,
): MakeCatalog {
	const listed: CatalogKind[] = [];
	const byWorkspaceKind = new Map<KindName, CatalogWorkspaceKind>();
	for (const { value } of kinds.values()) {
		const agents = Object.values(value.for).some((of) => of !== "people");
		listed.push({
			kind: "thing",
			name: value.name,
			make: value.make,
			agents,
			policy: policyRefusalOf(now, value.policy),
			override: value.override,
			appliesOnlyBelow: value.appliesOnlyBelow,
		});
	}
	for (const { value } of workspaceKinds.values()) {
		const workspace = { leaf: value.leaf, agent: value.agent === true };
		byWorkspaceKind.set(value.name, workspace);
		// A workspace's ticks are for all (a setup agent may hold them): every workspace kind gives agents a tick.
		listed.push({
			kind: "workspace",
			name: value.name,
			make: value.make,
			agents: true,
			policy: undefined,
			workspace,
		});
	}
	listed.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const byName = new Map(listed.map((kind) => [kind.name, kind]));
	return {
		kinds: listed,
		overrides: listed.flatMap((kind) => (kind.kind === "thing" && kind.override ? [kind.name] : [])),
		workspaceKind: (kind) => byWorkspaceKind.get(kind),
		kind: (kind) => byName.get(kind),
	};
}

/**
 * Why the installed policy `now` refuses making a thing of kind `facts` over the wire: blocked whole (`invalid`), no
 * make, only what files list (a caller's make never is), or locked.
 */
export function policyRefusalOf(now: PolicyNow, facts: KindFacts): PolicyRefusal | undefined {
	const lock = now.gates.get(facts.kind) ?? now.locked.get(facts.kind);
	const p = now.compiled.of(facts);
	if (p?.invalid !== undefined) return { key: "policyInvalid", by: p.invalid.by };
	if (p?.make.rule === "none") return { key: "policyNoMake", by: p.make.by };
	if (p?.make.rule === "listed") return { key: "policyNotListed", by: p.make.by };
	return lock === undefined ? undefined : { key: "policyLocked", by: lock.by };
}

/**
 * What a caller of `audience` with role `role` in a workspace of workspace kind `here` may make there (see the file's
 * head); `livesHere` says whether a thing of an `override` kind lives there already.
 */
export function makesOf(
	catalog: MakeCatalog,
	here: KindName,
	role: Role,
	audience: Audience,
	livesHere: (kind: KindName) => boolean,
): Makes {
	if (role === "none") return NO_MAKES;
	// A workspace whose kind no plugin registers may be a leaf: it holds no workspaces (as the tree's write says).
	const holdsWorkspaces = catalog.workspaceKind(here)?.leaf === false;
	const makes: KindName[] = [];
	for (const kind of catalog.kinds) {
		if (makeRefusalOf(kind, role, audience, holdsWorkspaces, livesHere(kind.name)) === undefined)
			makes.push(kind.name);
	}
	return makes;
}

/** No kinds: what a caller without a role may make. */
const NO_MAKES: Makes = [];

/**
 * Whether a caller of `audience` with role `role` may make `kind` in a workspace that holds workspaces or not (its
 * `make`, its `for`, a tick for agents, a workspace kind and an `appliesOnlyBelow` kind only where workspaces are
 * held): what `makesOf` offers and a make's commit checks, but the one-here rule.
 */
export function mayMakeKind(kind: CatalogKind, role: Role, audience: Audience, holdsWorkspaces: boolean): boolean {
	return makeRefusalOf(kind, role, audience, holdsWorkspaces, false) === undefined;
}

/**
 * Why a caller may not make a kind, as a refused make names it (the things layer's message key; the rung it needs
 * for `makeNeedsRung`).
 */
export type MakeRefusal =
	| PolicyRefusal
	| {
			readonly key:
				| "mayNotMake"
				| "makePeopleOnly"
				| "makeAgentsNoUse"
				| "leafHoldsNoWorkspaces"
				| "appliesOnlyBelow"
				| "oneHere";
	  }
	| { readonly key: "makeNeedsRung"; readonly rung: Rung };

/** Why the installed policy refuses a kind's make, and the layer that does (a message key of the things layer's). */
export type PolicyRefusal = {
	readonly key: "policyInvalid" | "policyNoMake" | "policyNotListed" | "policyLocked";
	readonly by: ConfigLayer;
};

/**
 * Why a caller of `audience` with role `role` may not make `kind` (`undefined`: none, or a kind no plugin registers)
 * in a workspace that holds workspaces or not, `oneHere` whether one of it lives there (refused for an `override`
 * kind, one per place): no `make` (only its plugin makes it) or no role there; people only; agents and a kind giving
 * agents no tick; a workspace kind in a leaf; an `appliesOnlyBelow` kind there; a rung below `make.atLeast`; one here
 * already. The order is the order of the rules' reasons: the first that holds names the refusal.
 */
export function makeRefusalOf(
	kind: CatalogKind | undefined,
	role: Role,
	audience: Audience,
	holdsWorkspaces: boolean,
	oneHere: boolean,
): MakeRefusal | undefined {
	if (kind?.policy !== undefined) return kind.policy;
	const make = kind?.make;
	if (kind === undefined || make === undefined || role === "none") return { key: "mayNotMake" };
	if (!covers(make.for, audience)) return { key: make.for === "people" ? "makePeopleOnly" : "mayNotMake" };
	if (audience === "agents" && !kind.agents) return { key: "makeAgentsNoUse" };
	if (kind.kind === "workspace" && !holdsWorkspaces) return { key: "leafHoldsNoWorkspaces" };
	if (kind.kind === "thing" && kind.appliesOnlyBelow && !holdsWorkspaces) return { key: "appliesOnlyBelow" };
	if (!reaches(role, make.atLeast[audience])) return { key: "makeNeedsRung", rung: make.atLeast[audience] };
	if (kind.kind === "thing" && kind.override && oneHere) return { key: "oneHere" };
	return undefined;
}

/**
 * The kinds whose policy refusal differs between catalogs `a` and `b` of the same registrations; `undefined` when they
 * differ in anything else (another registration: every reader asked, `World.catalogChanged`).
 */
export function policyChangesOf(a: MakeCatalog, b: MakeCatalog): ReadonlySet<KindName> | undefined {
	if (a.kinds.length !== b.kinds.length) return undefined;
	const changed = new Set<KindName>();
	for (let i = 0; i < a.kinds.length; i++) {
		const x = a.kinds[i]!;
		const y = b.kinds[i]!;
		if (x.name !== y.name || x.agents !== y.agents || !sameMake(x.make, y.make)) return undefined;
		if (
			x.kind === "thing"
				? y.kind !== "thing" || x.override !== y.override || x.appliesOnlyBelow !== y.appliesOnlyBelow
				: y.kind !== "workspace" || x.workspace.leaf !== y.workspace.leaf || x.workspace.agent !== y.workspace.agent
		)
			return undefined;
		if (x.policy?.key !== y.policy?.key || x.policy?.by !== y.policy?.by) changed.add(x.name);
	}
	return changed;
}

/** Whether two catalogs say the same of what `makes` reads: field by field. */
export function sameCatalog(a: MakeCatalog, b: MakeCatalog): boolean {
	return a === b || policyChangesOf(a, b)?.size === 0;
}

/** Whether two `make`s say the same: both absent, or the same `for` and rung per party kind. */
function sameMake(a: Make | undefined, b: Make | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.for === b.for && a.atLeast.people === b.atLeast.people && a.atLeast.agents === b.atLeast.agents;
}

/** Whether two `Makes` say the same, name by name. */
export function sameMakes(a: Makes, b: Makes): boolean {
	return a === b || (a.length === b.length && a.every((name, i) => name === b[i]));
}
