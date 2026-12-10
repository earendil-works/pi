// The harness plugin's shared names (target §9; promised by `/v1`): how a conversation is named outside Durable, where
// one works and which model it runs, as the agent thing, the sessions plugin and the harness exchange them; and who
// sent an input (target §6): the entry every input is placed as, its author, the sender block the model reads first,
// and the mentions it carries (their words in the said text, the blocks their expansions added). Data only;
// browser-safe (Durable's types only, nothing of Durable loads).

import {
	arr,
	type Brand,
	FolderPath,
	int,
	lit,
	obj,
	oneOf,
	opt,
	PersonId,
	SessionId,
	type Static,
	str,
	union,
	unknown,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { MentionTypeName } from "@earendil-works/p4/v1/mentions";
import type { ModelId, ProviderId } from "@earendil-works/p4/v1/providers";
import type { ConversationId, InputEntry, UserInput } from "@earendil-works/pi-durable";
import { harnessPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** Durable's `ConversationId` as decimal text: a conversation's one spelling outside Durable (as on main). */
export const ConversationKey = str<ConversationKey>({ max: 20, pattern: "^[1-9][0-9]*$" });

/**
 * A conversation's key (see `ConversationKey`): made only by `conversationKey`. Its brand's name is the harness's own
 * (`<plugin>.<noun>`), so another plugin's conversation id never passes for it.
 */
export type ConversationKey = Brand<string, "pi.harness.conversation">;

/** The key of Durable's conversation `id`. */
export function conversationKey(id: ConversationId): ConversationKey {
	return String(id) as ConversationKey;
}

/** Durable's conversation id of `key` (a key is the decimal text of an id: `ConversationKey`). */
export function conversationId(key: ConversationKey): ConversationId {
	// Durable's ids are numbers branded by Durable; a key spells one.
	return Number(key) as ConversationId;
}

/**
 * A conversation's tools allowlist (a subagent's, set by the main agent only): direct tool names (`read`, `bash`) and
 * code-mode namespaces (`pi__notes__notes`); `[]`: no tools but `subagent`, which every subagent keeps. `null` on a
 * setting: none of its own, everything the main agent has.
 */
export const ToolsAllowlist = arr(str({ min: 1, max: 200 }));

/** A conversation's tools allowlist (see `ToolsAllowlist`). */
export type ToolsAllowlist = Static<typeof ToolsAllowlist>;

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
export const INPUT_ENTRY = harnessPlugin.id("input");

/**
 * Who sent an input, by what renders at once and the id for later lookups: a person (their id, and their name when
 * they sent it); another session's agent (its session, and the session's name then); a subagent's report to the main
 * conversation (its conversation, its name when it reported, and how the run it reports ended: answered, failed, or
 * stopped by a person); an agent of this session writing to another (its conversation and its name: the main agent's
 * message to a subagent, `main` set as it was the main conversation when it wrote; a subagent's to the main agent or a
 * sibling). Written by trusted code from who called, never
 * from what a page says. Stored in entries (never migrated): a kind or an outcome may only be added.
 */
export const InputAuthor = union([
	obj({ kind: lit("person"), person: PersonId, name: str() }),
	obj({ kind: lit("agent"), session: SessionId, name: str() }),
	obj({
		kind: lit("subagent"),
		conversation: ConversationKey,
		name: str(),
		outcome: oneOf("answered", "failed", "stopped"),
	}),
	obj({ kind: lit("conversation"), conversation: ConversationKey, name: str(), main: opt(lit(true)) }),
]);

/** Who sent an input (see `InputAuthor`). */
export type InputAuthor = Static<typeof InputAuthor>;

/**
 * A send's mention as its expansion takes it: its type and subject (checked against the type's schema at send), its
 * label, and where its words (`@<label>`) are in the said text block (UTF-16 offsets, `end` exclusive). The fields
 * `SentMention` and `ExpandedMention` build on.
 */
const PLACED_FIELDS = {
	// `MentionTypeName`'s bounds, repeated: `/v1` loads this module before the mentions plugin's contract, which
	// imports `ConversationKey` from here, so its schema is not made yet when this one is.
	type: str<MentionTypeName>({ min: 1, max: 200 }),
	subject: unknown(),
	label: str(),
	at: int({ min: 0 }),
	end: int({ min: 0 }),
};

/** A send's mention as its expansion takes it (see `PLACED_FIELDS`): the mentions plugin's `Expansion`. */
export const PlacedMention = obj(PLACED_FIELDS);

/** A send's mention as its expansion takes it (see `PlacedMention`). */
export type PlacedMention = Static<typeof PlacedMention>;

/**
 * How a mention's expansion went: `expanded` whole, `cut` to the budget, `unavailable` to the agent, `failed`, or
 * `over` the input's budget.
 */
const OUTCOME = oneOf("expanded", "cut", "unavailable", "failed", "over");

/**
 * A mention as an input stores it (`InputData.mentions`): a `PlacedMention` (its subject `null` when the worker had no
 * such type: nothing unchecked is stored), how many content blocks its expansion added after the said text, and how
 * its expansion went. A stored format (entries are never migrated): only optional fields may join it.
 */
export const SentMention = obj({ ...PLACED_FIELDS, blocks: int({ min: 0 }), outcome: OUTCOME });

/** A mention as an input stores it (see `SentMention`). */
export type SentMention = Static<typeof SentMention>;

/** An input entry's data. Later fields come beside `author`, optional, so entries written before them stay valid. */
export type InputData = { readonly author: InputAuthor; readonly mentions?: readonly SentMention[] };

/**
 * A mention with its expansion (what `Expansion` answers, the harness places): what the input stores of it (its block
 * count from `content`) and its text and image blocks, as a user message holds them.
 */
export const ExpandedMention = obj({
	mention: obj({ ...PLACED_FIELDS, outcome: OUTCOME }),
	content: arr(
		union([obj({ type: lit("text"), text: str() }), obj({ type: lit("image"), data: str(), mimeType: str() })]),
	),
});

/** A mention with its expansion (see `ExpandedMention`). */
export type ExpandedMention = Static<typeof ExpandedMention>;

/**
 * An input by `author` as Durable takes it: the model's user message (the sender block, then `said`, then each
 * mention's expansion blocks in order) and the entry it is placed as (the mentions with their block counts; none: no
 * `mentions` field). The one writer of both, so the sender block is always the message's first part and the
 * expansions its last (`saidParts`).
 */
export function inputDraft(
	author: InputAuthor,
	said: string,
	expansions: readonly ExpandedMention[],
): { readonly type: "input"; readonly content: Exclude<UserInput, string>; readonly entry: InputEntry } {
	const data: InputData =
		expansions.length === 0
			? { author }
			: { author, mentions: expansions.map(({ mention, content }) => ({ ...mention, blocks: content.length })) };
	return {
		type: "input",
		content: [
			{ type: "text", text: senderText(author) },
			{ type: "text", text: said },
			...expansions.flatMap(({ content }) => content),
		],
		// Cast: the data is plain JSON (a mention's subject is JSON its type's schema checked), which Durable stores as
		// it is; TypeScript can't see `unknown` subjects or readonly arrays as JSON.
		entry: { kind: INPUT_ENTRY, data: data as unknown as InputEntry["data"] },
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
		case "conversation":
			return block([
				["kind", "conversation"],
				["conversation", author.conversation],
				["name", author.name],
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
	// Cast: only the harness writes this kind, always with `InputData` (`inputDraft`).
	return entry?.kind === INPUT_ENTRY ? (entry.data as InputData).author : undefined;
}

/**
 * What the sender of input `entry` (a committed entry, or a queued input's `entry`) said: the parts of its user message
 * after the sender block, which `inputDraft` always puts first, and before its mentions' expansion blocks, which it
 * always puts last (their `blocks` in the entry's data). By position, never by reading text: words a person typed that
 * look like a sender block stay theirs.
 */
export function saidParts<P>(
	parts: readonly P[],
	entry: { readonly kind: string; readonly data?: unknown } | undefined,
): readonly P[] {
	let expansions = 0;
	for (const mention of inputMentions(entry)) expansions += mention.blocks;
	return parts.slice(1, parts.length - expansions);
}

/**
 * The mentions input `entry` records (a committed entry, or a queued input's `entry`): none for any other entry and for
 * an input without any.
 */
export function inputMentions(
	entry: { readonly kind: string; readonly data?: unknown } | undefined,
): readonly SentMention[] {
	// Cast: only the harness writes this kind, always with `InputData` (`inputDraft`).
	return entry?.kind === INPUT_ENTRY ? ((entry.data as InputData).mentions ?? NO_MENTIONS) : NO_MENTIONS;
}

const NO_MENTIONS: readonly SentMention[] = [];
