// The figures below the composer, from a conversation's committed state as the page holds it (items, spend ledger),
// and the session's cost from what its worker serves (`SessionSpend`). Committed state only: a streamed token changes
// none of it, so the figures change once per commit, never per token.
//
// The context's size is Durable's measure. A mention's expansion and the system prompt, which the feed empties, count as
// the size they say they held. A walk that reaches an earlier page or a gap before a measure or a head marker knows no
// size (it waits until the reader loads further back), never the part held as if it were all. Context edits (Durable's
// `edits`, which the feed leaves out) are not counted: they replace an earlier entry's messages only in the model's
// context, rarely.
//
// These are copies, as neither Durable nor pi-ai loads on the page, and they can drift from their originals:
// - `contextOf` mirrors `estimateContext` (packages/durable/src/harness/compaction.ts), and `contributed` its
//   `EXCLUDED_STOP_REASONS` (packages/durable/src/harness/context.ts);
// - `contextTokens` mirrors `calculateContextTokens`, and `estimate` with its helpers `estimateMessageTokens` and
//   `getSystemMessageText` (packages/ai/src/utils/estimate.ts, packages/ai/src/utils/text.ts).
// `test/conversation-figures.test.ts` pins them to the originals. The clean fix is Durable publishing its measure in
// the conversation's view, which needs Mario's yes (a Durable change).

import type { Spend } from "@earendil-works/pi-roam/v1/sessions";
import type { AssistantMessage, EntryRecord, TranscriptItem } from "@earendil-works/pi-roam/v1/web";

/** One conversation's row of the session's spend. */
export type ConversationSpend = Spend["conversations"][number];

/** Dollars spent, by kind (pi-ai's `Usage["cost"]`). */
type Costs = ConversationSpend["costs"];

/** pi-ai's `Usage`: tokens by kind and their cost in dollars. */
export type Usage = AssistantMessage["usage"];

/** A prompt's tokens by where they came from: read from the cache, written to it, not cached. */
export type Prompt = Pick<Usage, "input" | "cacheRead" | "cacheWrite">;

/** A conversation's spend ledger (Durable's `UsageState`): models' responses and tools' results, summed per key. */
export type UsageLedger = {
	readonly models: Readonly<Record<string, Usage>>;
	readonly tools: Readonly<Record<string, Usage>>;
};

/** The figures of a conversation's transcript as the page holds it (see the file's head). */
export type TranscriptFigures = {
	/**
	 * The context's size in tokens: 0 before anything was said; `undefined` while what it rests on isn't loaded (an
	 * earlier page or a gap comes before a measure or a head marker).
	 */
	readonly context: number | undefined;
	/** The newest request's usage; `undefined` before the first answer reported one. */
	readonly last: Usage | undefined;
};

/** The figures of a conversation whose transcript holds `items`. */
export function transcriptFigures(items: readonly TranscriptItem[]): TranscriptFigures {
	return { context: contextOf(items), last: newestRequest(items) };
}

/** Of a usage's prompt, the share read from the cache (0 to 1); `undefined` for a prompt of no tokens. */
export function cacheHitRate(usage: Prompt): number | undefined {
	const prompt = promptOf(usage);
	return prompt === 0 ? undefined : usage.cacheRead / prompt;
}

/** A usage's prompt: its tokens read from the cache, written to it and not cached. */
export function promptOf(usage: Prompt): number {
	return usage.input + usage.cacheRead + usage.cacheWrite;
}

/** One model message, as entries carry them. */
type Message = NonNullable<EntryRecord["model"]>[number];

/** Durable leaves these answers out of the model's context (`EXCLUDED_STOP_REASONS`, `harness/context.ts`). */
const EXCLUDED: ReadonlySet<string> = new Set(["aborted", "error", "deferred"]);

const NO_MESSAGES: readonly Message[] = [];

/**
 * The context's size, walking the entries back from the newest: to the measured answer, else through the head marker
 * and the entries it keeps (a measure from before the head marker no longer describes the context).
 */
function contextOf(items: readonly TranscriptItem[]): number | undefined {
	let after = 0;
	for (let index = items.length - 1; index >= 0; index--) {
		const item = items[index]!;
		if (item.kind !== "entry") return undefined;
		const messages = contributed(item.entry.model ?? NO_MESSAGES);
		if (item.entry.head !== undefined) return after + estimate(messages) + keptOf(items, index, item.entry.head);
		const measured = messages.findLastIndex(
			(message) => message.role === "assistant" && contextTokens(message.usage) > 0,
		);
		if (measured !== -1) {
			const answer = messages[measured] as AssistantMessage;
			return contextTokens(answer.usage) + estimate(messages.slice(measured + 1)) + after;
		}
		after += estimate(messages);
	}
	return after;
}

/** The messages an entry contributes to the model's context: its answers of an excluded stop reason left out. */
function contributed(messages: readonly Message[]): readonly Message[] {
	return messages.some((message) => message.role === "assistant" && EXCLUDED.has(message.stopReason))
		? messages.filter((message) => message.role !== "assistant" || !EXCLUDED.has(message.stopReason))
		: messages;
}

/**
 * The usage of the newest answer the page holds that reported a prompt, across head markers: a compaction changes the
 * context, not what the last request was.
 */
function newestRequest(items: readonly TranscriptItem[]): Usage | undefined {
	for (let index = items.length - 1; index >= 0; index--) {
		const item = items[index]!;
		if (item.kind !== "entry") break;
		const messages = item.entry.model ?? NO_MESSAGES;
		const answer = messages.findLast((message) => message.role === "assistant" && promptOf(message.usage) > 0);
		if (answer?.role === "assistant") return answer.usage;
	}
	return undefined;
}

/** The estimate of the entries the head marker at `marker` keeps: those before it from entry `head` on, but markers. */
function keptOf(items: readonly TranscriptItem[], marker: number, head: number): number {
	let tokens = 0;
	for (let index = marker - 1; index >= 0; index--) {
		const item = items[index]!;
		if (item.kind !== "entry" || item.entry.id < head) break;
		if (item.entry.head === undefined) tokens += estimate(contributed(item.entry.model ?? NO_MESSAGES));
	}
	return tokens;
}

/** A request's context as its usage measured it (pi-ai's `calculateContextTokens`). */
function contextTokens(usage: Usage): number {
	return usage.totalTokens || usage.input + usage.output + usage.cacheRead + usage.cacheWrite;
}

/** pi-ai's characters per token, and an image's characters (`utils/estimate.ts`). */
const CHARS_PER_TOKEN = 3.5;
const IMAGE_CHARS = 4800;

/** The estimated tokens of `messages`, each as pi-ai's `estimateMessageTokens` counts it. */
function estimate(messages: readonly Message[]): number {
	let tokens = 0;
	for (const message of messages) tokens += messageTokens(message);
	return tokens;
}

/** One message's estimated tokens (pi-ai's `estimateMessageTokens`). */
function messageTokens(message: Message): number {
	switch (message.role) {
		case "system":
			return (
				tokensOf(heldChars(message) ?? systemText(message).length) +
				toolsTokens(message.toolsAdded) +
				toolsTokens(message.toolsRemoved)
			);
		case "user":
		case "toolResult":
			return tokensOf(contentChars(message.content));
		case "assistant": {
			let chars = 0;
			for (const block of message.content) {
				if (block.type === "text") chars += block.text.length;
				else if (block.type === "thinking") chars += block.thinking.length;
				else chars += block.name.length + jsonOf(block.arguments).length;
			}
			return tokensOf(chars);
		}
	}
}

/** `chars` characters as tokens, rounded up. */
function tokensOf(chars: number): number {
	return Math.ceil(chars / CHARS_PER_TOKEN);
}

/**
 * A system message's text: its content's texts, then its sections, the non-empty ones a blank line apart. For one the
 * feed didn't empty: a session's worker whose reload failed at an apply still runs the sessions plugin's older code.
 */
function systemText(message: Extract<Message, { role: "system" }>): string {
	const content =
		typeof message.content === "string" ? message.content : message.content.map((block) => block.text).join("\n");
	const parts = [content];
	for (const section of Object.values(message.sections ?? {})) if (section !== null) parts.push(section);
	return parts.filter((part) => part.length > 0).join("\n\n");
}

/** Tools a system message adds or removes, estimated as their JSON (pi-ai's `estimateToolsTokens`). */
function toolsTokens(tools: readonly unknown[] | undefined): number {
	return tools === undefined || tools.length === 0 ? 0 : tokensOf(jsonOf(tools).length);
}

/** `value` as JSON for its length, as pi-ai's `safeJsonStringify` writes it. */
function jsonOf(value: unknown): string {
	try {
		return JSON.stringify(value) ?? "undefined";
	} catch {
		return "[unserializable]";
	}
}

/**
 * The characters of a message's content: its texts, an image as `IMAGE_CHARS`, and a mention's expansion block the feed
 * emptied as what it held (`heldChars`): the model was sent the block itself.
 */
function contentChars(content: string | readonly { readonly type: string; readonly text?: string }[]): number {
	if (typeof content === "string") return content.length;
	let chars = 0;
	for (const block of content) {
		chars += block.type === "text" ? (heldChars(block) ?? block.text?.length ?? 0) : IMAGE_CHARS;
	}
	return chars;
}

/**
 * What a text block or a system message the feed emptied held (the sessions plugin's `Emptied`, `image-references.ts`):
 * a text's characters, an image as `IMAGE_CHARS`; `undefined` for one it didn't empty. Read off the wire, so checked.
 */
function heldChars(block: object): number | undefined {
	const held = (block as { readonly emptied?: unknown }).emptied;
	if (typeof held !== "object" || held === null || !("type" in held)) return undefined;
	if (held.type === "image") return IMAGE_CHARS;
	return "chars" in held && typeof held.chars === "number" ? held.chars : undefined;
}

/** What a conversation's prompts held over its life: its ledger's buckets summed, by where the tokens came from. */
export function promptsOf(ledger: UsageLedger): Prompt {
	let input = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	for (const bucket of [ledger.models, ledger.tools]) {
		for (const usage of Object.values(bucket)) {
			input += usage.input;
			cacheRead += usage.cacheRead;
			cacheWrite += usage.cacheWrite;
		}
	}
	return { input, cacheRead, cacheWrite };
}

/** What the cost's detail shows: dollars by kind, and the newest answer's cost (`undefined`: none). */
export type CostsShown = { readonly costs: Costs; readonly last: number | undefined };

/**
 * What `spend`'s conversations spent together, the newest answer among them (the highest entry) its last: unknown while
 * one's is unknown (its worker found none in what it read back), which may be newer.
 */
export function sessionCostsOf(spend: Spend): CostsShown {
	let input = 0;
	let output = 0;
	let cacheRead = 0;
	let cacheWrite = 0;
	let total = 0;
	let newest: Exclude<ConversationSpend["last"], "unknown"> = null;
	let unknown = false;
	for (const { costs, last } of spend.conversations) {
		input += costs.input;
		output += costs.output;
		cacheRead += costs.cacheRead;
		cacheWrite += costs.cacheWrite;
		total += costs.total;
		if (last === "unknown") unknown = true;
		else if (last !== null && (newest === null || last.entry > newest.entry)) newest = last;
	}
	return { costs: { input, output, cacheRead, cacheWrite, total }, last: unknown ? undefined : newest?.cost };
}

/**
 * `spend`'s conversations in the cost detail's order: the main one first, then the costliest first; those that spent
 * nothing left out.
 */
export function byCost(spend: Spend): readonly ConversationSpend[] {
	return spend.conversations
		.filter((each) => each.costs.total > 0 || each.conversation === spend.main)
		.sort((a, b) =>
			a.conversation === spend.main ? -1 : b.conversation === spend.main ? 1 : b.costs.total - a.costs.total,
		);
}
