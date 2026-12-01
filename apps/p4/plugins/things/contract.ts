// The things plugin's shared contract data, which every kind and every host imports through `/v1`: the typed values
// its tables hold (who wrote something, whom a grant names, what a switch is about, who manages a group, where
// something comes from), the one function per value that makes its key column, and who calls a thing's object, as its
// admission hands the factory. A kind's own contract comes from `defineThing` (`kind.ts`); the workspace's from
// `workspace.ts`; the store's and the index's objects are server only (`contract.server.ts`).
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import { lit, obj, oneOf, type Static, str, type TickInfo, union } from "@earendil-works/p4/v1";

/** The workspace family's kind: every workspace's own thing is of it. */
export const WORKSPACE_KIND = "things.workspace";

/** The prefix of the things layer's reserved names: a kind's or tick's own name never holds it. */
export const RESERVED = "@";

/** Refuses a name with a `/` (Make ticks read `@make:<kind>`) or the reserved `@`. */
export function checkName(name: string, what: string): void {
	if (name.includes("/") || name.includes(RESERVED)) throw new Error(`${what} "${name}" may hold no "/" or "@"`);
}

/** Whom a tick can be given: the agents (the agents party, one session's agents), people, or both. */
export const TickFor = oneOf("agents", "people", "all");

/** Whom a tick can be given (see `TickFor`). */
export type TickFor = Static<typeof TickFor>;

/** Whether a tick for `given` may be given by (or to) one for `by`: `all` covers both audiences. */
export function covers(given: TickFor, by: TickFor | "people" | "agents"): boolean {
	return given === "all" || given === by;
}

/**
 * The declaration policy of ticks Chord can't know (target §3), for a kind's and an interface's alike (`what` names
 * it): every tick has a label and a name without `/` or `@`, none gives `name` (on every reference), and a tick gives
 * only ticks whose `for` (`forOf`: `undefined` for a member) covers its own: a people tick no agents-only tick, an
 * `all` tick only `all` ones.
 */
export function checkTicks(
	what: string,
	ticks: readonly TickInfo[],
	forOf: (tick: string) => TickFor | undefined,
): void {
	for (const { name, label, gives } of ticks) {
		checkName(name, `${what}: a tick's name`);
		if (label === undefined) throw new Error(`${what}.ticks.${name}: a tick needs a label`);
		if (gives.includes("name"))
			throw new Error(`${what}.ticks.${name}: "name" is on every reference, no tick gives it`);
		// Each declared tick has its `for`.
		const own = forOf(name)!;
		for (const given of gives) {
			const of = forOf(given);
			// A member given, not a tick: no audience of its own.
			if (of !== undefined && !covers(of, own)) {
				throw new Error(`${what}.ticks.${name}: gives "${given}", which is not for ${own}`);
			}
		}
	}
}

/** The things plugin's package name: the source of what it writes itself (Pi, the owner's person). */
export const THINGS_PLUGIN = "@earendil-works/p4-things";

/**
 * What wrote a row a cleanup may take back: a thing (a share, a bot: what it wrote goes with it), a sign-in provider,
 * a plugin. Automated sources only: what a person or an agent does by hand is no source's (`manual`).
 */
const THING_SOURCE = obj({ kind: lit("thing"), thing: str() });
const PROVIDER_SOURCE = obj({ kind: lit("provider"), name: str() });
const PLUGIN_SOURCE = obj({ kind: lit("plugin"), plugin: str() });
export const CleanupSource = union([THING_SOURCE, PROVIDER_SOURCE, PLUGIN_SOURCE]);

/** What a cleanup takes back the rows of (see `CleanupSource`). */
export type CleanupSource = Static<typeof CleanupSource>;

/**
 * Who wrote something or made it: an automated source (`CleanupSource`); `manual`, a person's or an agent's act by hand
 * (a put-in, a member added, a group made: it stays when its doer goes, and no cleanup reaches it); and, as who made a
 * thing or a person (`madeBy`, history), a person or a session's agent.
 */
export const Source = union([
	obj({ kind: lit("person"), person: str() }),
	obj({ kind: lit("agent"), session: str() }),
	obj({ kind: lit("manual") }),
	THING_SOURCE,
	PROVIDER_SOURCE,
	PLUGIN_SOURCE,
]);

/** Who wrote something (see `Source`). */
export type Source = Static<typeof Source>;

/**
 * Whom a grant names: everyone here (every person who counts as here; never an agent), the agents (of every session
 * here and below), one person, one group, or one session's agents by name.
 */
export const Party = union([
	obj({ kind: lit("everyone") }),
	obj({ kind: lit("agents") }),
	obj({ kind: lit("person"), person: str() }),
	obj({ kind: lit("group"), group: str() }),
	obj({ kind: lit("agent"), session: str() }),
]);

/** Whom a grant names (see `Party`). */
export type Party = Static<typeof Party>;

/** What a switch is about: a thing, or a party, from above. */
export const Item = union([obj({ kind: lit("thing"), thing: str() }), obj({ kind: lit("party"), party: Party })]);

/** What a switch is about (see `Item`). */
export type Item = Static<typeof Item>;

/**
 * Who changes a group's members (target §10): owners (`people`), one workspace (holders of Manage people there), a
 * thing (a share: its own guest group), a sign-in provider (only through `SignInFlow`), or a plugin.
 */
export const ManagedBy = union([
	obj({ kind: lit("people") }),
	obj({ kind: lit("workspace"), workspace: str() }),
	obj({ kind: lit("thing"), thing: str() }),
	obj({ kind: lit("provider"), name: str() }),
	obj({ kind: lit("plugin"), plugin: str() }),
]);

/** Who changes a group's members (see `ManagedBy`). */
export type ManagedBy = Static<typeof ManagedBy>;

/**
 * Who calls a thing's object, as data: a person, a session's agent, or the server (trusted server code). What a
 * kind's `implement` gets as `caller` (authors, names).
 */
export const Caller = union([
	obj({ kind: lit("person"), person: str() }),
	obj({ kind: lit("agent"), session: str() }),
	obj({ kind: lit("server") }),
]);

/** Who calls a thing's object (see `Caller`). */
export type Caller = Static<typeof Caller>;

/**
 * Where something comes from, as the caller may see it (the hidden-names rule, decision 96): here, a workspace above
 * they are present in (with its name), or above, unnamed.
 */
export const Origin = union([
	obj({ kind: lit("here") }),
	obj({ kind: lit("above"), workspace: str(), name: str() }),
	obj({ kind: lit("aboveUnnamed") }),
]);

/** Where something comes from (see `Origin`). */
export type Origin = Static<typeof Origin>;

/**
 * The caller key of `caller` (`person:<id>`, `worker:<session>`, `server`): what `callerKey` of `/v1/server` makes of
 * its principal, and what `Gives` and `Things.answerOf` take.
 */
export function callerKeyOf(caller: Caller): string {
	switch (caller.kind) {
		case "person":
			return `person:${caller.person}`;
		case "agent":
			return `worker:${caller.session}`;
		case "server":
			return "server";
	}
}

/** The admission data of every thing's object besides `granted`: who calls, and the thing's name. */
export const ThingAdmission = obj({ caller: Caller, name: str() });

/** The params of every thing's object: the workspace it is held in, and the thing. */
export const THING_PARAMS = { workspace: str(), thing: str() };

/** The key of `party`: what the tables store and every map in memory is keyed by. The only writer of such a text. */
export function partyKey(party: Party): string {
	switch (party.kind) {
		case "everyone":
		case "agents":
			return party.kind;
		case "person":
			return `person/${party.person}`;
		case "group":
			return `group/${party.group}`;
		case "agent":
			return `agent/${party.session}`;
	}
}

/** The party whose key (`partyKey`) is `key`: its inverse, for what the index keeps by key. */
export function partyOf(key: string): Party {
	if (key === "everyone" || key === "agents") return { kind: key };
	const at = key.indexOf("/");
	const id = key.slice(at + 1);
	switch (key.slice(0, at)) {
		case "person":
			return { kind: "person", person: id };
		case "group":
			return { kind: "group", group: id };
		default:
			return { kind: "agent", session: id };
	}
}

/**
 * The key of `source`; a thing's, a provider's and a plugin's are the same texts as `managedByKey` makes (a source's
 * cleanup finds the groups it manages by it).
 */
export function sourceKey(source: Source): string {
	switch (source.kind) {
		case "person":
			return `person/${source.person}`;
		case "agent":
			return `agent/${source.session}`;
		case "thing":
			return `thing/${source.thing}`;
		case "provider":
			return `provider/${source.name}`;
		case "plugin":
			return `plugin/${source.plugin}`;
		case "manual":
			return "manual";
	}
}

/** The key of `item`: a thing's `thing/<id>`, a party's its party key (no party key starts with `thing/`). */
export function itemKey(item: Item): string {
	return item.kind === "thing" ? `thing/${item.thing}` : partyKey(item.party);
}

/** The key of `by`: as `sourceKey` for a thing, a provider and a plugin, so a source's cleanup finds its groups. */
export function managedByKey(by: ManagedBy): string {
	switch (by.kind) {
		case "people":
			return "people";
		case "workspace":
			return `workspace/${by.workspace}`;
		default:
			return sourceKey(by);
	}
}
