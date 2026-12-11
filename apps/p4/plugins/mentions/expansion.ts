// The expansion of a send's mentions on the session's worker (`Expansion`, target §6), called inside the harness's
// submit once it is ready (a holding applied: the session's objects), until the send's one deadline. A said text
// starting with `/` is first given to the slash rewrite (`SlashRewrites`, a prompt template) as the agents: the text it
// answers takes the send's place, the mentions at their new places; none, a failure or the deadline leaves the send as
// typed. Then the first 20 mentions' types expand them as the agents, each in a call scope of the session's worker of
// its own (what it opens is released when it settles), all at once, each within its share of the input's budget; then
// the input's budget is shared in order, the `<mention>` blocks' own text counted too. Each mention becomes its
// `<mention>` block (its number, type, the type's ids, label) around what its type gave, or one tag saying why there is
// nothing: unavailable to the agents (no id, no content: the hard rule; with why and what would make it readable, the
// type's `reason`, else the plugin's, so the agent can act on the label it reads), failed (a fixed reason, never an
// error's words), or over the input's budget (with its ids when its type was read; without, past the first 20). A type
// that cuts says what it left out; past the budget the plugin cuts as a backstop and says so. Images: one per mention,
// four per input (the harness fits them to the model). Nothing here runs inside a Durable commit.

import {
	agentKind,
	awaitWithContext,
	BACKGROUND_CONTEXT,
	type Context,
	checkValue,
	type EpochMs,
	type FacetHost,
	type Host,
	invalid,
	isChordError,
	type JsonValue,
	type P4Principal,
	reportError,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ConversationKey, ExpandedMention, PlacedMention } from "@earendil-works/p4/v1/harness";
import { WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { type OpenHarness, SessionHarness, type SessionObjects } from "@earendil-works/p4/v1/worker/harness";
import type { ImageContent, TextContent } from "@earendil-works/pi-ai";
import {
	type Budget,
	type ExpandAt,
	type Expanded,
	Expansion,
	type MentionExpanderEntry,
	MentionExpanders,
	type Said,
	type SlashRewrite,
	SlashRewrites,
} from "./contract.worker.ts";
import { mentionsPlugin } from "./plugin.ts";

/** What one mention may add at most: Durable's `read` defaults (the model is used to them), and one image. */
export const MENTION_BUDGET: Budget = { bytes: 50 * 1024, lines: 2_000, images: 1 };

/** What one input's mentions may add together: text bytes (their blocks' own text too), images, mentions read. */
export const INPUT_BUDGET = { bytes: 200 * 1024, images: 4, mentions: 20 } as const;

/** Counts the mentions whose type's `expand` ran (`pi.mentions.expansions`). */
const EXPANSIONS = mentionsPlugin.id("expansions");

/** Counts the mentions placed cut (`pi.mentions.cut`). */
const CUTS = mentionsPlugin.id("cut");

/** The fixed reasons a mention failed for: the model reads them, so never an error's own words. */
const NOT_READY = "the session was not ready to read it";
const TOO_LONG = "it took too long to read";
const BROKEN = "it could not be read";

/** Why a mention is unavailable when its type says nothing more: the model reads it beside the mention's label. */
const NOT_THEIRS = "this session's agents may not read it; a person can give them a role where it is";

/** Why a mention's expansion was cut short: the send's deadline passed. */
const PAST_DEADLINE = new Error("mentions: the send's deadline passed");

/**
 * Where a mention sent to `conversation` is read, with the open harness `open` and its `objects` (see `ExpandAt`): the
 * conversation's tools' place is asked for when a type needs it, never before.
 */
export function expandAt(open: OpenHarness, objects: SessionObjects, conversation: ConversationKey): ExpandAt {
	return {
		objects,
		conversation,
		tools: async (context) => {
			// One read of the location: the environment is asked for that very place.
			const location = await open.location(conversation, context);
			if (location === undefined) return undefined;
			const env = await open.env(location, context);
			return env === undefined ? undefined : { location, env };
		},
		envAt: (location, context) => open.env(location, context),
	};
}

/** Serves `Expansion` on the session's worker. */
export function serveExpansion(host: FacetHost<P4Principal>): void {
	host.serve(Expansion, (_params, self) => {
		const harness = self.registry(SessionHarness);
		const expanders = self.registry(MentionExpanders);
		const rewrites = self.registry(SlashRewrites);
		const runtime = self.registry(WorkerRuntime);
		return {
			expand: async ({ text, mentions: sent, deadline, conversation }, ctx) => {
				const types = expanders.value;
				// Wire input: a subject its type refuses refuses the send (the type's schema is the trust boundary).
				for (const { type, subject } of sent) {
					const entry = types.get(type)?.value;
					const error = entry === undefined ? undefined : checkValue(entry.type.subject, subject);
					if (error !== undefined)
						throw invalid("args", `mentions: a ${type} mention names nothing valid: ${error}`);
				}
				// Called inside the harness's submit, once it is ready: no objects means no holding came in time.
				const open = harness.value;
				const objects = open?.objects;
				const agents =
					open === undefined || objects === undefined
						? undefined
						: { at: expandAt(open, objects, conversation), host: runtime.value.host };
				const said =
					agents === undefined || !text.startsWith("/")
						? { text, mentions: sent }
						: await rewritten({ text, mentions: sent }, rewrites.value, agents, deadline, ctx);
				const { mentions } = said;
				const entries = mentions.map(({ type }) => types.get(type)?.value);
				const read = Math.min(mentions.length, INPUT_BUDGET.mentions);
				// Each mention read gets its share of the input's bytes: the types' work is the input's budget, not 20
				// mentions' each.
				const budget = {
					...MENTION_BUDGET,
					bytes: Math.min(MENTION_BUDGET.bytes, Math.floor(INPUT_BUDGET.bytes / read)),
				};
				// The mentions read: the first 20; the rest are placed `over`.
				const first = mentions.slice(0, read);
				const expanded =
					agents === undefined
						? first.map((): Expanded => ({ kind: "failed", reason: NOT_READY }))
						: await expandAll(first, entries, agents, budget, deadline, ctx);
				const placed = placeAll(mentions, entries, expanded, budget);
				const ran = agents === undefined ? 0 : entries.slice(0, read).filter((entry) => entry !== undefined).length;
				if (ran > 0) ctx.telemetry.metrics?.counter(EXPANSIONS).add(ran);
				const cuts = placed.filter(({ mention }) => mention.outcome === "cut").length;
				if (cuts > 0) ctx.telemetry.metrics?.counter(CUTS).add(cuts);
				return { text: said.text, mentions: placed };
			},
		};
	});
}

/** Where the types expand: at `at`, as the agents in call scopes of the session's worker's `host`. */
type AsAgents = { readonly at: ExpandAt; readonly host: Host<P4Principal> };

/**
 * `said` as the slash rewrite `rewrite` gives it, as the agents (`agents`: in a call scope of its own) until `deadline`;
 * as typed without a rewrite, when it gives none, fails (reported) or takes too long: a send is never refused for it,
 * as pi sends a text naming no template as typed. A cancelled send (`send`) rejects.
 */
async function rewritten(
	said: Said,
	rewrite: SlashRewrite | null,
	agents: AsAgents,
	deadline: EpochMs,
	send: Context,
): Promise<Said> {
	if (rewrite === null) return said;
	return untilDeadline(deadline, send, async (bound) => {
		try {
			return (
				(await awaitWithContext(
					agents.host.root((ctx) => rewrite(said, agents.at, ctx), bound),
					bound,
				)) ?? said
			);
		} catch (error) {
			if (send.abortSignal?.aborted === true) throw error;
			if (bound.abortSignal?.aborted !== true) reportError("mentions: rewriting a send", error, BACKGROUND_CONTEXT);
			return said;
		}
	});
}

/**
 * `mentions` expanded by their types' `entries` as the agents (`agents`), all at once until `deadline`, each within
 * `budget`.
 */
async function expandAll(
	mentions: readonly PlacedMention[],
	entries: readonly (MentionExpanderEntry | undefined)[],
	agents: AsAgents,
	budget: Budget,
	deadline: EpochMs,
	send: Context,
): Promise<readonly Expanded[]> {
	return untilDeadline(deadline, send, (bound) =>
		Promise.all(mentions.map((mention, index) => expandOne(mention, entries[index], agents, budget, bound, send))),
	);
}

/** `work` given a context (`bound`) that the send's context (`send`) and `deadline` both end. */
async function untilDeadline<T>(deadline: EpochMs, send: Context, work: (bound: Context) => Promise<T>): Promise<T> {
	const { context: bound, cancel } = withCancel(send);
	const timer = setTimeout(() => cancel(PAST_DEADLINE), Math.max(0, deadline - Date.now()));
	try {
		return await work(bound);
	} finally {
		clearTimeout(timer);
		cancel();
	}
}

/**
 * `mention` expanded by its type's worker side `entry` as the agents (`agents`: in a call scope of its own, its
 * references released when it settles) within `budget` and `bound` (the send's deadline): `failed` with a fixed reason
 * when the type is missing here, throws (reported), or takes too long; `unavailable` when it refuses the agent
 * (`forbidden`: a tick gone meanwhile); a cancelled send (`send`) rejects.
 */
async function expandOne(
	mention: PlacedMention,
	entry: MentionExpanderEntry | undefined,
	{ at, host }: AsAgents,
	budget: Budget,
	bound: Context,
	send: Context,
): Promise<Expanded> {
	if (entry === undefined) return { kind: "failed", reason: `this Pi has no mention type ${agentKind(mention.type)}` };
	try {
		// Checked against its type's schema (`expand`): a subject of the type's own.
		const subject = mention.subject as JsonValue;
		return await awaitWithContext(
			host.root((ctx) => entry.worker.expand(subject, at, budget, ctx), bound),
			bound,
		);
	} catch (error) {
		if (send.abortSignal?.aborted === true) throw error;
		if (bound.abortSignal?.aborted === true) return { kind: "failed", reason: TOO_LONG };
		if (isChordError(error, "forbidden")) return { kind: "unavailable" };
		reportError(`mentions: expanding a ${mention.type} mention`, error, BACKGROUND_CONTEXT);
		return { kind: "failed", reason: BROKEN };
	}
}

/**
 * Each mention placed in order (numbered from 1) with its outcome and blocks: its text within `budget` (its share) and
 * what is left of the input's bytes, the blocks' own text counted too; images past the input's four left out (`cut`);
 * a mention not read (past `expanded`, the first 20) `over`.
 */
function placeAll(
	mentions: readonly PlacedMention[],
	entries: readonly (MentionExpanderEntry | undefined)[],
	expanded: readonly Expanded[],
	budget: Budget,
): ExpandedMention[] {
	const left = { bytes: INPUT_BUDGET.bytes, images: INPUT_BUDGET.images };
	return mentions.map((mention, index) => {
		// A subject of a type this worker doesn't have was checked by nothing: it is not stored.
		const sent = entries[index] === undefined ? { ...mention, subject: null } : mention;
		const placed = place(sent, index + 1, expanded[index], budget, left);
		for (const block of placed.content) if (block.type === "text") left.bytes -= ENCODER.encode(block.text).length;
		left.bytes = Math.max(0, left.bytes);
		return placed;
	});
}

/** Mention `n` (`sent`) placed with its expansion `result` within `budget` and what is `left` of the input's. */
function place(
	sent: PlacedMention,
	n: number,
	result: Expanded | undefined,
	budget: Budget,
	left: { readonly bytes: number; images: number },
): ExpandedMention {
	if (result === undefined)
		return {
			mention: { ...sent, outcome: "over" },
			content: [
				tag(n, sent, [], [["over", `past this message's first ${INPUT_BUDGET.mentions} mentions: not read`]]),
			],
		};
	if (result.kind === "unavailable")
		return {
			mention: { ...sent, outcome: "unavailable" },
			content: [
				tag(
					n,
					sent,
					[],
					[
						["available", "false"],
						["reason", result.reason ?? NOT_THEIRS],
					],
				),
			],
		};
	if (result.kind === "failed")
		return { mention: { ...sent, outcome: "failed" }, content: [tag(n, sent, [], [["failed", result.reason]])] };
	// Its own block's text first, with the longer of the cuts it may say: what is left of the input's bytes after it is
	// what its content may take.
	const head = (cut: string | undefined): number =>
		ENCODER.encode(open(n, sent, result.attributes, cut === undefined ? [] : [["cut", cut]]).text).length;
	const room = left.bytes - Math.max(head(result.cut), head(TEXT_CUT)) - CLOSE.text.length;
	const fitted = fit(result, Math.min(budget.bytes, Math.max(0, room)), budget.lines, left.images);
	left.images -= fitted.images;
	const cut = fitted.cut ?? result.cut;
	const extra: Attribute[] = cut === undefined ? [] : [["cut", cut]];
	const outcome = cut === undefined ? "expanded" : "cut";
	if (fitted.content.length === 0)
		return { mention: { ...sent, outcome }, content: [tag(n, sent, result.attributes, extra)] };
	return {
		mention: { ...sent, outcome },
		content: [open(n, sent, result.attributes, extra), ...fitted.content, CLOSE],
	};
}

/** An attribute of a `<mention>` block: its name and value (escaped when written). */
type Attribute = readonly [string, string];

/** The end of a `<mention>` block around content. */
const CLOSE: TextContent = { type: "text", text: "</mention>" };

/** A `<mention>` block's opening line: its number, type, the type's ids, label, then the plugin's own attributes. */
function open(
	n: number,
	sent: PlacedMention,
	attributes: readonly Attribute[],
	extra: readonly Attribute[],
): TextContent {
	return { type: "text", text: `<mention ${attributesText(n, sent, attributes, extra)}>` };
}

/** A `<mention>` block without content (`<mention … />`). */
function tag(
	n: number,
	sent: PlacedMention,
	attributes: readonly Attribute[],
	extra: readonly Attribute[],
): TextContent {
	return { type: "text", text: `<mention ${attributesText(n, sent, attributes, extra)}/>` };
}

/**
 * The longest label or reason a block writes, in characters: the said text keeps the whole label, and a block's own
 * text must stay small beside what it carries.
 */
const WORDS_MAX = 200;

/**
 * A block's attributes in a fixed order (the same mention is the same text, for the prompt cache), every value escaped,
 * the label and the plugin's reasons cut to `WORDS_MAX`.
 */
function attributesText(
	n: number,
	sent: PlacedMention,
	attributes: readonly Attribute[],
	extra: readonly Attribute[],
): string {
	const words = (value: string): string => (value.length > WORDS_MAX ? `${value.slice(0, WORDS_MAX)}…` : value);
	const all: Attribute[] = [
		["n", String(n)],
		// In agent form, as every name the agents read (a thing kind's type is the kind: its tools' namespace).
		["type", agentKind(sent.type)],
		...attributes,
		["label", words(sent.label)],
		...extra.map(([name, value]): Attribute => [name, words(value)]),
	];
	return all.map(([name, value]) => `${name}="${escapeAttribute(value)}"`).join(" ");
}

/** `value` safe inside a double-quoted attribute: labels are people's words, reasons a type's. */
function escapeAttribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

/** An expansion's content within a budget: what is kept, its images, and why it was cut (if). */
type Fitted = {
	readonly content: readonly (TextContent | ImageContent)[];
	readonly images: number;
	readonly cut: string | undefined;
};

const ENCODER = new TextEncoder();

/** What the plugin's backstop says it left out: text (the longer, reserved in each block's own text), images. */
const TEXT_CUT = "the text past this message's limit was left out; read it with your tools";
const IMAGES_CUT = "images past this message's limit were left out";

/**
 * `expanded`'s content cut to `bytes` bytes of text (UTF-8), `lines` lines and `images` images (at most one per
 * mention): the plugin's backstop to a type that gave more than its budget.
 */
function fit(expanded: Extract<Expanded, { kind: "expanded" }>, bytes: number, lines: number, images: number): Fitted {
	const content: (TextContent | ImageContent)[] = [];
	let leftBytes = bytes;
	let leftLines = lines;
	const allowed = Math.min(images, MENTION_BUDGET.images);
	let leftImages = allowed;
	let cut: string | undefined;
	for (const block of expanded.content) {
		if (block.type === "image") {
			if (leftImages > 0) {
				content.push(block);
				leftImages -= 1;
			} else cut = IMAGES_CUT;
			continue;
		}
		const kept = cutText(block.text, leftLines, leftBytes);
		if (kept.text !== "") content.push(kept.text === block.text ? block : { type: "text", text: kept.text });
		leftBytes -= kept.bytes;
		leftLines -= kept.lines;
		if (kept.text !== block.text) cut = TEXT_CUT;
	}
	return { content, images: allowed - leftImages, cut };
}

/**
 * `text` cut to at most `lines` lines and `bytes` UTF-8 bytes (never inside a character), with its size kept: a scan
 * that stops at the first character past either limit, so a text far past the budget costs only the budget.
 */
export function cutText(text: string, lines: number, bytes: number): { text: string; bytes: number; lines: number } {
	if (lines <= 0) return { text: "", bytes: 0, lines: 0 };
	let end = 0;
	let size = 0;
	let count = 1;
	for (const char of text) {
		const code = char.codePointAt(0)!;
		const width = code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
		if (size + width > bytes) break;
		if (char === "\n") {
			if (count === lines) break;
			count += 1;
		}
		size += width;
		end += char.length;
	}
	return { text: text.slice(0, end), bytes: size, lines: end === 0 ? 0 : count };
}
