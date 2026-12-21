// The things layer's shared contract data, which every kind and every host imports through `/v1`: the typed values
// its tables hold (who wrote something, whom a grant names, what a switch is about, who manages a group, where
// something comes from), the one function per value that makes its key column, and who calls a thing's object, as its
// admission hands the factory. A kind's own contract comes from `defineThing` (`kind.ts`); the workspace's from
// `workspace.ts`; the store's and the index's objects are server only (`contract.server.ts`).
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/pi-roam/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things layer's tests (`test/things/`) import `/v1` first (testing.md).

import {
	bool,
	type CallerKey,
	GroupId,
	type ItemKey,
	int,
	type JsonValue,
	type KindName,
	lit,
	type ManagedByKey,
	map,
	nul,
	num,
	obj,
	oneOf,
	opt,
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
	type ViewId,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
// Not through `/v1`: a schema this module uses at its top level must be evaluated before it (the cycle above).
import { ConfigLayer } from "../api/v1/shared/config-layer.ts";
import type { InviteId } from "./people.ts";
import { thingsPlugin } from "./plugin.ts";

/** The things layer's name: the source of what it writes itself (Pi, the owner's person). */
export const THINGS_PLUGIN: PluginName = thingsPlugin.name;

/** The `Workspace` contract's name: what a workspace's own ticks are the ticks of (a workspace is no thing). */
export const WORKSPACE_KIND: KindName = thingsPlugin.kindName("workspace");

/** No kind: what names none where a kind name is asked (no interface implemented, a filter of every kind). */
export const NO_KIND = "" as KindName;

/** A person's page (`pi.things.person`): the token other plugins name it by. */
export const PersonView = thingsPlugin.view("person");

/** A group's page (`pi.things.group`): the token other plugins name it by. */
export const GroupView = thingsPlugin.view("group");

/** Whom a tick is for: a session's agents, people, or both (a person's rung gives it, an agents' rung, either). */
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
 * What wrote a row a cleanup may take back: a thing (a bot: what it wrote goes with it), or a plugin, as itself or as
 * one of its named sources (`name`: the sign-in plugin's providers, the things layer's rosters, each its own source).
 * Automated sources only: what a person or an agent does by hand is no source's (`manual`).
 */
const THING_SOURCE = obj({ kind: lit("thing"), thing: ThingId });
const PLUGIN_SOURCE = obj({ kind: lit("plugin"), plugin: PluginName, name: opt(str()) });
export const CleanupSource = union([THING_SOURCE, PLUGIN_SOURCE]);

/** What a cleanup takes back the rows of (see `CleanupSource`). */
export type CleanupSource = Static<typeof CleanupSource>;

/** A plugin's named source (see `CleanupSource`): a sign-in provider's, as the sign-in plugin names it. */
export const NamedSource = obj({ kind: lit("plugin"), plugin: PluginName, name: str({ min: 1 }) });

/** A plugin's named source (see `NamedSource`). */
export type NamedSource = Static<typeof NamedSource>;

/** The beginning of the names of the things layer's sources of a plugin's synced groups (`pluginGroupManager`). */
export const GROUP_ROSTER_PREFIX = "synced-groups/";

/**
 * The plugin whose roster syncs the groups `by` manages or the memberships it wrote: `by` is the things layer's named
 * source `synced-groups/<plugin>/…`; `undefined` for any other.
 */
export function groupRosterPlugin(by: ManagedBy | Source): PluginName | undefined {
	if (by.kind !== "plugin" || by.plugin !== THINGS_PLUGIN || by.name?.startsWith(GROUP_ROSTER_PREFIX) !== true)
		return undefined;
	const end = by.name.indexOf("/", GROUP_ROSTER_PREFIX.length);
	// The roster source names its declaring plugin immediately after the prefix.
	return end > GROUP_ROSTER_PREFIX.length ? (by.name.slice(GROUP_ROSTER_PREFIX.length, end) as PluginName) : undefined;
}

/**
 * What a workspace opens with ("Opens with", as a `Face` names it): a view of its own, an app (holding below: the
 * page draws the workspace and those below it with that app), or nothing (`null`: its kind's own).
 */
export const OpensWith = union([
	obj({ kind: lit("view"), view: str<ViewId>({ max: 256 }) }),
	obj({ kind: lit("app"), app: str<ViewId>({ max: 256 }) }),
	nul(),
]);

/** What a workspace opens with (see `OpensWith`). */
export type OpensWith = Static<typeof OpensWith>;

/** Which row the system writes (target §11): the owner flag's at Pi, a maker's, a session's own agents'. */
export const SystemRow = oneOf("owner", "maker", "own-agents");

/** Which row the system writes (see `SystemRow`). */
export type SystemRow = Static<typeof SystemRow>;

/**
 * Who wrote something or made it: an automated source (`CleanupSource`); `manual`, a person's or an agent's act by hand
 * (a role set, a member added, a group made: it stays when its doer goes, and no cleanup reaches it); an invite link (a
 * redemption's role row: the link's revoke with `removePeople` takes it); the system (`as`: the rows it writes,
 * `SystemRow`); and, as who made a thing or a person (`madeBy`, history), a person or a session's agent.
 */
export const Source = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
	obj({ kind: lit("manual") }),
	obj({ kind: lit("invite"), invite: str<InviteId>() }),
	obj({ kind: lit("system"), as: SystemRow }),
	THING_SOURCE,
	PLUGIN_SOURCE,
]);

/** Who wrote something (see `Source`). */
export type Source = Static<typeof Source>;

/**
 * Whether a membership row of `source` is one `Group.removeMember` takes: every source's but a plugin's named source's
 * and a thing's (theirs to rewrite). The store's write and the group page's Remove ask the same.
 */
export function takenByRemoveMember(source: Source): boolean {
	return !(source.kind === "thing" || (source.kind === "plugin" && source.name !== undefined));
}

/**
 * Whom a role row names (target §11): a person (an invited guest too), a group, or a session's agents (its main agent
 * and subagents, one party). Always named.
 */
export const Party = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("group"), group: GroupId }),
	obj({ kind: lit("agent"), session: SessionId }),
]);

/** Whom a role row names (see `Party`). */
export type Party = Static<typeof Party>;

/** What a switch is about: a thing from above (a party is kept out by a None row, not a switch). */
export const Item = obj({ kind: lit("thing"), thing: ThingId });

/** What a switch is about (see `Item`). */
export type Item = Static<typeof Item>;

/**
 * Who changes a group's members (target §10): owners (`people`), one workspace (holders of Share there), or a plugin,
 * as itself or as one of its named sources (a sign-in provider: only through `SignInFlow`; a synced roster).
 */
export const ManagedBy = union([
	obj({ kind: lit("people") }),
	obj({ kind: lit("workspace"), workspace: WorkspaceId }),
	PLUGIN_SOURCE,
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

/** The admission data of every thing's object besides `granted`: who calls (the name is its own member, never admitted). */
export const ThingAdmission = obj({ caller: Caller });

/** The params of every thing's object: the workspace it is held in, and the thing. */
export const THING_PARAMS = { workspace: WorkspaceId, thing: ThingId };

/**
 * The caller key of a new session's own agents in a workspace (no session yet: what its make offers them, its models
 * and machines): Editor of their session, so Participant on what comes down there (rule (c), target §11). Only server
 * code names it; no principal is it.
 */
export const NEW_AGENTS = "agents" as CallerKey;

/** No group: an invite's `group` when it joins none. */
export const NO_GROUP = "" as GroupId;

/** No thing: a param's when none is asked (`ShareList`'s and `PartyInherited`'s `thing`). */
export const NO_THING = "" as ThingId;

/** No workspace: a param's when none is asked (`TargetNames`' `at`); `Workspace`'s `""` is Pi (`PI_WORKSPACE`). */
export const NO_WORKSPACE = "" as WorkspaceId;

/** No person: an invite's `redeemedBy` while no new person waits on it, a list's asker that is no person. */
export const NO_PERSON = "" as PersonId;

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

/** A config file's name as a kept thing's row records it (`mcp.json`). */
export const KeptFile = str({ min: 1, max: 100 });

/** The fields saying who keeps a thing from which file: the keeper, the layer and the file of its entry. */
const KEPT_FROM = { keeper: PluginName, layer: ConfigLayer, file: KeptFile };

/**
 * Who keeps a thing in step with a config file and from where (a row's `kept`, target §8 "Kept things"). People and
 * agents rename, share and sign in to such a thing; only server code removes it; nobody moves it out of Pi.
 */
export const KeptFrom = obj(KEPT_FROM);

/** Who keeps a thing from which file (see `KeptFrom`). */
export type KeptFrom = Static<typeof KeptFrom>;

/**
 * A kept make's claim (`makeThing`'s `kept`): who keeps it from where, and the generation of the file's state it was
 * decided from (a config file's `ConfigGeneration`), checked current at the make's commit.
 */
export const KeptClaim = obj({ ...KEPT_FROM, generation: int({ min: 1 }) });

/** A kept make's claim (see `KeptClaim`). */
export type KeptClaim = Static<typeof KeptClaim>;

/**
 * A kept removal's check (`Things.remove`'s `kept`): the keeper, the file and the generation of the file's state it was
 * decided from (the layer doesn't decide a removal).
 */
export const KeptRemoval = obj({ keeper: PluginName, file: KeptFile, generation: int({ min: 1 }) });

/** A kept removal's check (see `KeptRemoval`). */
export type KeptRemoval = Static<typeof KeptRemoval>;

/** The beginning of every session's agents' party key (`partyKey`'s `agent/<session>`): what a prefix query reads. */
export const AGENT_KEY_PREFIX = "agent/";

/** The key of `party`: what the tables store and every map in memory is keyed by. The only writer of such a text. */
export function partyKey(party: Party): PartyKey {
	// The brand is made here, on each case's text.
	switch (party.kind) {
		case "person":
			return `person/${party.person}` as PartyKey;
		case "group":
			return `group/${party.group}` as PartyKey;
		case "agent":
			return `${AGENT_KEY_PREFIX}${party.session}` as PartyKey;
	}
}

/** The party whose key (`partyKey`) is `key`: its inverse, for what the index keeps by key. */
export function partyOf(key: PartyKey): Party {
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

/** The beginning of every invite link's source key (`sourceKey`'s `invite/<invite>`): what a prefix query reads. */
export const INVITE_KEY_PREFIX = "invite/";

/** The beginning of the system's source keys (`system/<as>`). */
export const SYSTEM_KEY_PREFIX = "system/";

/**
 * The key of `source`; a thing's and a plugin's are the same texts as `managedByKey` makes (a source's cleanup finds
 * the groups it manages by it): `plugin/<plugin>`, a named source `plugin/<plugin>/<name>` (a plugin's name holds no
 * `/`).
 */
export function sourceKey(source: Source): SourceKey {
	return sourceText(source) as SourceKey;
}

/** The text of `source`'s key (see `sourceKey`), which a manager's key shares for a thing and a plugin. */
function sourceText(source: Source): string {
	switch (source.kind) {
		case "person":
			return `person/${source.person}`;
		case "agent":
			return `agent/${source.session}`;
		case "thing":
			return `thing/${source.thing}`;
		case "plugin":
			return source.name === undefined ? `plugin/${source.plugin}` : `plugin/${source.plugin}/${source.name}`;
		case "invite":
			return `${INVITE_KEY_PREFIX}${source.invite}`;
		case "system":
			return `${SYSTEM_KEY_PREFIX}${source.as}`;
		case "manual":
			return "manual";
	}
}

/** The beginning of a thing's item key. */
const THING_ITEM = "thing/";

/** The key of `item`: its thing's `thing/<id>`. */
export function itemKey(item: Item): ItemKey {
	return thingItemKey(item.thing);
}

/** The item key of thing `thing` (`itemKey` of `{ kind: "thing", thing }`), with no item to build. */
export function thingItemKey(thing: ThingId): ItemKey {
	return `${THING_ITEM}${thing}` as ItemKey;
}

/** The thing of item key `key` (`thingItemKey`'s inverse: every item is a thing). */
export function thingOfItemKey(key: ItemKey): ThingId {
	// An item key is `thing/` and the thing's id (`thingItemKey`).
	return key.slice(THING_ITEM.length) as ThingId;
}

/** The key of `by`: as `sourceKey` for a plugin, so a source's cleanup finds its groups. */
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
	if (key.slice(0, at) === "workspace") return { kind: "workspace", workspace: id as WorkspaceId };
	// A plugin's name holds no `/`: what follows the first one is its source's name.
	const named = id.indexOf("/");
	return named === -1
		? { kind: "plugin", plugin: id as PluginName }
		: { kind: "plugin", plugin: id.slice(0, named) as PluginName, name: id.slice(named + 1) };
}
