// A tool call as its card sees it (target §18, "Tool cards"): from Durable's live slot while it runs, then its result.
// How it ended comes from the result's last diagnostic: `interrupted` (a restart cut it) counts as an error.

import type { JsonObject, JsonValue, MessageData, SessionId, TableItem } from "@earendil-works/pi-roam/v1";
import type { ImageReference } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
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
	/** What it acted on (its tool's `subject()`), kept whole; absent in a stored result without subjects. */
	readonly subject?: JsonObject;
};

/** Where a part of a run's summary stands (`ToolCard.summary`'s `place`). */
type SummaryPlace = "first" | "later";

/** Code mode's tool (Durable's `CODEMODE_TOOL_NAME`, a worker export the page can't import). */
export const CODEMODE_TOOL = "codemode";

/**
 * A call's label (its card's): the `running` words while it runs or waits to (else the `describe` words), the
 * `describe` words after; none without a card, or a card without words (the generic words then).
 */
export function callLabel(card: ToolCard | undefined, call: CardCall): Label | undefined {
	const running = call.status === "running" || call.status === "pending";
	return (running ? card?.running?.(call) : undefined) ?? card?.describe?.(call);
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
	const listed = listedCalls(call);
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
 * A settled script's calls as code mode's result lists them (`details.calls`, its schema); none for a call that isn't
 * a settled script (another tool's details are its own) or a list without them.
 */
export function listedCalls(call: CallRef): readonly ListedCall[] | undefined {
	if (call.name !== CODEMODE_TOOL || call.result === undefined) return undefined;
	const details = (call.result.model?.[0] as unknown as ResultMessage | undefined)?.details;
	return (details as { calls?: readonly ListedCall[] } | undefined)?.calls;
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
 * generic words naming the tool with its count (`generic`: "Used web_fetch 3 times"), joined by `join` (the reader's
 * language's message). Each part is told its place (`first`, `later`) and written as its language wants it there: no
 * case is changed here. A call known only by its result counts under its tool's name too: no card sees it.
 */
export function activityWords(
	calls: readonly Pick<CallRef, "kind" | "name">[],
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	text: (message: MessageData) => string,
	generic: (tool: string, count: number, place: SummaryPlace) => string,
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
		const summary = count === undefined ? undefined : cards?.get(tool)?.value.card.summary?.(count, placeOf(parts));
		if (summary !== undefined)
			parts.push(
				text(
					summary.message.params.length === 0 ? { ...summary.message, params: [summary.count] } : summary.message,
				),
			);
		const bare = uncarded.get(tool);
		if (bare !== undefined) parts.push(generic(tool, bare, placeOf(parts)));
	}
	return join(parts);
}

/** The place of the part after `parts`. */
function placeOf(parts: readonly string[]): SummaryPlace {
	return parts.length === 0 ? "first" : "later";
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

/** `slot`'s nested call in `script`'s session: the one made for it before while the session is the same. */
function keptNested(slot: LiveNestedSlot, script: Pick<CardCall, "session">): NestedCall {
	const kept = LIVE_NESTED.get(slot);
	if (kept !== undefined && kept.session === script.session) return kept;
	const made = liveNested(slot, script);
	LIVE_NESTED.set(slot, made);
	return made;
}

/** A running script's nested call from its slot, in the script's session (`script`'s). */
export function liveNested(slot: LiveNestedSlot, script: Pick<CardCall, "session">): NestedCall {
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
 * A settled script's nested call from its result's list, in the script's session: its arguments whole when their compact
 * JSON was short enough to keep (most calls), else the cut text; what it acted on as its list kept it (`subject`,
 * `null` when the list kept none).
 */
function settledNested(listed: ListedCall, parent: string, script: Pick<CardCall, "session">): NestedCall {
	return {
		name: listed.name,
		args: listedArgs(listed.args),
		status: listed.status === "ok" ? "done" : listed.status,
		session: script.session,
		toolCall: `${parent}/c${listed.id}`,
		depth: 1,
		...(listed.error === undefined ? {} : { error: listed.error }),
		...(listed.durationMs === undefined ? {} : { durationMs: listed.durationMs }),
		subject: listed.subject ?? null,
	};
}

/**
 * A listed call's arguments: code mode keeps them as compact JSON cut for display, so a short call's parse whole (an
 * object) and a long one's doesn't (the cut text). Stored text, a trust boundary: parsed, never trusted.
 */
export function listedArgs(text: string): CardArgs {
	try {
		const value: unknown = JSON.parse(text);
		if (typeof value === "object" && value !== null && !Array.isArray(value))
			return { kind: "object", value: value as JsonObject };
	} catch {
		// Cut: no longer JSON.
	}
	return { kind: "cut", text };
}

/** The tools some of whose calls are rows of their own, by name: all of them, or those its card's test picks. */
export type Standalone = ReadonlyMap<string, true | ((args: CardArgs) => boolean)>;

/** No standalone tools. */
const NO_TOOLS: Standalone = new Map();

/** The tools whose cards are `standalone` (see `Standalone`). */
export function standaloneTools(cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined): Standalone {
	const shown = [...(cards?.values() ?? [])].filter((item) => item.value.card.standalone !== undefined);
	return shown.length === 0 ? NO_TOOLS : new Map(shown.map((item) => [item.value.tool, item.value.card.standalone!]));
}

/**
 * Whether tool `name`'s call is a row of its own; `args`, its arguments, read only for a tool whose card tests them
 * (a script's listed call keeps them as text, parsed then).
 */
export function isStandalone(standalone: Standalone, name: string, args: () => CardArgs): boolean {
	const which = standalone.get(name);
	return which === true || (which?.(args()) ?? false);
}

/** No script's call shows a result. */
const NO_RESULTS: readonly NestedCall[] = [];

/**
 * Whether each call's result for the reader shows in place, by its tool's card (`hasResult`; a card with a `Result`
 * and no `hasResult`: yes): a committed call as its result says it ended, one still running as pending. And a settled
 * script's calls whose results show at the script's place: those of a tool whose card has a `Result` and says so of the
 * call (`hasResult` of it as a call of the run, `nestedToolCall`), a `standalone` tool's left out (they are rows of
 * their own).
 */
export function resultPlacement(
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	session: SessionId,
): ResultPlacement {
	return {
		of: (call) => {
			const card = cards?.get(call.name)?.value.card;
			if (card?.result === undefined) return false;
			if (card.hasResult === undefined) return true;
			const status = call.result === undefined ? "pending" : resultStatus(call.result);
			return card.hasResult(toolCallOf(call, undefined, undefined, status, session));
		},
		nested: (call) => {
			const listed = listedCalls(call);
			if (listed === undefined) return NO_RESULTS;
			const script = { session };
			const shown: NestedCall[] = [];
			for (const each of listed) {
				// The cards first: only a call of a tool with a result is made a call to ask.
				const card = cards?.get(each.name)?.value.card;
				if (card?.result === undefined) continue;
				if (card.standalone === true || card.standalone?.(listedArgs(each.args))) continue;
				const nested = settledNested(each, call.toolCall, script);
				if (card.hasResult !== undefined && !card.hasResult(nestedToolCall(nested))) continue;
				shown.push(nested);
			}
			return shown.length === 0 ? NO_RESULTS : shown;
		},
	};
}
