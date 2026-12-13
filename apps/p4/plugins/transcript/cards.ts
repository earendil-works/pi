// A tool call as its card sees it (target §18, "Tool cards"): the call's fields from Durable's live slot while it runs
// (`pending`, `running`, `sleeping` and `waiting` as `parked`, `done`) with its running output and `details()`, then
// from its result entry (its text without the diagnostics Durable appends to it, `details`, images, diagnostics, the
// time it ran; code
// mode's nested calls from its `details.calls`, their arguments parsed whole where code mode kept them whole); what it
// gave back as shown (`shownOutput`: a failure without output by its error's words); how it ended from the result's
// last diagnostic (`interrupted`: a restart cut it, counted as an error; `aborted` and `abandoned`: cancelled). And a
// call's words (`callLabel`: the card's `running` words while it runs, else its `describe` words), which a card row
// and a run's line show alike; and a run's summary: each tool's card's summary for its calls, in the order the tools
// were first called, the generic words for a tool without a card.

import type { JsonObject, JsonValue, MessageData, SessionId, TableItem } from "@earendil-works/p4/v1";
import type { ImageReference } from "@earendil-works/p4/v1/sessions";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import type {
	CallStatus,
	CardArgs,
	CardCall,
	Label,
	NestedCall,
	ToolCall,
	ToolCard,
	ToolCardEntry,
	ToolDiagnostic,
} from "./contract.web.ts";
import type { LiveNestedSlot, LiveSlot } from "./live-store.ts";
import type { CallRef, ResultPlacement } from "./rows.ts";

/** A result entry's model message, as far as cards read it. */
type ResultMessage = {
	readonly content: readonly ({ type: "text"; text: string } | ImageReference)[];
	readonly isError: boolean;
	readonly details?: JsonValue;
	/** How long the tool ran, as Durable measured it. */
	readonly durationMs?: number;
};

/** A script's nested call as code mode's result details list it. */
type ListedCall = {
	readonly id: number;
	readonly name: string;
	readonly args: string;
	readonly status: "running" | "ok" | "error" | "cancelled";
	readonly durationMs?: number;
	readonly error?: string;
	/** Its tool's `summarize()` of it, kept whole; absent in a result stored before summaries existed. */
	readonly summary?: JsonObject;
};

/** Code mode's tool (Durable's `CODEMODE_TOOL_NAME`, a worker export the page can't import). */
export const CODEMODE_TOOL = "codemode";

/** A card's line for `call`: its label's verb and object (`text` writes the verb), else the generic words. */
export function cardWords(label: Label | undefined, call: CardCall, text: (message: MessageData) => string): string {
	return label === undefined ? genericWords(call) : [text(label.verb), label.object].filter(Boolean).join(" ");
}

/**
 * A call's label (its card's): the `running` words while it runs or waits to (else the `describe` words), the
 * `describe` words after; none without a card, or a card without words (the generic words then).
 */
export function callLabel(card: ToolCard | undefined, call: CardCall): Label | undefined {
	const running = call.status === "running" || call.status === "pending";
	return (running ? card?.running?.(call) : undefined) ?? card?.describe?.(call).label;
}

/** A short string argument the generic card names a call by: at most this long. */
const SHORT = 120;

/** The generic card's words: the tool's name and its first short string argument. */
export function genericWords(call: CardCall): string {
	const argument = shortArgument(call);
	return argument === undefined ? call.name : `${call.name} ${argument}`;
}

/**
 * A call's first short string argument, what the generic words name after the tool's name (in the code typeface on a
 * run's line); none for cut arguments or none short enough. The model's arguments: a trust boundary.
 */
export function shortArgument(call: CardCall): string | undefined {
	if (call.args.kind === "cut") return undefined;
	return Object.values(call.args.value).find(
		(value): value is string => typeof value === "string" && value.trim() !== "" && value.length <= SHORT,
	);
}

/** `call`'s status: its result's, else its slot's, else pending while its run goes on and interrupted after. */
export function callStatus(call: CallRef, slot: LiveSlot | undefined, busy: boolean): CallStatus {
	if (call.result !== undefined) return resultStatus(call.result);
	switch (slot?.status) {
		case "pending":
			return "pending";
		case "running":
			return "running";
		case "sleeping":
		case "waiting":
			return "parked";
		case "done":
			return "done";
		case undefined:
			return busy ? "pending" : "interrupted";
	}
}

/** The call as its card's `describe`, `running` and `failure` get it. */
export function cardCallOf(call: CallRef, status: CallStatus, session: SessionId): CardCall {
	return {
		name: call.name,
		args: { kind: "object", value: call.args },
		status,
		session,
		...(call.turn === undefined ? {} : { turn: call.turn }),
	};
}

/** The call as its card's `Result` and `Detail` get it: live fields from `slot`, settled ones from its result. */
export function toolCallOf(
	call: CallRef,
	slot: LiveSlot | undefined,
	nested: readonly LiveNestedSlot[] | undefined,
	status: CallStatus,
	session: SessionId,
): ToolCall {
	const card = cardCallOf(call, status, session);
	const result = call.result;
	if (result === undefined) {
		return {
			...card,
			toolCall: call.toolCall,
			...(status === "parked" ? { parked: true as const } : {}),
			output: slot?.output ?? "",
			...(slot?.details === undefined ? {} : { details: slot.details }),
			images: [],
			diagnostics: slot?.diagnostics ?? [],
			...(nested === undefined ? {} : { calls: nested.map((each) => keptNested(each, card)) }),
		};
	}
	const message = result.model?.[0] as unknown as ResultMessage;
	const diagnostics = diagnosticsOf(result);
	// Durable appends the diagnostics, rendered for the model, as the content's last text: not the tool's output, and
	// the card has them as `diagnostics`.
	const content = diagnostics.length === 0 ? message.content : message.content.slice(0, -1);
	// Only code mode's result lists a script's calls in `details.calls` (its schema); another tool's details are its
	// own.
	const listed =
		call.name === CODEMODE_TOOL
			? (message.details as { calls?: readonly ListedCall[] } | undefined)?.calls
			: undefined;
	return {
		...card,
		toolCall: call.toolCall,
		output: content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
		...(message.details === undefined ? {} : { details: message.details }),
		images: content.filter((part): part is ImageReference => part.type === "image"),
		diagnostics,
		...(message.durationMs === undefined ? {} : { durationMs: message.durationMs }),
		...(listed === undefined ? {} : { calls: listed.map((each) => settledNested(each, call.toolCall, card)) }),
	};
}

/**
 * What a call gave back, as its step and the generic card show it: its own output; for a failed call without any, why
 * it failed (its error diagnostics' words). Durable's other notes (info and warnings) are not output.
 */
export function shownOutput(call: ToolCall): string {
	const own = call.output.trimEnd();
	if (own !== "" || !callFailed(call.status)) return own;
	return call.diagnostics
		.filter((each) => each.severity === "error")
		.map((each) => each.message)
		.join("\n");
}

/** Whether a call failed: an error, or cut by a restart. */
export function callFailed(status: CallStatus): boolean {
	return status === "error" || status === "interrupted";
}

/**
 * A run's summary of `calls`, in the order the tools were first called: each tool's summary (`cards`'), else the
 * generic words naming the tool with its count (`generic`: "used web_fetch 3 times"), joined; the first part capitalized
 * by its own words (each summary writes its own case). A call known only by its result counts under its tool's name too:
 * no card sees it.
 */
export function activityWords(
	calls: readonly Pick<CallRef, "kind" | "name">[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	text: (message: MessageData) => string,
	generic: (tool: string, count: number) => string,
	join: (parts: readonly string[]) => string,
): string {
	const carded = new Map<string, number>();
	const uncarded = new Map<string, number>();
	const order: string[] = [];
	for (const call of calls) {
		const counts =
			call.kind === "call" && cards?.get(call.name)?.value.card.summary !== undefined ? carded : uncarded;
		if (!carded.has(call.name) && !uncarded.has(call.name)) order.push(call.name);
		counts.set(call.name, (counts.get(call.name) ?? 0) + 1);
	}
	const parts: string[] = [];
	for (const tool of order) {
		const count = carded.get(tool);
		const summary = count === undefined ? undefined : cards?.get(tool)?.value.card.summary?.(count);
		if (summary !== undefined)
			parts.push(
				text(
					summary.message.params.length === 0 ? { ...summary.message, params: [summary.count] } : summary.message,
				),
			);
		const bare = uncarded.get(tool);
		if (bare !== undefined) parts.push(generic(tool, bare));
	}
	return join(parts);
}

/** How a result ended: by its last diagnostic's code, else its error flag. */
function resultStatus(result: EntryRecord): CallStatus {
	switch (diagnosticsOf(result).at(-1)?.code) {
		case "interrupted":
			return "interrupted";
		case "aborted":
		case "abandoned":
			return "cancelled";
	}
	return (result.model?.[0] as unknown as ResultMessage | undefined)?.isError === true ? "error" : "done";
}

/** A result entry's diagnostics (Durable's `pi.tool-result` data). */
function diagnosticsOf(result: EntryRecord): readonly ToolDiagnostic[] {
	return (result.data as { diagnostics?: readonly ToolDiagnostic[] } | undefined)?.diagnostics ?? [];
}

/**
 * Each live slot's nested call, as last made: the live store keeps an unchanged slot's object, so a frame changing one
 * call of a script gives the others' cards the same call, and their memos hold.
 */
const LIVE_NESTED = new WeakMap<LiveNestedSlot, NestedCall>();

/** `slot`'s nested call in `script`'s turn: the one made for it before while the session and turn are the same. */
function keptNested(slot: LiveNestedSlot, script: Pick<CardCall, "session" | "turn">): NestedCall {
	const kept = LIVE_NESTED.get(slot);
	if (kept !== undefined && kept.session === script.session && kept.turn === script.turn) return kept;
	const made = liveNested(slot, script);
	LIVE_NESTED.set(slot, made);
	return made;
}

/** A running script's nested call from its slot, in the script's turn (`script`'s session and turn). */
export function liveNested(slot: LiveNestedSlot, script: Pick<CardCall, "session" | "turn">): NestedCall {
	const status: CallStatus =
		slot.summary !== undefined
			? slot.summary.isError
				? "error"
				: "done"
			: slot.status === "sleeping" || slot.status === "waiting"
				? "parked"
				: slot.status;
	return {
		name: slot.name,
		args: { kind: "object", value: slot.arguments as JsonObject },
		status,
		session: script.session,
		...(script.turn === undefined ? {} : { turn: script.turn }),
		toolCall: slot.callId,
		depth: slot.callId.split("/").length - 1,
		...(slot.output === undefined ? {} : { output: slot.output }),
		...(slot.details === undefined ? {} : { details: slot.details }),
		...(slot.summary?.error === undefined ? {} : { error: slot.summary.error }),
		...(slot.summary?.durationMs === undefined ? {} : { durationMs: slot.summary.durationMs }),
	};
}

/**
 * A script's call as a call of the run, for the card functions that read one (`description`, `failure`, `input`,
 * `output`): its error as its text when it failed (a failed call's result is its error), else its live output (a
 * settled script keeps none), with no images or diagnostics; parked while its slot sleeps, as `toolCallOf` says.
 */
export function nestedToolCall(nested: NestedCall): ToolCall {
	const { depth: _, error, output, ...call } = nested;
	return {
		...call,
		...(nested.status === "parked" ? { parked: true as const } : {}),
		output: error ?? output ?? "",
		images: [],
		diagnostics: [],
	};
}

/**
 * A settled script's nested call from its result's list, in the script's turn: its arguments whole when their compact
 * JSON was short enough to keep (most calls), else the cut text; its tool's summary of it when the list kept one.
 */
function settledNested(listed: ListedCall, parent: string, script: Pick<CardCall, "session" | "turn">): NestedCall {
	return {
		name: listed.name,
		args: listedArgs(listed.args),
		status: listed.status === "ok" ? "done" : listed.status,
		session: script.session,
		...(script.turn === undefined ? {} : { turn: script.turn }),
		toolCall: `${parent}/c${listed.id}`,
		depth: 1,
		...(listed.error === undefined ? {} : { error: listed.error }),
		...(listed.durationMs === undefined ? {} : { durationMs: listed.durationMs }),
		...(listed.summary === undefined ? {} : { summary: listed.summary }),
	};
}

/**
 * A listed call's arguments: code mode keeps them as compact JSON cut for display, so a short call's parse whole (an
 * object) and a long one's doesn't (the cut text). Stored text, a trust boundary: parsed, never trusted.
 */
function listedArgs(text: string): CardArgs {
	try {
		const value: unknown = JSON.parse(text);
		if (typeof value === "object" && value !== null && !Array.isArray(value))
			return { kind: "object", value: value as JsonObject };
	} catch {
		// Cut: no longer JSON.
	}
	return { kind: "cut", text };
}

/** No standalone tools. */
const NO_TOOLS: ReadonlySet<string> = new Set();

/** The names of the tools whose cards are `standalone`: their calls are rows of their own, outside their run. */
export function standaloneTools(cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined): ReadonlySet<string> {
	const names = [...(cards?.values() ?? [])].filter((item) => item.value.card.standalone === true);
	return names.length === 0 ? NO_TOOLS : new Set(names.map((item) => item.value.tool));
}

/**
 * Where each call's result for the reader shows, by its tool's card (`hasResult`; a card with a `Result` and no
 * `hasResult` after the answer): a committed call as its result says it ended, one still running as pending. And a
 * settled script's calls whose results show after its turn's answer: those of a tool whose card has a `Result` and
 * says so of the call (`hasResult` of it as a call of the run, `nestedToolCall`; in place counts as after, a script's
 * call having no place of its own in the list), a `standalone` tool's left out (they are rows of their own).
 */
export function resultPlacement(
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	session: SessionId,
): ResultPlacement {
	return {
		of: (call) => {
			const card = cards?.get(call.name)?.value.card;
			if (card?.result === undefined) return false;
			if (card.hasResult === undefined) return "after";
			const status = call.result === undefined ? "pending" : resultStatus(call.result);
			return card.hasResult(toolCallOf(call, undefined, undefined, status, session));
		},
		nested: (call) => {
			if (call.name !== CODEMODE_TOOL || call.result === undefined) return NO_RESULTS;
			// Code mode's result lists a script's calls in `details.calls` (its schema).
			const details = (call.result.model?.[0] as unknown as ResultMessage | undefined)?.details;
			const listed = (details as { calls?: readonly ListedCall[] } | undefined)?.calls ?? [];
			const script = { session, ...(call.turn === undefined ? {} : { turn: call.turn }) };
			const shown: { readonly toolCall: string; readonly name: string }[] = [];
			for (const each of listed) {
				// The cards first: only a call of a tool with a result is made a call to ask.
				const card = cards?.get(each.name)?.value.card;
				if (card?.result === undefined || card.standalone === true) continue;
				const nested = settledNested(each, call.toolCall, script);
				if (card.hasResult !== undefined && card.hasResult(nestedToolCall(nested)) === false) continue;
				shown.push({ toolCall: nested.toolCall, name: each.name });
			}
			return shown.length === 0 ? NO_RESULTS : shown;
		},
	};
}

/** No script's call shows a result. */
const NO_RESULTS: readonly { readonly toolCall: string; readonly name: string }[] = [];
