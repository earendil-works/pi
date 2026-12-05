// The harness plugin's shared names (target §9; promised by `/v1`): how a conversation is named outside Durable, where
// one works and which model it runs, as the agent thing, the sessions plugin and the harness exchange them; and who
// sent an input (target §6): the entry every input is placed as, its author, and the sender block the model reads
// first. Data only; browser-safe (Durable's types only, nothing of Durable loads).

import {
	type Brand,
	FolderPath,
	lit,
	type MachineId,
	type ModelId,
	obj,
	oneOf,
	PersonId,
	type ProviderId,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import type { ConversationId, InputEntry, UserInput } from "@earendil-works/pi-durable";

/** Durable's `ConversationId` as decimal text: a conversation's one spelling outside Durable (as on main). */
export const ConversationKey = str<ConversationKey>({ max: 20, pattern: "^[1-9][0-9]*$" });

/**
 * A conversation's key (see `ConversationKey`): made only by `conversationKey`. Its brand's name is the harness's own
 * (`<plugin>.<noun>`), so another plugin's conversation id never passes for it.
 */
export type ConversationKey = Brand<string, "harness.conversation">;

/** The key of Durable's conversation `id`. */
export function conversationKey(id: ConversationId): ConversationKey {
	return String(id) as ConversationKey;
}

/** Durable's conversation id of `key` (a key is the decimal text of an id: `ConversationKey`). */
export function conversationId(key: ConversationKey): ConversationId {
	// Durable's ids are numbers branded by Durable; a key spells one.
	return Number(key) as ConversationId;
}

/** The session's main conversation: Durable's root (`ROOT_CONVERSATION_ID`, always 1). */
export const MAIN_CONVERSATION = conversationKey(1 as ConversationId);

/**
 * Where a conversation works: a machine (its thing's id) and a full folder path on it (POSIX: starting with `/`), so
 * every writer (a move, a session's input, session defaults) gets the rule from the schema's check at the wire.
 */
export const Location = obj({ machine: str<MachineId>({ min: 1, max: 200 }), folder: FolderPath });

/** Where a conversation works (see `Location`). */
export type Location = Static<typeof Location>;

/** The thinking levels, in order (Durable's): what a picker offers. */
export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** How hard the model thinks (Durable's levels). */
export const ThinkingLevel = oneOf(...THINKING_LEVELS);

/**
 * A model choice: the model provider (its thing's id: a provider is registered under it), the model's id there, and
 * the thinking level.
 */
export const ModelChoice = obj({
	provider: str<ProviderId>({ max: 200 }),
	model: str<ModelId>({ max: 200 }),
	thinking: ThinkingLevel,
});

/** A model choice (see `ModelChoice`). */
export type ModelChoice = Static<typeof ModelChoice>;

/**
 * The entry kind of every input the harness places (Durable's input entry: its `model` is the input's user message,
 * its data `InputData`). A `pi.user` entry is Durable's own: a hook's continuation.
 */
export const INPUT_ENTRY = "harness.input";

/**
 * Who sent an input, by what renders at once and the id for later lookups: a person (their id, and their name when
 * they sent it); another session's agent (its session, and the session's name then); a subagent's report to the
 * conversation that wrote to it (its conversation, its name when it reported, and whether the message to it was
 * answered or failed). Written by trusted code from who called, never from what a page says.
 */
export const InputAuthor = union([
	obj({ kind: lit("person"), person: PersonId, name: str() }),
	obj({ kind: lit("agent"), session: SessionId, name: str() }),
	obj({ kind: lit("subagent"), conversation: ConversationKey, name: str(), outcome: oneOf("answered", "failed") }),
]);

/** Who sent an input (see `InputAuthor`). */
export type InputAuthor = Static<typeof InputAuthor>;

/** An input entry's data. Later fields come beside `author`, optional, so entries written before them stay valid. */
export type InputData = { readonly author: InputAuthor };

/**
 * An input by `author` as Durable takes it: the model's user message (the sender block, then `text`) and the entry it
 * is placed as. The one writer of both, so the sender block is always the message's first part (`saidParts`).
 */
export function inputDraft(
	author: InputAuthor,
	text: string,
): { readonly type: "input"; readonly content: Exclude<UserInput, string>; readonly entry: InputEntry } {
	const data: InputData = { author };
	return {
		type: "input",
		content: [
			{ type: "text", text: senderText(author) },
			{ type: "text", text },
		],
		entry: { kind: INPUT_ENTRY, data },
	};
}

/**
 * The sender block the model reads first (`<sender kind="person" person="p1" name="Anna"/>`), its attributes in a fixed
 * order per kind (the same author is the same text, for the prompt cache) and every value escaped: names are chosen by
 * people. The system prompt's `senders` section says how to read it; nothing reads it back.
 */
export function senderText(author: InputAuthor): string {
	switch (author.kind) {
		case "person":
			return block([
				["kind", "person"],
				["person", author.person],
				["name", author.name],
			]);
		case "agent":
			return block([
				["kind", "agent"],
				["session", author.session],
				["name", author.name],
			]);
		case "subagent":
			return block([
				["kind", "subagent"],
				["conversation", author.conversation],
				["name", author.name],
				["outcome", author.outcome],
			]);
	}
}

/** A sender block of `attributes`, each value escaped. */
function block(attributes: readonly (readonly [string, string])[]): string {
	return `<sender ${attributes.map(([name, value]) => `${name}="${escapeAttribute(value)}"`).join(" ")}/>`;
}

/** `value` safe inside a double-quoted attribute: no `&`, `"`, `<` or `>` of its own. */
function escapeAttribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/**
 * Who sent the input `entry` records (a committed entry, or a queued input's `entry`); `undefined` for any other entry,
 * a `pi.user` among them.
 */
export function inputAuthor(
	entry: { readonly kind: string; readonly data?: unknown } | undefined,
): InputAuthor | undefined {
	if (entry?.kind !== INPUT_ENTRY) return undefined;
	// Cast: only the harness writes this kind, always with `InputData` (`inputDraft`), or with `StoredInputData`'s older
	// person author in entries written before it.
	const { author } = entry.data as StoredInputData;
	// A stored entry's format, frozen in Durable's history: a person's author written as `{ kind: "person", id }` reads
	// as the current shape.
	return "id" in author ? { kind: "person", person: author.id, name: author.name } : author;
}

/**
 * An input entry's data as stored: the current author, or a person's as entries written before typed ids name it
 * (`id` for `person`), which Durable keeps as committed.
 */
type StoredInputData = {
	readonly author: InputAuthor | { readonly kind: "person"; readonly id: PersonId; readonly name: string };
};

/**
 * What the sender of an input said: the parts of its user message after the sender block, which `inputDraft` always
 * puts first. By position, never by reading text: words a person typed that look like a sender block stay theirs.
 */
export function saidParts<P>(parts: readonly P[]): readonly P[] {
	return parts.slice(1);
}
