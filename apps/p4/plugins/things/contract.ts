// The things plugin's shared contract data, which every kind and every host imports through `/v1`: the typed values
// its tables hold (who wrote something, whom a grant names, what a switch is about, who manages a group, where
// something comes from), the one function per value that makes its key column, and who calls a thing's object, as its
// admission hands the factory. A kind's own contract comes from `defineThing` (`kind.ts`); the workspace's from
// `workspace.ts`; the store's and the index's objects are server only (`contract.server.ts`).
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import {
	bool,
	type CallerKey,
	GroupId,
	type ItemKey,
	type JsonValue,
	type KindName,
	lit,
	type ManagedByKey,
	map,
	nul,
	num,
	obj,
	oneOf,
	type PartyKey,
	PersonId,
	PluginName,
	type PluginPath,
	type Schema,
	SessionId,
	type SourceKey,
	type Static,
	str,
	ThingId,
	type ThingOrWorkspaceId,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { thingsPlugin } from "./plugin.ts";

/** The things plugin's name: the source of what it writes itself (Pi, the owner's person). */
export const THINGS_PLUGIN: PluginName = thingsPlugin.name;

/** The `Workspace` contract's name: the kind a workspace's own tick rows are of (a workspace is no thing). */
export const WORKSPACE_KIND: KindName = thingsPlugin.kindName("workspace");

/** No kind: what names none where a kind name is asked (no interface implemented, a filter of every kind). */
export const NO_KIND = "" as KindName;

/** A person's page (`p4.things.person`): the token other plugins name it by. */
export const PersonView = thingsPlugin.view("person");

/** A group's page (`p4.things.group`): the token other plugins name it by. */
export const GroupView = thingsPlugin.view("group");

/** The prefix of the things layer's reserved names: a kind's or tick's own name never holds it. */
export const RESERVED = "@";

/** Whom a tick can be given: the agents (the agents party, one session's agents), people, or both. */
export const TickFor = oneOf("agents", "people", "all");

/** Whom a tick can be given (see `TickFor`). */
export type TickFor = Static<typeof TickFor>;

/**
 * Chord's name of the plugin that contributed registry row `item`: its folder's path in its root (Chord's registry rows
 * name it as text), what tells one contributor of a registry from another.
 */
export function pluginPathOf(item: { readonly plugin: string }): PluginPath {
	return item.plugin as PluginPath;
}

/**
 * The plugin that declared `name` (a kind's, a workspace kind's or an interface's): everything before its last dot,
 * as `plugin(...)` made it (a short name holds no dot). What stored rows name a plugin by (a source, a manager): the
 * declared name, never Chord's name of the plugin's folder.
 */
export function pluginOfName(name: KindName): PluginName {
	// A declared name's plugin part, as `plugin(...)` made the name from it.
	return name.slice(0, name.lastIndexOf(".")) as PluginName;
}

/**
 * What wrote a row a cleanup may take back: a thing (a share, a bot: what it wrote goes with it), a sign-in provider,
 * a plugin. Automated sources only: what a person or an agent does by hand is no source's (`manual`).
 */
const THING_SOURCE = obj({ kind: lit("thing"), thing: ThingId });
const PROVIDER_SOURCE = obj({ kind: lit("provider"), name: str() });
const PLUGIN_SOURCE = obj({ kind: lit("plugin"), plugin: PluginName });
export const CleanupSource = union([THING_SOURCE, PROVIDER_SOURCE, PLUGIN_SOURCE]);

/** What a cleanup takes back the rows of (see `CleanupSource`). */
export type CleanupSource = Static<typeof CleanupSource>;

/**
 * Who wrote something or made it: an automated source (`CleanupSource`); `manual`, a person's or an agent's act by hand
 * (a put-in, a member added, a group made: it stays when its doer goes, and no cleanup reaches it); and, as who made a
 * thing or a person (`madeBy`, history), a person or a session's agent.
 */
export const Source = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("manual") }),
	THING_SOURCE,
	PROVIDER_SOURCE,
	PLUGIN_SOURCE,
]);

/** Who wrote something (see `Source`). */
export type Source = Static<typeof Source>;

/**
 * Whether a membership row of `source` is one `Group.removeMember` takes: every source's but a provider's and a share's
 * (theirs to rewrite). The store's write and the group page's Remove ask the same.
 */
export function takenByRemoveMember(source: Source): boolean {
	return source.kind !== "provider" && source.kind !== "thing";
}

/**
 * Whom a grant names: everyone here (every person who counts as here; never an agent), the agents (of every session
 * here and below), one person, one group, or one session's agents by name.
 */
export const Party = union([
	obj({ kind: lit("everyone") }),
	obj({ kind: lit("agents") }),
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("group"), group: GroupId }),
	obj({ kind: lit("agent"), session: SessionId }),
]);

/** Whom a grant names (see `Party`). */
export type Party = Static<typeof Party>;

/** What a switch is about: a thing, or a party, from above. */
export const Item = union([obj({ kind: lit("thing"), thing: ThingId }), obj({ kind: lit("party"), party: Party })]);

/** What a switch is about (see `Item`). */
export type Item = Static<typeof Item>;

/**
 * Who changes a group's members (target §10): owners (`people`), one workspace (holders of Manage people there), a
 * thing (a share: its own guest group), a sign-in provider (only through `SignInFlow`), or a plugin.
 */
export const ManagedBy = union([
	obj({ kind: lit("people") }),
	obj({ kind: lit("workspace"), workspace: WorkspaceId }),
	obj({ kind: lit("thing"), thing: ThingId }),
	obj({ kind: lit("provider"), name: str() }),
	obj({ kind: lit("plugin"), plugin: PluginName }),
]);

/** Who changes a group's members (see `ManagedBy`). */
export type ManagedBy = Static<typeof ManagedBy>;

/**
 * Who calls a thing's object, as data: a person, a session's agent, or the server (trusted server code). What a
 * kind's `implement` gets as `caller` (authors, names).
 */
export const Caller = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("server") }),
]);

/** Who calls a thing's object (see `Caller`). */
export type Caller = Static<typeof Caller>;

/**
 * The caller key of `caller` (`person:<id>`, `worker:<session>`, `server`): what `callerKey` of `/v1/server` makes of
 * its principal, and what `Gives` and `Things.answerOf` take.
 */
export function callerKeyOf(caller: Caller): CallerKey {
	// The one writer of a caller key's text (with the base's `callerKey`, the same texts): the brand is made here.
	switch (caller.kind) {
		case "person":
			return `person:${caller.person}` as CallerKey;
		case "agent":
			return `worker:${caller.session}` as CallerKey;
		case "server":
			return "server" as CallerKey;
	}
}

/**
 * Workspace `workspace`'s id as a session's (a session's id is its workspace's): for a session workspace's line, or
 * for the agent party a workspace has should it be a session (what a removal or an archive clears).
 */
export function sessionOf(workspace: WorkspaceId): SessionId {
	return workspace as SessionId;
}

/**
 * `row`, a thing's or a workspace's id, read as a thing's: a workspace's id finds no thing, which is what a read by it
 * asks (the read decides which it is; the ids share one space).
 */
export function asThing(row: ThingOrWorkspaceId): ThingId {
	return row as ThingId;
}

/** `row`, a thing's or a workspace's id, read as a workspace's (see `asThing`). */
export function asWorkspace(row: ThingOrWorkspaceId): WorkspaceId {
	return row as WorkspaceId;
}

/** The admission data of every thing's object besides `granted`: who calls, and the thing's name. */
export const ThingAdmission = obj({ caller: Caller, name: str() });

/** The params of every thing's object: the workspace it is held in, and the thing. */
export const THING_PARAMS = { workspace: WorkspaceId, thing: ThingId };

/** No group: an invite's `group` when it joins none. */
export const NO_GROUP = "" as GroupId;

/** No person: an invite's `redeemedBy` while no new person waits on it, a list's asker that is no person. */
export const NO_PERSON = "" as PersonId;

/** The party keys of everyone present and of the agents (what `partyKey` writes for them). */
export const EVERYONE = "everyone" as PartyKey;
export const AGENTS = "agents" as PartyKey;

/**
 * The Agents party's caller key: what the World answers for every session's agents (`givesTo(self, ws,
 * AGENTS_CALLER)`).
 */
export const AGENTS_CALLER = "agents" as CallerKey;

/**
 * What a row asks of its viewers (its `attention`, target §14): nothing, it is working, it waits for someone, it
 * failed.
 */
export const ATTENTION = ["none", "working", "needs-you", "failed"] as const;

/** What a row asks of its viewers (see `ATTENTION`). */
export type Attention = (typeof ATTENTION)[number];

/**
 * A row's summary as a list shows it: the stored summary in its kind's summary in use (checked at its write), or none
 * (`null`: the kind declares none, or the row has not reported one yet).
 */
export const RowSummary = union([map(unknown() as Schema<JsonValue>), nul()]);

/** A row's summary as a list shows it (see `RowSummary`). */
export type RowSummary = Static<typeof RowSummary>;

/** The marks a reader has on a row, by mark: each mark's value (a flag, a number or a text). */
export const RowMarks = map(union([bool(), num(), str()]));

/** The marks a reader has on a row (see `RowMarks`). */
export type RowMarks = Static<typeof RowMarks>;

/** The key of `party`: what the tables store and every map in memory is keyed by. The only writer of such a text. */
export function partyKey(party: Party): PartyKey {
	// The brand is made here, on each case's text.
	switch (party.kind) {
		case "everyone":
			return EVERYONE;
		case "agents":
			return AGENTS;
		case "person":
			return `person/${party.person}` as PartyKey;
		case "group":
			return `group/${party.group}` as PartyKey;
		case "agent":
			return `agent/${party.session}` as PartyKey;
	}
}

/** The party whose key (`partyKey`) is `key`: its inverse, for what the index keeps by key. */
export function partyOf(key: PartyKey): Party {
	if (key === EVERYONE) return { kind: "everyone" };
	if (key === AGENTS) return { kind: "agents" };
	const at = key.indexOf("/");
	// The id `partyKey` wrote after the `/`, typed as it was (the key's text holds no type).
	const id = key.slice(at + 1);
	switch (key.slice(0, at)) {
		case "person":
			return { kind: "person", person: id as PersonId };
		case "group":
			return { kind: "group", group: id as GroupId };
		default:
			return { kind: "agent", session: id as SessionId };
	}
}

/**
 * The key of `source`; a thing's, a provider's and a plugin's are the same texts as `managedByKey` makes (a source's
 * cleanup finds the groups it manages by it).
 */
export function sourceKey(source: Source): SourceKey {
	return sourceText(source) as SourceKey;
}

/** The text of `source`'s key (see `sourceKey`), which a manager's key shares for a thing, a provider and a plugin. */
function sourceText(source: Source): string {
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

/** The beginning of a thing's item key. */
const THING_ITEM = "thing/";

/** The key of `item`: a thing's `thing/<id>`, a party's its party key (no party key starts with `thing/`). */
export function itemKey(item: Item): ItemKey {
	return item.kind === "thing" ? thingItemKey(item.thing) : partyItemKey(partyKey(item.party));
}

/** The item key of thing `thing` (`itemKey` of `{ kind: "thing", thing }`), with no item to build. */
export function thingItemKey(thing: ThingId): ItemKey {
	return `${THING_ITEM}${thing}` as ItemKey;
}

/** The item key of the party whose key is `key`: the same text (a party's item key is its party key). */
export function partyItemKey(key: PartyKey): ItemKey {
	return key as string as ItemKey;
}

/** The party key of item key `key`, which names a party (`namesParty`): the same text. */
export function itemPartyKey(key: ItemKey): PartyKey {
	return key as string as PartyKey;
}

/** Whether item key `key` (`itemKey`) names a party, not a thing. */
export function namesParty(key: ItemKey): boolean {
	return !key.startsWith(THING_ITEM);
}

/** The key of `by`: as `sourceKey` for a thing, a provider and a plugin, so a source's cleanup finds its groups. */
export function managedByKey(by: ManagedBy): ManagedByKey {
	switch (by.kind) {
		case "people":
			return "people" as ManagedByKey;
		case "workspace":
			return `workspace/${by.workspace}` as ManagedByKey;
		default:
			return sourceText(by) as ManagedByKey;
	}
}

/** The manager whose key (`managedByKey`) is `key`: its inverse, for what a join reads by key (a person's groups). */
export function managedByOf(key: ManagedByKey): ManagedBy {
	if (key === "people") return { kind: "people" };
	const at = key.indexOf("/");
	// The id `managedByKey` wrote after the `/`, typed as it was (the key's text holds no type).
	const id = key.slice(at + 1);
	switch (key.slice(0, at)) {
		case "workspace":
			return { kind: "workspace", workspace: id as WorkspaceId };
		case "thing":
			return { kind: "thing", thing: id as ThingId };
		case "provider":
			return { kind: "provider", name: id };
		default:
			return { kind: "plugin", plugin: id as PluginName };
	}
}
