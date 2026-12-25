// The access rules: the questions the things layer's rules answer about one state of the tables (`rules.ts`,
// `role-at.ts`, `thing-rung.ts` over the caches): a caller's role at a workspace and on a thing there, their answer for
// a thing (its ticks by the kind's rung table), whether a thing is available there at all, whom the picker offers,
// where a caller and a party meet, and whether a caller passes a group's manager check. One rule set, two readers: the
// World asks it over the caches as adopted, with its memos (`world.ts`: what a workspace has available, and each
// caller's role per workspace); a write's step check asks it over the caches through its step (`tx.check`'s `read`: the
// group's earlier steps laid over them), with memos that live for that one check (`stepAccess`), never the World's
// (they follow adopted commits only). A role is a walk of keyed reads from the workspace up to Pi (3 to 5 in practice,
// target §11), never a read of what is below.

import type {
	CallerKey,
	Context,
	GroupId,
	KindName,
	PartyKey,
	ThingId,
	ThingOrWorkspaceId,
	WorkspaceId,
	WorkspacePath,
} from "@earendil-works/pi-roam/v1";
import type { Block } from "./block.ts";
import type { Reads, ThingLine, WorkspaceLine } from "./caches.ts";
import {
	asThing,
	asWorkspace,
	type Caller,
	callerKeyOf,
	type ManagedBy,
	NO_KIND,
	partyKey,
	partyOf,
	sessionOf,
} from "./contract.ts";
import { entriesOf, groupsOf, type PersonEntries, personOf } from "./entries.ts";
import type { KindFacts } from "./kind-facts.ts";
import type { Kinds } from "./lookup.ts";
import { type MakeCatalog, type MakeRefusal, type Makes, makeRefusalOf, makesOf, sameCatalog } from "./makes.ts";
import { thingsPlugin } from "./plugin.ts";
import { NO_ROLES, type OfferedRoles, offeredRoles } from "./plugin-roles.ts";
import { lockBlock, type PolicyNow, restrictionBlock, rowBlock } from "./policy.ts";
import {
	type CallerParties,
	NO_ROLE,
	type RoleAnswer,
	type RoleRowView,
	roleAt,
	type WalkRows,
	type WalkStep,
} from "./role-at.ts";
import {
	ABOVE_THE_ROOT,
	type Answer,
	accessHere,
	GONE,
	type KindsLookup,
	type ThingHere,
	thingAnswerOf,
	ticksOfRole,
	ticksThrough,
	type WorkspaceAccess,
} from "./rules.ts";
import { type Audience, type RungTable, ticksAt } from "./rung-table.ts";
import { admin, editor, type PartyRungs, participant, type Role, type Rung, reaches } from "./rungs.ts";
import { judgedOf } from "./runs-facts.ts";
import { CHANGING, NO_PARENT } from "./tables.ts";
import { homeWalkOf, type ThingSide, thingRole, thingSideOf } from "./thing-rung.ts";
import { isInternalTick, WORKSPACE_ITEM } from "./workspace.ts";

/** The telemetry names this module counts under, the things layer's (target §2, "Names"). */
const WORLD_MAKES = thingsPlugin.id("world-makes");

/** Each walk computing a caller's role at a workspace (a memo's miss): what the roles cost test counts. */
export const WORLD_ROLE_WALKS = thingsPlugin.id("world-role-walks");

/** What a caller may do with a group (`AccessRules.groupAccess`): change its members, see them, or nothing. */
export type GroupAccess = "change" | "see" | "none";

/**
 * Where `AccessRules.groupAccess` finds a caller meeting the group: at `meetings` (`Group`'s view, noting in `looked`
 * where its answer can change), `met` (the caller has found the group present where they are present: `Locate`'s
 * route through a group), or `none` (nowhere: its manager, a member or an owner only; `Locate`'s group at its home).
 */
export type GroupMeeting =
	| { readonly kind: "meetings"; readonly meetings: ReadonlySet<WorkspaceId>; readonly looked: Set<WorkspaceId> }
	| { readonly kind: "met" }
	| { readonly kind: "none" };

/**
 * Who asks, as the rules read them once per question: their key (a caller's `callerKey`, or a list viewer's own, what
 * their memoized roles are kept under), a person's entries (two keyed reads per group, made once per question), whether
 * it is the server (every tick everywhere), the parties they count as (none for the server) and whose rung table they
 * read (`people` or `agents`).
 */
export type Who = {
	readonly key: string;
	readonly entries: PersonEntries | undefined;
	readonly server: boolean;
	readonly parties: CallerParties | undefined;
	readonly audience: Audience;
};

/** The keys of the parties `who` counts as: a person's own and their groups', an agent's; none for the server. */
export function partyKeysOf(who: Who): readonly PartyKey[] {
	return who.parties === undefined ? [] : [who.parties.own as PartyKey, ...(who.parties.groups as PartyKey[])];
}

/** What a Share list's role is asked on: a thing, available in the list's workspace as `given` (or the workspace). */
export type ShareTarget = { readonly thing: ThingId; readonly given: ThingHere };

/** Where the callers' roles per workspace are kept between questions (the World's), or none for a one-shot check. */
export type RoleMemo = {
	get(key: string, workspace: WorkspaceId): RoleAnswer | undefined;
	set(who: Who, line: WorkspaceLine, role: RoleAnswer): void;
};

/**
 * What an asker's `makes` in a workspace were computed from: its role there, the `override` kinds living there and the
 * catalog. While all three stand the `makes` are reused (a `Gives` view's).
 */
export type MakesBasis = {
	readonly role: Role;
	readonly oneHere: ReadonlySet<KindName>;
	readonly catalog: MakeCatalog;
	readonly makes: Makes;
};

/** Where a caller's `makes` are kept between questions (a `Gives` view's), or none for a one-shot question. */
export type MakesMemo = { makes: MakesBasis | undefined };

/**
 * What a check inside a write's commit asks (`tx.check`, through the access rules over the step's reads): who a caller
 * is, their role at a workspace and on a thing there, the answer they get for a thing now, whether a thing is
 * available in a workspace at all (not hidden on its way there), what the picker offers, the group manager check; and
 * the reads themselves.
 */
export type Asks = {
	readonly reads: Reads;
	catalog(): MakeCatalog;
	who(caller: Caller): Who;
	/** What kind `kind` asks at a place to hide, show, move or remove one of its things (`undefined`: nothing). */
	placeAtLeast(kind: KindName): PartyRungs | undefined;
	roleAt(who: Who, workspace: WorkspaceId): RoleAnswer;
	roleOn(who: Who, workspace: WorkspaceId, thing: ThingId, given: ThingHere): RoleAnswer;
	answer(workspace: WorkspaceId, thing: ThingOrWorkspaceId, caller: Caller): Answer | undefined;
	available(workspace: WorkspaceId, thing: ThingOrWorkspaceId): ThingHere | undefined;
	newAgentsTicks(workspace: WorkspaceId, thing: ThingId): readonly string[];
	offering(who: Who, read?: () => void): Offering;
	offers(offering: Offering, key: PartyKey): boolean;
	meetings(keys: readonly PartyKey[], partyKey: PartyKey): ReadonlySet<WorkspaceId>;
	/**
	 * Whether `caller` passes group `group`'s manager check now (target §10; the group view's `change`, not live): the
	 * server always; Share (Admin) at the managing workspace for a workspace-managed group; an owner for one `people`
	 * manage; nobody here for a provider's or a plugin's. False for a group that doesn't exist.
	 */
	mayChange(group: GroupId, caller: Caller): boolean;
	/**
	 * The plugin roles offered at `workspace` (the kinds of every thing living there or coming down, hidden there too),
	 * or on `thing` there (its own kind's): `plugin-roles.ts`.
	 */
	rolesAt(workspace: WorkspaceId, thing: ThingId | undefined): OfferedRoles;
};

/**
 * The rung kind `kind` asks of `who` at `workspace` to hide or show, move or remove one of its things there
 * (`placeAtLeast`, target §3; an uninstalled kind's as recorded) when their role there falls short of it; `undefined`
 * when it asks none or they reach it. The one rule the commit's check (`placeCheck`) and the lists' row flag (`places`)
 * read, so a page offers exactly what the write accepts.
 */
export function placeShortfall(
	asks: Pick<Asks, "placeAtLeast" | "roleAt">,
	who: Who,
	workspace: WorkspaceId,
	kind: KindName,
): Rung | undefined {
	const needed = asks.placeAtLeast(kind)?.[who.audience];
	return needed === undefined ? undefined : shortOf(needed, asks.roleAt(who, workspace).role);
}

/** `needed` where `role` falls short of it (`placeShortfall`, for a caller whose role at the place is read already). */
export function shortOf(needed: Rung, role: Role): Rung | undefined {
	return role !== "none" && reaches(role, needed) ? undefined : needed;
}

/**
 * Where the picker offers a caller parties from (`AccessRules.offering`): who they are, the places where they are
 * present by a row of theirs, in path order, and the topmost of those.
 */
export type Offering = {
	readonly who: Who;
	readonly places: readonly WorkspaceLine[];
	readonly roots: readonly WorkspaceLine[];
};

/**
 * What the access rules read: the tables, the kinds, the installed policy and the Make catalog now, what a workspace
 * has available.
 */
export type AccessRulesSources = {
	readonly reads: Reads;
	readonly kinds: () => Kinds;
	readonly policy: () => PolicyNow;
	readonly catalog: () => MakeCatalog;
	readonly accessOf: (workspace: WorkspaceId) => WorkspaceAccess;
	/** The callers' roles per workspace kept between questions (the World's), or none. */
	readonly memo: RoleMemo | undefined;
	/**
	 * Who each caller is, by caller key, kept for one step check's questions (its reads are one snapshot); none: made
	 * per question (the World's reads change between them).
	 */
	readonly whos?: Map<CallerKey, Who>;
	/** What its own work (counters) runs under. */
	readonly context: Context;
};

/**
 * Each cached row's restrictions' judgement under a snapshot, with the registration it was made under: keyed by the
 * snapshot first, so a superseded one goes with its judgements, however long the rows it judged live.
 */
const BLOCKED = new WeakMap<
	PolicyNow,
	WeakMap<ThingLine, { readonly facts: KindFacts; readonly block: Block | undefined }>
>();

/** No row at a place or on a thing: one map every such step shares (most things have none). */
const NO_PARTY_ROWS: ReadonlyMap<string, RoleRowView> = new Map();

/** The server's role: Admin everywhere (trusted server code). */
const SERVER_ROLE: RoleAnswer = { role: admin, extras: [], decided: null };

/** A new session's own agents' role in their session: Editor (the system's row the make writes). */
const NEW_AGENTS_IN_SESSION: RoleAnswer = { role: editor, extras: [], decided: null };

/** A new session's own agents' role on what comes down to it: Editor capped at Participant (rule (c)). */
const NEW_AGENTS_ON_THINGS: RoleAnswer = { role: participant, extras: [], decided: null };

/** No elevation anywhere: a walk over role rows alone (`AccessRules.grantedRole`). */
const NOT_ELEVATED: WalkRows["elevated"] = () => false;

/** The access rules over one read of the tables (see the file's head). */
export class AccessRules implements Asks {
	readonly reads: Reads;
	readonly #s: AccessRulesSources;
	/** The one key a line is read by (reads are synchronous): no key made per read, a comparison's walk included. */
	readonly #lineKey: { workspace: WorkspaceId } = { workspace: NO_PARENT };

	constructor(sources: AccessRulesSources) {
		this.reads = sources.reads;
		this.#s = sources;
	}

	/** The Make catalog in use (the registered kinds as the Make rules read them). */
	catalog(): MakeCatalog {
		return this.#s.catalog();
	}

	/** What workspace `workspace` has available. */
	accessOf(workspace: WorkspaceId): WorkspaceAccess {
		return this.#s.accessOf(workspace);
	}

	rolesAt(workspace: WorkspaceId, thing: ThingId | undefined): OfferedRoles {
		const kinds = this.#s.kinds();
		const info = (kind: KindName) => kinds.info(kind);
		if (thing !== undefined) {
			const row = this.reads.things.get({ thing });
			return row === undefined ? NO_ROLES : offeredRoles([row.kind], info);
		}
		const here = new Set<KindName>();
		for (const { kind } of this.accessOf(workspace).things.values()) here.add(kind);
		// Hidden here (by a switch here, or a quiet place) still counts: what the workspace right above has, before this
		// place's switches (as a Hide holder's listing reads it); what stops higher up doesn't.
		const parent = this.#line(workspace)?.parent ?? NO_PARENT;
		if (parent !== NO_PARENT) for (const { kind } of this.accessOf(parent).things.values()) here.add(kind);
		return offeredRoles(here, info);
	}

	/** Who `caller` is for one question (for a step check's every question): a person's entries read once. */
	who(caller: Caller): Who {
		const key = callerKeyOf(caller);
		const kept = this.#s.whos?.get(key);
		if (kept !== undefined) return kept;
		const who = this.#whoOf(caller, key);
		this.#s.whos?.set(key, who);
		return who;
	}

	/** The kinds' `placeAtLeast` as these rules read the kinds (an uninstalled kind's as recorded). */
	placeAtLeast(kind: KindName): PartyRungs | undefined {
		return this.#s.kinds().placeAtLeast(kind);
	}

	/** Who `caller` (of caller key `key`) is (see `who`). */
	#whoOf(caller: Caller, key: CallerKey): Who {
		switch (caller.kind) {
			case "person": {
				const entries = personOf(this.reads, caller.person);
				const parties = { own: partyKey(caller), groups: entries.groups };
				return { key, entries, server: false, parties, audience: "people" };
			}
			case "agent":
				return {
					key,
					entries: undefined,
					server: false,
					parties: { own: partyKey(caller), groups: [] },
					audience: "agents",
				};
			case "server":
				return { key, entries: undefined, server: true, parties: undefined, audience: "people" };
		}
	}

	/** Workspace `workspace`'s line now (`undefined`: none), read by the reused key. */
	#line(workspace: WorkspaceId): WorkspaceLine | undefined {
		this.#lineKey.workspace = workspace;
		return this.reads.workspaces.get(this.#lineKey);
	}

	/**
	 * `who`'s role at `workspace` (target §11, `roleAt`): the server's Admin; none where it doesn't exist or a line above
	 * is cut; the parent's where the workspace isn't Private and holds no row of their parties (the walk from it would
	 * read nothing more: a session under a project costs its own keyed reads); else the walk up to Pi (counted:
	 * `WORLD_ROLE_WALKS`). Memoized where the memo keeps it.
	 */
	roleAt(who: Who, workspace: WorkspaceId): RoleAnswer {
		const parties = who.parties;
		if (parties === undefined) return SERVER_ROLE;
		const memo = this.#s.memo;
		const kept = memo?.get(who.key, workspace);
		if (kept !== undefined) return kept;
		const line = this.#line(workspace);
		let role: RoleAnswer;
		if (line === undefined) role = NO_ROLE;
		else if (!line.private && line.parent !== NO_PARENT && !this.#rowsAt(workspace, parties))
			role = this.roleAt(who, line.parent);
		else {
			const walk = this.walkOf(workspace);
			role = walk === undefined ? NO_ROLE : this.#walk(parties, walk);
		}
		if (line !== undefined) memo?.set(who, line, role);
		return role;
	}

	/** Whether a role row or an elevation at `at` names one of `parties`. */
	#rowsAt(at: ThingOrWorkspaceId, parties: CallerParties): boolean {
		return this.#partyRowsAt(at, parties).size > 0 || this.#elevatedAt(at, parties);
	}

	/**
	 * Whether an elevation at `at` names one of `parties` (never on a thing): the place's elevations scanned when they
	 * are fewer than the parties, else a keyed read per party (the smaller side, as `#partyRowsAt`).
	 */
	#elevatedAt(at: ThingOrWorkspaceId, parties: CallerParties): boolean {
		const here = this.reads.elevations.index("here").get(asWorkspace(at));
		if (here.size === 0) return false;
		if (here.size <= parties.groups.length + 1) {
			for (const { partyKey: key } of here.values()) {
				if (key === parties.own || parties.groups.includes(key)) return true;
			}
			return false;
		}
		if (this.elevated(at, parties.own as PartyKey)) return true;
		return parties.groups.some((key) => this.elevated(at, key as PartyKey));
	}

	/** Whether a live elevation of party `key` stands at `at` (a walk's step: a workspace, or a thing that has none). */
	elevated(at: ThingOrWorkspaceId, key: PartyKey): boolean {
		return this.reads.elevations.get({ at: asWorkspace(at), partyKey: key }) !== undefined;
	}

	/** `elevated` as a walk reads it (`WalkRows.elevated`): steps and parties named by the keys rows are stored under. */
	readonly elevatedStep = (at: string, key: string): boolean =>
		this.elevated(at as ThingOrWorkspaceId, key as PartyKey);

	/**
	 * `parties`' rows at `at`, by party key: the place's rows scanned when they are fewer than the parties, else a keyed
	 * read per party, so a step costs the smaller of the two (a person in many groups at a place of few rows, or one
	 * party at a place of many).
	 */
	#partyRowsAt(at: ThingOrWorkspaceId, parties: CallerParties): ReadonlyMap<string, RoleRowView> {
		const roles = this.reads.roles;
		const here = roles.index("here").get(at);
		if (here.size === 0) return NO_PARTY_ROWS;
		const found = new Map<string, RoleRowView>();
		if (here.size <= parties.groups.length + 1) {
			for (const row of here.values()) {
				if (row.partyKey === parties.own || parties.groups.includes(row.partyKey)) found.set(row.partyKey, row);
			}
			return found;
		}
		for (const key of [parties.own, ...parties.groups]) {
			const row = roles.get({ at, partyKey: key as PartyKey });
			if (row !== undefined) found.set(key, row);
		}
		return found;
	}

	/**
	 * `who`'s role on thing `thing`, available in `workspace` as `given` (rule (c), `thing-rung.ts`): its own side (its
	 * place's role, with a row on the thing as the first step when one names their parties) and, opened from below its
	 * place, `workspace`'s.
	 */
	roleOn(who: Who, workspace: WorkspaceId, thing: ThingId, given: ThingHere): RoleAnswer {
		if (who.parties === undefined) return SERVER_ROLE;
		const side = this.#thingSide(who, who.parties, thing, given.at);
		if (given.at === workspace) return thingRole(side, { kind: "home" });
		return thingRole(side, { kind: "below", through: this.roleAt(who, workspace) });
	}

	/**
	 * Whether `who` gets a tick on thing `thing` of kind `kind` at `place`, where it lives (rule (c) with X = L): their
	 * role there, a row on the thing itself counted first, looked up in the kind's rung table. The rule of `ThingPlace`
	 * (`placedOf`) and of a Selection's things; device policy is each caller's to ask (`blocked`). One index read of the
	 * thing's own rows besides their role at its place; a walk of its own only where one of them is theirs.
	 */
	letInAtPlace(who: Who, place: WorkspaceId, thing: ThingId, kind: KindName): boolean {
		const { role, extras } = this.roleOn(who, place, thing, { kind, at: place });
		return role !== "none" && ticksAt(this.#s.kinds().tableOf(kind), role, who.audience, extras).size > 0;
	}

	/** Whether `who` is present at `workspace`: a role there other than none (target §11: presence is a role). */
	presentAt(workspace: WorkspaceId, who: Who): boolean {
		return this.roleAt(who, workspace).role !== "none";
	}

	/** The answer `caller` gets for `thing` in `workspace` now (`undefined`: nothing). */
	answer(workspace: WorkspaceId, thing: ThingOrWorkspaceId, caller: Caller): Answer | undefined {
		const who = this.who(caller);
		const access = this.accessOf(workspace);
		if (access.own === thing) return this.ownAnswer(workspace, access.own, who);
		// Not the workspace's own: a thing's id.
		const id = asThing(thing);
		const given = access.things.get(id);
		if (given === undefined) return undefined;
		return this.thingAnswer(workspace, id, given, this.depths(workspace), who);
	}

	/** Thing `thing` as available in `workspace` (living there or coming down, not hidden on its way); else none. */
	available(workspace: WorkspaceId, thing: ThingOrWorkspaceId): ThingHere | undefined {
		// A workspace's own id is no thing available in it.
		return this.accessOf(workspace).things.get(asThing(thing));
	}

	/**
	 * The ticks a new session's own agents, made right below `workspace`, get on `thing` there (a session's `requires`,
	 * checked before its own row exists): Editor of their session, so Participant on what comes down (rule (c)) and the
	 * `here` ticks of Editor there, their rung table's for agents; none for a thing not available there.
	 */
	newAgentsTicks(workspace: WorkspaceId, thing: ThingId): readonly string[] {
		const given = this.available(workspace, thing);
		if (given === undefined) return [];
		const row = this.reads.things.get({ thing });
		if (row === undefined || this.blocked(row) !== undefined) return [];
		return ticksThrough(this.#s.kinds().tableOf(given.kind), NEW_AGENTS_ON_THINGS, NEW_AGENTS_IN_SESSION, "agents");
	}

	/**
	 * The answer for `thing`, available in `workspace` as `given` (its ancestors at `depths`), as leave to act: the ticks
	 * `who`'s role on it gives (the server's: Admin's for people), its name from the cache; none for a thing the policy
	 * blocks now (no answer at all, not even Read: option (c), target §4 "Policy").
	 */
	thingAnswer(
		workspace: WorkspaceId,
		thing: ThingId,
		given: ThingHere,
		depths: ReadonlyMap<WorkspaceId, number>,
		who: Who,
	): Answer | undefined {
		const row = this.reads.things.get({ thing });
		// A link's thing is there in the same commit (the store writes both); a thing gone is answered for by nobody.
		if (row === undefined || this.blocked(row) !== undefined) return undefined;
		return this.#answerOf(workspace, row, given, depths, who);
	}

	/**
	 * The answer for `thing` as a list shows it (`thingAnswer` for listing only): the same, but a thing of a kind no
	 * plugin registers keeps its recorded answer (at version 0: listed as unavailable, never leave to act).
	 */
	listedThingAnswer(
		workspace: WorkspaceId,
		thing: ThingId,
		given: ThingHere,
		depths: ReadonlyMap<WorkspaceId, number>,
		who: Who,
	): Answer | undefined {
		const row = this.reads.things.get({ thing });
		if (row === undefined) return undefined;
		const block = this.blocked(row);
		if (block !== undefined && block.reason !== "unregistered") return undefined;
		return this.#answerOf(workspace, row, given, depths, who);
	}

	/**
	 * The answer for `row`'s thing, available in `workspace` as `given`, by `who`'s role on it; opened through a place
	 * below its own, with the `here` ticks of their role at `workspace` too (`ticksThrough`).
	 */
	#answerOf(
		workspace: WorkspaceId,
		row: ThingLine,
		given: ThingHere,
		depths: ReadonlyMap<WorkspaceId, number>,
		who: Who,
	): Answer | undefined {
		const kinds = this.#s.kinds();
		const ticks = this.#ticksOn(who, workspace, row.thing, given, kinds.tableOf(given.kind));
		return thingAnswerOf(given.kind, ticks, depths.get(given.at) ?? 0, row.name, kinds);
	}

	/**
	 * The ticks `who` gets on `thing`, available in `workspace` as `given`, by rung table `table`: `roleOn`'s, and
	 * through a place below its own the `here` ticks of their role at `workspace` (`ticksThrough`, computed each time).
	 * `roleOn` reads that role already (rule (c)'s cap); reading it again here is `roleAt`'s memo lookup where a memo
	 * keeps roles (the World's, a step check's), a second walk for a one-shot question without one.
	 */
	#ticksOn(who: Who, workspace: WorkspaceId, thing: ThingId, given: ThingHere, table: RungTable): string[] {
		const role = this.roleOn(who, workspace, thing, given);
		if (given.at === workspace) return ticksOfRole(table, role, who.audience);
		return ticksThrough(table, role, this.roleAt(who, workspace), who.audience);
	}

	/**
	 * Why `row`'s thing gives nothing now (`undefined`: admitted; `policy.ts` `rowBlock`): a lock's part read on every
	 * call (two map reads), the rest memoized per snapshot, row and registration (two map reads once judged).
	 */
	blocked(row: ThingLine): Block | undefined {
		const now = this.#s.policy();
		const facts = this.#s.kinds().facts(row.kind);
		const judged = judgedOf(row);
		if (judged.runsState === CHANGING || facts === undefined) return rowBlock(now, facts, judged);
		const lock = lockBlock(now, facts.kind, row.thing);
		if (lock !== undefined) return lock;
		let judgedUnder = BLOCKED.get(now);
		if (judgedUnder === undefined) {
			judgedUnder = new WeakMap();
			BLOCKED.set(now, judgedUnder);
		}
		const memo = judgedUnder.get(row);
		if (memo !== undefined && memo.facts === facts) return memo.block;
		const block = restrictionBlock(now, facts, judged);
		judgedUnder.set(row, { facts, block });
		return block;
	}

	/** How far above `workspace` each of its ancestors is: itself 0, its parent 1, ... */
	depths(workspace: WorkspaceId): ReadonlyMap<WorkspaceId, number> {
		const depths = new Map<WorkspaceId, number>();
		for (let at = workspace, depth = 0; at !== NO_PARENT; at = this.#line(at)?.parent ?? NO_PARENT, depth++) {
			depths.set(at, depth);
		}
		return depths;
	}

	/**
	 * `who`'s role on workspace `workspace` itself, where they are present there (target §8: presence is a role):
	 * `undefined` where they have none, or the workspace gives nothing (`own`: its `WorkspaceAccess.own`, which names it
	 * only while its line and every line above it are live). The one presence rule of every reader of a workspace's own
	 * answer (`ownAnswer`: `Gives`, `Workspace`'s admission) and of a `TargetNames` row (`target-names-view.ts`).
	 */
	ownRole(workspace: WorkspaceId, own: WorkspaceId | undefined, who: Who): RoleAnswer | undefined {
		if (own !== workspace) return undefined;
		const role = this.roleAt(who, workspace);
		return role.role === "none" ? undefined : role;
	}

	/**
	 * The answer `who` gets on workspace `workspace` itself (target §8), given its `WorkspaceAccess.own` (`own`):
	 * `undefined` where they aren't present (`ownRole`); else the `Workspace` ticks their rung has (the internal ones
	 * apart: `present` for everyone present, `make` while `makes` offers anything), the workspaces above it they are
	 * present in (item 96), and what they may make there (reused from `memo` while its basis stands).
	 */
	ownAnswer(workspace: WorkspaceId, own: WorkspaceId | undefined, who: Who, memo?: MakesMemo): Answer | undefined {
		const role = this.ownRole(workspace, own, who);
		if (role === undefined) return undefined;
		const line = this.#line(workspace)!;
		const makes = this.#makes(workspace, line.kind, role.role, who.audience, memo);
		// The server reads the people table, but raises through Things, not as a signed-in person.
		const ticks = ticksOfRole(WORKSPACE_ITEM.value.table, role, who.audience).filter(
			(tick) => !isInternalTick(tick) && !(who.server && tick === "request"),
		);
		ticks.push("present");
		if (makes.length > 0) ticks.push("make");
		ticks.sort();
		const above: WorkspaceId[] = [];
		for (let at = line.parent; at !== NO_PARENT; ) {
			if (this.presentAt(at, who)) above.push(at);
			at = this.#line(at)!.parent;
		}
		const { name: kind, contract } = WORKSPACE_ITEM.value;
		return { kind, version: contract.version, ticks, depth: 0, name: line.name, implements: NO_KIND, above, makes };
	}

	/**
	 * The walk from `workspace` up to Pi (each line's Private flag); `undefined` where `workspace` doesn't exist or a line
	 * above is gone (a removal under way: nothing counts below a cut line).
	 */
	walkOf(workspace: WorkspaceId): WalkStep[] | undefined {
		const walk: WalkStep[] = [];
		for (let at = workspace; at !== NO_PARENT; ) {
			const line = this.#line(at);
			if (line === undefined) return undefined;
			walk.push({ at, private: line.private });
			at = line.parent;
		}
		return walk;
	}

	/**
	 * Where the picker offers `who` parties from (target §10, §14): the places where a row of their parties makes them
	 * present, in path order, and the topmost of them. Keyed reads of their role rows and lines; `read` is called for
	 * each role row read (a caller counting its work: `RolePlaces`' grants).
	 */
	offering(who: Who, read?: () => void): Offering {
		const places: WorkspaceLine[] = [];
		const seen = new Set<string>();
		for (const line of this.#linesOf(partyKeysOf(who), read)) {
			if (seen.has(line.workspace) || !this.presentAt(line.workspace, who)) continue;
			seen.add(line.workspace);
			places.push(line);
		}
		places.sort((a, b) => (a.pathText < b.pathText ? -1 : a.pathText > b.pathText ? 1 : 0));
		const roots: WorkspaceLine[] = [];
		// In path order a place below another comes right after it: one pass keeps the topmost.
		for (const line of places) {
			const last = roots.at(-1);
			if (last === undefined || !line.pathText.startsWith(last.pathText)) roots.push(line);
		}
		return { who, places, roots };
	}

	/**
	 * Whether the picker offers party `key` from `offering` (target §10): present by a row of its own somewhere the
	 * caller is present, read by key, never by walking the region: at one of the topmost places (where it comes from
	 * above), at a workspace where it has a row and the caller is present, or at one of the caller's places below such a
	 * workspace (where it comes down to): a party present where the caller is present is present at one of these. The
	 * agents list decides the same for all its candidates at once (`agents-offer.ts`).
	 */
	offers({ who, places, roots }: Offering, key: PartyKey): boolean {
		for (const root of roots) if (this.#partyPresentAt(root.workspace, key)) return true;
		for (const line of this.#linesOf([key])) {
			if (this.presentAt(line.workspace, who) && this.#partyPresentAt(line.workspace, key)) return true;
			for (let i = firstUnder(places, line.pathText); i < places.length; i++) {
				const place = places[i]!;
				if (!place.pathText.startsWith(line.pathText)) break;
				if (this.#partyPresentAt(place.workspace, key)) return true;
			}
		}
		return false;
	}

	mayChange(group: GroupId, caller: Caller): boolean {
		if (caller.kind === "server") return true;
		const managedBy = this.reads.groups.get({ group })?.managedBy;
		return managedBy !== undefined && this.manages(managedBy, this.who(caller), new Set());
	}

	/**
	 * Where the party with key `partyKey` can be present for a caller whose parties have keys `keys`: for each workspace a
	 * row of the caller's parties sits at and each the party's sits at, on one line, the deeper of the two. A party is
	 * present below its row only where nothing stops it on the way down, and so is the caller; so if they meet anywhere
	 * below that workspace, they meet there too. Keyed reads of their role rows and lines.
	 */
	meetings(keys: readonly PartyKey[], partyKey: PartyKey): ReadonlySet<WorkspaceId> {
		const roots = [...this.#linesOf(keys)];
		const entries = [...this.#linesOf([partyKey])];
		const meets = new Set<WorkspaceId>();
		for (const root of roots) {
			for (const entry of entries) {
				if (entry.pathText.startsWith(root.pathText)) meets.add(entry.workspace);
				else if (root.pathText.startsWith(entry.pathText)) meets.add(root.workspace);
			}
		}
		return meets;
	}

	/**
	 * The manager check (target §10): for a workspace-managed group, Share (Admin) at the managing workspace; for one
	 * `people` manage, an owner; for a provider's or a plugin's, nobody here. Notes where it looked.
	 */
	manages(managedBy: ManagedBy, who: Who, looked: Set<WorkspaceId>): boolean {
		switch (managedBy.kind) {
			case "workspace":
				looked.add(managedBy.workspace);
				return this.roleAt(who, managedBy.workspace).role === admin;
			case "people":
				return who.entries?.owner === true;
			default:
				return false;
		}
	}

	/**
	 * What `who` may do with group `group` (target §10), the one judgement `Group`'s admission and `Locate`'s route
	 * through a group share, for every principal: the server and its manager `change`; an agent that doesn't manage it
	 * (it has no person's entries) `none`; a person who is an owner, a member, or present where the group is present
	 * where they meet `see`, else `none`. Where they meet is `meeting`'s: `Group`'s view looks at its meetings and notes
	 * in `looked` where its answer can change (the meeting that gave `see`, else every one); `Locate` has met them
	 * already (`met`), or looks for none (`none`: its manager, a member or an owner only). `none` for a group that
	 * doesn't exist.
	 */
	groupAccess(group: GroupId, who: Who, meeting: GroupMeeting): GroupAccess {
		const managedBy = this.reads.groups.get({ group })?.managedBy;
		if (managedBy === undefined) return "none";
		if (who.server) return "change";
		const looked = meeting.kind === "meetings" ? meeting.looked : new Set<WorkspaceId>();
		if (this.manages(managedBy, who, looked)) return "change";
		const entries = who.entries;
		if (entries === undefined) return "none";
		if (meeting.kind === "met") return "see";
		const target = partyKey({ kind: "group", group });
		if (entries.owner || entries.groups.includes(target)) return "see";
		if (meeting.kind === "none") return "none";
		for (const at of meeting.meetings) {
			if (this.#partyPresentAt(at, target) && this.presentAt(at, who)) {
				meeting.looked.add(at);
				return "see";
			}
		}
		for (const at of meeting.meetings) meeting.looked.add(at);
		return "none";
	}

	/**
	 * The role of `parties` (`partiesOfKey`'s: a person with their groups, a group or a session's agents alone) at
	 * `workspace`, or on `on.thing` available there as `on.given` (rule (c)). Not memoized: Share's few rows.
	 */
	shareRole(parties: CallerParties, workspace: WorkspaceId, on: ShareTarget | undefined): RoleAnswer {
		const roles = this.reads.roles;
		return this.#shareRole(parties, workspace, on, (at, party) => roles.get({ at, partyKey: party }));
	}

	/**
	 * `shareRole` from the role rows alone, no elevation counted (target §11): what a party's rows give it, inherited ones
	 * included, which a write of one part of its row keeps and Share's row shows under an elevation.
	 */
	grantedRole(parties: CallerParties, workspace: WorkspaceId, on: ShareTarget | undefined): RoleAnswer {
		const roles = this.reads.roles;
		return this.#shareRole(
			parties,
			workspace,
			on,
			(at, party) => roles.get({ at, partyKey: party }),
			(walk) => walk,
			NOT_ELEVATED,
		);
	}

	/** `shareRole` as if the party's own row on its target (the thing, else the workspace) were gone: Share's "inherited". */
	inheritedRole(parties: CallerParties, workspace: WorkspaceId, on: ShareTarget | undefined): RoleAnswer {
		const roles = this.reads.roles;
		const target: ThingOrWorkspaceId = on?.thing ?? workspace;
		return this.#shareRole(parties, workspace, on, (at, party) =>
			at === target && party === parties.own ? undefined : roles.get({ at, partyKey: party }),
		);
	}

	/**
	 * The things at `workspace` implementing `implementing` that `who` is let in on and its own agents have a tick on
	 * now; none outside a session (no own agents' row there: no walk).
	 */
	agentsHere(workspace: WorkspaceId, implementing: KindName, who: Who): ThingId[] {
		const session = sessionOf(workspace);
		const key = partyKey({ kind: "agent", session });
		if (this.reads.roles.get({ at: workspace, partyKey: key }) === undefined) return [];
		const kinds = this.#s.kinds();
		const agents = this.who({ kind: "agent", session });
		const depths = this.depths(workspace);
		const working: ThingId[] = [];
		for (const [thing, given] of this.accessOf(workspace).things) {
			if (kinds.interfaceOf(given.kind) !== implementing) continue;
			if (this.thingAnswer(workspace, thing, given, depths, who) === undefined) continue;
			const ticks = this.thingAnswer(workspace, thing, given, depths, agents)?.ticks;
			if (ticks !== undefined && ticks.length > 0) working.push(thing);
		}
		return working;
	}

	/**
	 * `shareRole` as if `workspace` were Private: what the party keeps once rows from above stop there (Share's Private
	 * switch names those it takes out before it is turned on).
	 */
	whenPrivateRole(parties: CallerParties, workspace: WorkspaceId, on: ShareTarget | undefined): RoleAnswer {
		const roles = this.reads.roles;
		return this.#shareRole(
			parties,
			workspace,
			on,
			(at, party) => roles.get({ at, partyKey: party }),
			([here, ...above]) => (here === undefined ? [] : [{ at: here.at, private: true }, ...above]),
		);
	}

	/**
	 * `shareRole` over the role rows `rowOf` reads and the elevations `elevated` finds (the live ones by default), its
	 * walk from `workspace` taken as `walked` gives it.
	 */
	#shareRole(
		parties: CallerParties,
		workspace: WorkspaceId,
		on: ShareTarget | undefined,
		rows: (at: ThingOrWorkspaceId, party: PartyKey) => RoleRowView | undefined,
		walked: (walk: readonly WalkStep[]) => readonly WalkStep[] = (walk) => walk,
		elevated: WalkRows["elevated"] = this.elevatedStep,
	): RoleAnswer {
		// The walks name the places and parties they read by the keys rows are stored under.
		const rowOf: WalkRows = { row: (at, party) => rows(at as ThingOrWorkspaceId, party as PartyKey), elevated };
		const found = this.walkOf(workspace);
		const walk = found === undefined ? undefined : walked(found);
		if (walk === undefined) return NO_ROLE;
		this.#s.context.telemetry.metrics?.counter(WORLD_ROLE_WALKS).add(1);
		const through = roleAt(parties, walk, rowOf);
		if (on === undefined) return through;
		const place = on.given.at === workspace ? walk : this.walkOf(on.given.at);
		if (place === undefined) return NO_ROLE;
		const home = roleAt(parties, homeWalkOf(on.thing, place), rowOf);
		const own = [parties.own, ...parties.groups].flatMap((party) => rowOf.row(on.thing, party) ?? []);
		const opened = on.given.at === workspace ? ({ kind: "home" } as const) : ({ kind: "below", through } as const);
		return thingRole(thingSideOf(home, own), opened);
	}

	/** Whom party `key` counts as: a person with their groups, a group or a session's agents alone. */
	partiesOfKey(key: PartyKey): CallerParties {
		const party = partyOf(key);
		if (party.kind !== "person") return { own: key, groups: [] };
		return { own: key, groups: groupsOf(this.reads, party.person) };
	}

	/** Whether party `key` alone (its own rows, a group's not its members') has a role at `workspace`. */
	#partyPresentAt(workspace: WorkspaceId, key: PartyKey): boolean {
		const walk = this.walkOf(workspace);
		return walk !== undefined && this.#walk({ own: key, groups: [] }, walk).role !== "none";
	}

	/** `parties`' role over `walk` (counted: `WORLD_ROLE_WALKS`), each step's rows of theirs read once. */
	#walk(parties: CallerParties, walk: readonly WalkStep[]): RoleAnswer {
		this.#s.context.telemetry.metrics?.counter(WORLD_ROLE_WALKS).add(1);
		const steps = new Map<string, ReadonlyMap<string, RoleRowView>>();
		return roleAt(parties, walk, {
			row: (at, key) => {
				let rows = steps.get(at);
				if (rows === undefined) {
					rows = this.#partyRowsAt(at as ThingOrWorkspaceId, parties);
					steps.set(at, rows);
				}
				return rows.get(key);
			},
			elevated: this.elevatedStep,
		});
	}

	/**
	 * `who`'s side of thing `thing` (living at `place`, `thingSideOf`): their role at its place, or, when a row on the
	 * thing names one of their parties, the walk with the thing as its first step (`homeWalkOf`).
	 */
	#thingSide(who: Who, parties: CallerParties, thing: ThingId, place: WorkspaceId): ThingSide {
		const rows = this.#partyRowsAt(thing, parties);
		if (rows.size === 0) return thingSideOf(this.roleAt(who, place), rows.values());
		const walk = this.walkOf(place);
		return thingSideOf(walk === undefined ? NO_ROLE : this.#walk(parties, homeWalkOf(thing, walk)), rows.values());
	}

	/**
	 * Why `who` may not make kind `kind` in workspace `workspace` now (`makeRefusalOf`: what a refused make names),
	 * `undefined` when they may; a workspace that doesn't exist refuses as `mayNotMake`.
	 */
	makeRefusal(workspace: WorkspaceId, who: Who, kind: KindName): MakeRefusal | undefined {
		const line = this.#line(workspace);
		if (line === undefined) return { key: "mayNotMake" };
		const catalog = this.#s.catalog();
		return makeRefusalOf(
			catalog.kind(kind),
			this.roleAt(who, workspace).role,
			who.audience,
			catalog.workspaceKind(line.kind)?.leaf === false,
			this.reads.places.index("ofKind").get(workspace, kind).size > 0,
		);
	}

	/**
	 * What a caller of `audience` with role `role` may make in workspace `workspace` of workspace kind `here`: `memo`'s
	 * while its basis (that role, the `override` kinds living there, that catalog) stands, else computed and kept there.
	 */
	#makes(workspace: WorkspaceId, here: KindName, role: Role, audience: Audience, memo: MakesMemo | undefined): Makes {
		const catalog = this.#s.catalog();
		// One keyed read per `override` kind (a handful), not a walk of every thing living there (instructions add up).
		const oneHere = new Set<KindName>();
		for (const kind of catalog.overrides) {
			if (this.reads.places.index("ofKind").get(workspace, kind).size > 0) oneHere.add(kind);
		}
		const basis = memo?.makes;
		if (
			basis !== undefined &&
			basis.role === role &&
			sameCatalog(basis.catalog, catalog) &&
			sameSet(basis.oneHere, oneHere)
		) {
			return basis.makes;
		}
		const makes = makesOf(catalog, here, role, audience, (kind) => oneHere.has(kind));
		if (memo !== undefined) memo.makes = { role, oneHere, catalog, makes };
		this.#s.context.telemetry.metrics?.counter(WORLD_MAKES).add(1);
		return makes;
	}

	/**
	 * The lines of the workspaces the parties with keys `keys` have role rows or elevations at (rows on things and gone
	 * workspaces left out), read one at a time: a caller that stops at the first that decides (`offers`) reads no other.
	 * `read` is called for every role row read, also one left out.
	 */
	*#linesOf(keys: readonly PartyKey[], read?: () => void): Generator<WorkspaceLine> {
		for (const key of keys) {
			for (const { at, role } of this.reads.roles.index("byParty").get(key).values()) {
				read?.();
				if (role === "none") continue;
				const line = this.#line(at as WorkspaceId);
				if (line !== undefined) yield line;
			}
			for (const { at } of this.reads.elevations.index("byParty").get(key).values()) {
				const line = this.#line(at);
				if (line !== undefined) yield line;
			}
		}
	}
}

/**
 * What workspace `id` has available, computed from its entries, its parent's result (`accessOf`) and which kinds
 * override (`kinds`); `undefined` when it does not exist. The one computation the World memoizes and a check runs anew.
 */
export function computeAccess(
	reads: Reads,
	id: WorkspaceId,
	accessOf: (workspace: WorkspaceId) => WorkspaceAccess,
	kinds: Pick<KindsLookup, "overrides" | "lockedSeed">,
): { readonly access: WorkspaceAccess; readonly parent: WorkspaceId } | undefined {
	const entries = entriesOf(reads, id);
	if (entries === undefined) return undefined;
	const above = entries.parent === NO_PARENT ? ABOVE_THE_ROOT : accessOf(entries.parent);
	return { access: accessHere(above, entries, kinds), parent: entries.parent };
}

/**
 * A step check's `accessOf` over `reads`: each workspace on the paths it asks about computed once, kept for that one
 * check (a workspace that does not exist, or whose line above is cut, has nothing).
 */
export function stepAccess(
	reads: Reads,
	kinds: Pick<KindsLookup, "overrides" | "lockedSeed">,
): (workspace: WorkspaceId) => WorkspaceAccess {
	const known = new Map<WorkspaceId, WorkspaceAccess>();
	const accessOf = (id: WorkspaceId): WorkspaceAccess => {
		const kept = known.get(id);
		if (kept !== undefined) return kept;
		const access = computeAccess(reads, id, accessOf, kinds)?.access ?? GONE;
		known.set(id, access);
		return access;
	};
	return accessOf;
}

/**
 * A step check's role memo: each caller's role per workspace computed once, kept for that one check (its reads are
 * the step's, never the World's adopted ones).
 */
export function stepRoles(): RoleMemo {
	const known = new Map<string, Map<WorkspaceId, RoleAnswer>>();
	return {
		get: (key, workspace) => known.get(key)?.get(workspace),
		set: (who, { workspace }, role) => {
			let mine = known.get(who.key);
			if (mine === undefined) {
				mine = new Map();
				known.set(who.key, mine);
			}
			mine.set(workspace, role);
		},
	};
}

/** Whether two sets hold the same names. */
function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	if (a.size !== b.size) return false;
	for (const name of a) if (!b.has(name)) return false;
	return true;
}

/** The index of the first of `places` (in path order) at or below the path `pathText`. */
function firstUnder(places: readonly WorkspaceLine[], pathText: WorkspacePath): number {
	let low = 0;
	let high = places.length;
	while (low < high) {
		const mid = (low + high) >>> 1;
		if (places[mid]!.pathText < pathText) low = mid + 1;
		else high = mid;
	}
	return low;
}
