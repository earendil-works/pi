// The mentions plugin's contract (`@earendil-works/p4/v1/mentions`, target §6, §18): a mention type, declared once as
// data by its owner (`defineMentionType`: its name and the schema of what a mention of it names, its `subject`); where
// a mention is looked for and shown (`MentionWhere`, and the places a source looks in, `MentionScope`); a mention as
// the composer holds it (`MentionChip`) and as a send and a drag carry it (`MentionPart`, made typed by `mentionPart`);
// the session worker's `Mentions` object, whose `check` says which mentions the agent may read; the type of a thing
// kind's mentions (`thingMentionType`, `ThingSubject`); and the plugin's own types, people and agents (`PartyMention`)
// and workspaces (`WorkspaceMention`). Data only; every facet imports it.

import {
	arr,
	type Brand,
	type JsonValue,
	lit,
	method,
	obj,
	oneOf,
	PersonId,
	type Schema,
	Session,
	SessionId,
	type Static,
	str,
	ThingId,
	type ThingKind,
	union,
	unknown,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ConversationKey, type LocationInput } from "@earendil-works/p4/v1/harness";
import { mentionsPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { rankLabel } from "./rank.ts";

/**
 * A mention type's name: `<plugin>.<short>`, made by its owner's `<plugin>Plugin.id(short)` (a thing kind's mention
 * type is named as the kind). Made only by `defineMentionType`.
 */
export type MentionTypeName = Brand<string, "pi.mentions.type">;

/** The longest mention type name (a plugin's id, a kind's name). */
const TYPE_NAME_MAX = 200;

/** A mention type's name (see `MentionTypeName`), as wire input and stored data carry it. */
export const MentionTypeName = str<MentionTypeName>({ min: 1, max: TYPE_NAME_MAX });

/**
 * A mention type: its name and the schema of what a mention of it names (its `subject`), checked on the session's
 * worker (the trust boundary). Data only. Its schema is a stored format (inputs are never migrated): it only grows by
 * optional fields, and a breaking change is a new type name.
 */
export type MentionType<R extends JsonValue> = {
	readonly name: MentionTypeName;
	readonly subject: Schema<R>;
};

/**
 * Declares mention type `name` (its owner's `<plugin>Plugin.id(short)`, or a kind's name) with subject `subject`;
 * throws for a name the wire refuses (empty, or over 200 characters).
 */
export function defineMentionType<R extends JsonValue>(name: string, subject: Schema<R>): MentionType<R> {
	// Declaration policy the types can't express: a name no send could carry is a plugin's bug, found at its load.
	// `MentionTypeName`'s bounds by hand, so the error names the type and its plugin's bug.
	if (name.length === 0 || name.length > TYPE_NAME_MAX)
		throw new Error(`mentions: mention type "${name.slice(0, 50)}" must have 1 to ${TYPE_NAME_MAX} characters`);
	// The one place a mention type's name is made: its owner's name for it.
	return { name: name as MentionTypeName, subject };
}

/**
 * A place a source looks in: a workspace, and where work happens there (`location`: a machine and a folder, `null`
 * This device's home; left out: what the workspace's own settings say, a session's location or the nearest session
 * defaults' there).
 */
export type MentionScope = {
	readonly workspace: WorkspaceId;
	readonly location?: LocationInput | null | undefined;
};

/** Where a source looks and where a chip shows: the workspace, and inside a session its id and conversation. */
export type MentionWhere = {
	/** The composer's workspace (its session inside one), or the place cmd+K was opened in. */
	readonly workspace: WorkspaceId;
	/** Set inside a session. */
	readonly session?: SessionId | undefined;
	/** Set in a session's composer. */
	readonly conversation?: ConversationKey | undefined;
};

/** The longest label a mention may have: a name, a path. */
export const LABEL_MAX = 4_096;

/**
 * A mention as a send carries it (`Send.parts`): its type, its subject (checked against the type's schema on the
 * worker) and its label, sent in the said text as `@<label>`.
 */
export const MentionPart = obj({
	kind: lit("mention"),
	type: MentionTypeName,
	subject: unknown(),
	label: str({ min: 1, max: LABEL_MAX }),
});

/** A mention as a send carries it (see `MentionPart`). */
export type MentionPart = Static<typeof MentionPart>;

/**
 * A mention of `type` naming `subject`, labelled `label`, as a send and a drag carry it: its subject typed by its type
 * (also in the answer, so a chip made of it keeps its JSON subject).
 */
export function mentionPart<R extends JsonValue>(
	type: MentionType<R>,
	subject: R,
	label: string,
): MentionPart & { readonly subject: R } {
	return { kind: "mention", type: type.name, subject, label };
}

/** How many mentions one message carries at most (a send's, a `check`'s): a message's, with room. */
export const MENTIONS_MAX = 100;

/** What `check` asks about: one mention's type and subject. */
const Checked = obj({ type: MentionTypeName, subject: unknown() });

/** Whether the agent may read a mention now (`check`'s answer, per mention, in order). */
export const MentionAvailability = oneOf("readable", "unavailable");

/** Whether the agent may read a mention now (see `MentionAvailability`). */
export type MentionAvailability = Static<typeof MentionAvailability>;

/**
 * One conversation's mentions on the session's worker: `check` answers, per mention and in order, whether the
 * session's agent may read it now (each type's cheap `available`, run as the agent; a type the worker doesn't have, or
 * a subject its schema refuses, is `unavailable`). Reads no content. For a person with Send on the session's agent
 * thing (`admitBySessionAccess`; its tick named like the agent thing's).
 */
export const Mentions = mentionsPlugin.remote("mentions", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {},
	methods: {
		check: method(obj({ mentions: arr(Checked, { max: MENTIONS_MAX }) }), arr(MentionAvailability)),
	},
	ticks: {
		send: { gives: ["check"] },
	},
});

/**
 * What a people-and-agents mention names: a person, by id; the session's own agent, by its session (another session's
 * agent later).
 */
export const PartySubject = union([
	obj({ kind: lit("person"), person: PersonId }),
	obj({ kind: lit("agent"), session: SessionId }),
]);

/** What a people-and-agents mention names (see `PartySubject`). */
export type PartySubject = Static<typeof PartySubject>;

/** People and agents: the plugin's own mention type (target §18), which the composer's `@` lists first. */
export const PartyMention = defineMentionType(mentionsPlugin.id("party"), PartySubject);

/** What a thing kind's mention names: the workspace it was mentioned from (where a click opens it) and the thing. */
export const ThingSubject = obj({ workspace: WorkspaceId, thing: ThingId });

/** What a thing kind's mention names (see `ThingSubject`). */
export type ThingSubject = Static<typeof ThingSubject>;

/**
 * The mention type of things of `Kind`, named as the kind: what `thingMention` makes mentionable on the page and the
 * worker, and what a part naming one of its things builds a mention with (`mentionPart`, a row dragged).
 */
export function thingMentionType(Kind: Pick<ThingKind, "name">): MentionType<ThingSubject> {
	return defineMentionType(Kind.name, ThingSubject);
}

/** What a workspace mention names: a workspace (a place, never a session), by id. */
export const WorkspaceSubject = obj({ workspace: WorkspaceId });

/** What a workspace mention names (see `WorkspaceSubject`). */
export type WorkspaceSubject = Static<typeof WorkspaceSubject>;

/**
 * Workspaces: the plugin's own type for places (target §6, §18), so a message names where to work ("work in
 * @webshop"); a chip of it adds the workspace to where the composer's sources look.
 */
export const WorkspaceMention = defineMentionType(mentionsPlugin.id("workspace"), WorkspaceSubject);
