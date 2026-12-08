// The transcript's rows (pure): the committed part from the entries the page holds, recomputed only when they change (a
// commit appended, a page loaded), never per token; and the live tail (the streaming answer, queued inputs, a
// compaction running, a failed run) from the live slices. A turn's consecutive tool calls are one `activity` row, its
// words from the cards' summaries; opened, its calls (and the thoughts between them) follow it as rows of their own, so
// the list virtualizes them like any row. A call of a `standalone` tool is a row of its own outside the activity; a
// script's calls of one follow the script as rows of their own (`nested`: settled, from its result's list; while it
// runs, the live tail's `live-nested`, keyed alike so the list keeps their place). Each call carries the author of the
// input that began its turn, when the loaded entries show it. Every row comes from the row cache: an unchanged row is
// the same object.

import { INPUT_ENTRY, type InputAuthor, inputAuthor, type JsonObject } from "@earendil-works/p4/v1";
import type { AssistantMessage, EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { CODEMODE_TOOL } from "./cards.ts";
import type { LiveSlices } from "./live-store.ts";
import type { RowCache } from "./row-cache.ts";

/**
 * A tool call as rows carry it: its tool call id (pi-ai's), name and arguments, the answer that made it, and its result once there. `kind`
 * says where it came from: the answer that made it (`call`), or only its result, the call lying outside the loaded
 * entries (`result`: no arguments known, so it gets the generic card, never its tool's card).
 */
export type CallRef = {
	readonly kind: "call" | "result";
	readonly toolCall: string;
	readonly name: string;
	readonly args: JsonObject;
	readonly entry: EntryRecord;
	readonly result: EntryRecord | undefined;
	/** Who began the call's turn, as the loaded entries show it (`CardCall.turn`). */
	readonly turn: InputAuthor | undefined;
};

/** What a marker row marks: the context compacted, handed off or begun anew, or a run stopped. */
export type MarkerKind = "compacted" | "handoff" | "reset" | "stopped";

/** A gap between entries the page holds (Durable's), which the row loads when shown. */
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;

/** One committed row. */
export type Row =
	/** The top edge: earlier entries to load (`more`), or the conversation's start. */
	| { readonly kind: "edge"; readonly key: "edge"; readonly more: boolean }
	| { readonly kind: "gap"; readonly key: string; readonly gap: Gap }
	| { readonly kind: "user"; readonly key: string; readonly entry: EntryRecord }
	/** An answer's text and thinking; `final` when its turn is over (no calls follow), with its footer. */
	| { readonly kind: "answer"; readonly key: string; readonly entry: EntryRecord; readonly final: boolean }
	| { readonly kind: "activity"; readonly key: string; readonly calls: readonly CallRef[]; readonly open: boolean }
	| { readonly kind: "call"; readonly key: string; readonly call: CallRef }
	/** A settled script's call of a `standalone` tool (`toolCall`, its call id), right after the script's activity. */
	| { readonly kind: "nested"; readonly key: string; readonly call: CallRef; readonly toolCall: string }
	/** The thinking of a step that wrote no text, shown in an open activity. */
	| { readonly kind: "thought"; readonly key: string; readonly entry: EntryRecord }
	/** Another plugin's entry kind, drawn by its renderer (or its model message). */
	| { readonly kind: "entry"; readonly key: string; readonly entry: EntryRecord }
	| { readonly kind: "marker"; readonly key: string; readonly entry: EntryRecord; readonly marks: MarkerKind }
	/** An answer that failed: its error, as a notice. */
	| { readonly kind: "failed"; readonly key: string; readonly entry: EntryRecord };

/** One row of the live tail. */
export type TailRow =
	| { readonly kind: "streaming"; readonly key: string }
	| { readonly kind: "queued"; readonly key: string; readonly item: number }
	| { readonly kind: "compacting"; readonly key: string }
	| { readonly kind: "run-failed"; readonly key: string }
	/** A running script's call of a `standalone` tool (`toolCall`), its script's call `parent`. */
	| { readonly kind: "live-nested"; readonly key: string; readonly parent: string; readonly toolCall: string };

/** Any row the list draws. */
export type AnyRow = Row | TailRow;

/**
 * The entry kinds the rows know (Durable's built-in ones, and the harness's input entry); any other is another
 * plugin's (`entry`).
 */
const KNOWN = {
	input: INPUT_ENTRY,
	user: "pi.user",
	assistant: "pi.assistant",
	toolResult: "pi.tool-result",
	compaction: "pi.compaction",
	reset: "pi.reset",
	system: "pi.system",
} as const;

/** A script's call's row key, the same live and settled. */
export function nestedKey(toolCall: string): string {
	return `n:${toolCall}`;
}

/** The response an answer belongs to: its start time, the same while it streams and once committed. */
export function answerKey(message: { readonly timestamp: number }): string {
	return `a:${message.timestamp}`;
}

/**
 * The committed rows of `items`, opened activities' calls in place (`open`: their keys), each row from `cache` (see
 * the file's head). One pass over the items for the results and the calls made, one for the rows. A result whose call
 * lies outside the loaded items (above the window) is a call of its own with what the result says (the generic card's
 * name and output), until a page brings the call: then the call has it. `standalone` names the tools whose calls are
 * rows of their own.
 */
export function committedRows(
	items: readonly TranscriptItem[],
	open: ReadonlySet<string>,
	cache: RowCache<Row>,
	calls: CallCache,
	standalone: ReadonlySet<string>,
): readonly Row[] {
	const results = new Map<string, EntryRecord>();
	const called = new Set<string>();
	for (const item of items) {
		if (item.kind !== "entry") continue;
		if (item.entry.kind === KNOWN.assistant) {
			for (const part of (item.entry.model?.[0] as AssistantMessage | undefined)?.content ?? []) {
				if (part.type === "toolCall") called.add(part.id);
			}
		} else if (item.entry.kind === KNOWN.toolResult) {
			const id = (item.entry.model?.[0] as { toolCallId?: string } | undefined)?.toolCallId;
			if (id !== undefined) results.set(id, item.entry);
		}
	}
	const rows: Row[] = [];
	const activity = new Activity(rows, open, cache, standalone);
	// The conversation's start is a turn's edge; earlier entries to load or a gap leave the next input unknown (it may
	// be a steer into a turn whose start isn't loaded) until a turn ends.
	const turns = new Turns(items[0]?.kind !== "earlier");
	rows.push(
		cache.row("edge", [items[0]?.kind === "earlier"], () => ({
			kind: "edge",
			key: "edge",
			more: items[0]?.kind === "earlier",
		})),
	);
	for (const item of items) {
		if (item.kind === "earlier") continue;
		if (item.kind === "gap") {
			activity.flush();
			turns.unknown();
			const key = `gap:${item.after}`;
			rows.push(cache.row(key, [item], () => ({ kind: "gap", key, gap: item })));
			continue;
		}
		const entry = item.entry;
		switch (entry.kind) {
			case KNOWN.toolResult: {
				const id = (entry.model?.[0] as { toolCallId?: string } | undefined)?.toolCallId;
				if (id !== undefined && !called.has(id)) activity.call(calls.ofResult(entry, id, turns.author));
				break;
			}
			case KNOWN.system:
				break;
			case KNOWN.assistant:
				assistantRows(entry, results, activity, rows, cache, calls, turns);
				break;
			case KNOWN.input:
			case KNOWN.user: {
				activity.flush();
				turns.input(entry);
				const key = `e:${entry.id}`;
				rows.push(cache.row(key, [entry], () => ({ kind: "user", key, entry })));
				break;
			}
			case KNOWN.compaction:
			case KNOWN.reset: {
				activity.flush();
				const marks: MarkerKind =
					entry.kind === KNOWN.compaction ? "compacted" : entry.model === undefined ? "reset" : "handoff";
				const key = `m:${entry.id}`;
				rows.push(cache.row(key, [entry], () => ({ kind: "marker", key, entry, marks })));
				break;
			}
			default: {
				activity.flush();
				const key = `e:${entry.id}`;
				rows.push(cache.row(key, [entry], () => ({ kind: "entry", key, entry })));
			}
		}
	}
	activity.flush();
	cache.sweep();
	return rows;
}

/** An answer's rows: its text as an answer row, its thinking or calls into the turn's activity, a stop or failure. */
function assistantRows(
	entry: EntryRecord,
	results: ReadonlyMap<string, EntryRecord>,
	activity: Activity,
	rows: Row[],
	cache: RowCache<Row>,
	calls: CallCache,
	turns: Turns,
): void {
	const message = entry.model?.[0] as AssistantMessage | undefined;
	if (message === undefined) return;
	const parts = message.content;
	const text = parts.some((part) => part.type === "text" && part.text.trim() !== "");
	const thinking = parts.some((part) => part.type === "thinking" && part.thinking.trim() !== "");
	const called = parts.filter((part) => part.type === "toolCall");
	if (text || (thinking && called.length === 0)) {
		activity.flush();
		const key = answerKey(message);
		const final = called.length === 0;
		rows.push(cache.row(key, [entry], () => ({ kind: "answer", key, entry, final })));
	} else if (thinking) {
		activity.thought(entry);
	}
	for (const part of called) activity.call(calls.of(part, entry, results.get(part.id), turns.author));
	// A turn ends with its answer (no calls), a stop or a failure.
	if (called.length === 0 || message.stopReason === "aborted" || message.stopReason === "error") turns.end();
	if (message.stopReason === "aborted") {
		activity.flush();
		const key = `stop:${entry.id}`;
		rows.push(cache.row(key, [entry], () => ({ kind: "marker", key, entry, marks: "stopped" })));
	} else if (message.stopReason === "error") {
		activity.flush();
		const key = `fail:${entry.id}`;
		rows.push(cache.row(key, [entry], () => ({ kind: "failed", key, entry })));
	}
}

/**
 * Who began the turn being read: the author of the first input after a turn's end (an input entry's; Durable's own
 * `pi.user` has none), `undefined` once an input comes while it is unknown (after a gap, or above the loaded entries).
 */
class Turns {
	author: InputAuthor | undefined;
	/** Whether the next input begins a turn: a turn ended before it. */
	#atEdge: boolean;

	constructor(atEdge: boolean) {
		this.#atEdge = atEdge;
	}

	input(entry: EntryRecord): void {
		if (!this.#atEdge) return;
		this.author = inputAuthor(entry);
		this.#atEdge = false;
	}

	end(): void {
		this.#atEdge = true;
	}

	unknown(): void {
		this.author = undefined;
		this.#atEdge = false;
	}
}

/** One step of a turn's activity: a call, or the thinking of a step that wrote no text. */
type Step =
	| { readonly kind: "call"; readonly call: CallRef }
	| { readonly kind: "thought"; readonly entry: EntryRecord };

/** A turn's run of calls (and the thoughts between them) being collected into one activity row. */
class Activity {
	readonly #rows: Row[];
	readonly #open: ReadonlySet<string>;
	readonly #cache: RowCache<Row>;
	readonly #standalone: ReadonlySet<string>;
	#calls: CallRef[] = [];
	#steps: Step[] = [];

	constructor(rows: Row[], open: ReadonlySet<string>, cache: RowCache<Row>, standalone: ReadonlySet<string>) {
		this.#rows = rows;
		this.#open = open;
		this.#cache = cache;
		this.#standalone = standalone;
	}

	/**
	 * Adds `call` to the run; a `standalone` tool's call (known by its call, not only its result) ends the run and is a
	 * row of its own, and a settled script with calls of one ends the run with them after it.
	 */
	call(call: CallRef): void {
		if (call.kind === "call" && this.#standalone.has(call.name)) {
			this.flush();
			const key = `c:${call.toolCall}`;
			this.#rows.push(this.#cache.row(key, [call], () => ({ kind: "call", key, call })));
			return;
		}
		this.#calls.push(call);
		this.#steps.push({ kind: "call", call });
		const shown = this.#shownCalls(call);
		if (shown.length === 0) return;
		this.flush();
		for (const toolCall of shown) {
			const key = nestedKey(toolCall);
			this.#rows.push(this.#cache.row(key, [call], () => ({ kind: "nested", key, call, toolCall })));
		}
	}

	/** The call ids of settled script `call`'s calls of `standalone` tools, in order (code mode's `details.calls`). */
	#shownCalls(call: CallRef): readonly string[] {
		if (call.name !== CODEMODE_TOOL || call.result === undefined || this.#standalone.size === 0) return [];
		// Code mode's result lists a script's calls in `details.calls` (its schema).
		const details = (call.result.model?.[0] as { details?: { calls?: readonly ListedName[] } } | undefined)?.details;
		return (details?.calls ?? [])
			.filter((listed) => this.#standalone.has(listed.name))
			.map((listed) => `${call.toolCall}/c${listed.id}`);
	}

	thought(entry: EntryRecord): void {
		this.#steps.push({ kind: "thought", entry });
	}

	/** Ends the run: its row, and its steps' rows when it is open. */
	flush(): void {
		const calls = this.#calls;
		const steps = this.#steps;
		this.#calls = [];
		this.#steps = [];
		if (calls.length === 0) return;
		const key = `act:${calls[0]!.toolCall}`;
		const open = this.#open.has(key);
		this.#rows.push(this.#cache.row(key, [open, ...calls], () => ({ kind: "activity", key, calls, open })));
		if (!open) return;
		for (const step of steps) {
			switch (step.kind) {
				case "call": {
					const { call } = step;
					const callKey = `c:${call.toolCall}`;
					this.#rows.push(this.#cache.row(callKey, [call], () => ({ kind: "call", key: callKey, call })));
					break;
				}
				case "thought": {
					const { entry } = step;
					const thoughtKey = `t:${entry.id}`;
					this.#rows.push(
						this.#cache.row(thoughtKey, [entry], () => ({ kind: "thought", key: thoughtKey, entry })),
					);
				}
			}
		}
	}
}

/** A script's call as code mode's result lists it, as far as the rows read it. */
type ListedName = { readonly id: number; readonly name: string };

/**
 * Each call's `CallRef`, kept per tool-call part while its result and its turn's author stay the same (weak: parts
 * leave with entries).
 */
export class CallCache {
	readonly #refs = new WeakMap<object, CallRef>();

	/** The call of `part` in `entry`, with `result`, in a turn `turn` began. */
	of(
		part: { readonly id: string; readonly name: string; readonly arguments: Record<string, unknown> },
		entry: EntryRecord,
		result: EntryRecord | undefined,
		turn: InputAuthor | undefined,
	): CallRef {
		const kept = this.#refs.get(part);
		if (kept !== undefined && kept.result === result && kept.turn === turn) return kept;
		const ref: CallRef = {
			kind: "call",
			toolCall: part.id,
			name: part.name,
			args: part.arguments as JsonObject,
			entry,
			result,
			turn,
		};
		this.#refs.set(part, ref);
		return ref;
	}

	/** The call of result `result` (call `id`) whose call isn't loaded: its tool's name, no arguments, the result. */
	ofResult(result: EntryRecord, toolCall: string, turn: InputAuthor | undefined): CallRef {
		const kept = this.#refs.get(result);
		if (kept !== undefined && kept.turn === turn) return kept;
		const name = (result.model?.[0] as { toolName?: string } | undefined)?.toolName ?? "";
		const ref: CallRef = { kind: "result", toolCall, name, args: {}, entry: result, result, turn };
		this.#refs.set(result, ref);
		return ref;
	}
}

/**
 * The live tail's rows: running scripts' calls of `standalone` tools (keyed as their settled rows will be), the
 * streaming answer (keyed as its committed answer will be, so the list keeps its height), queued inputs, a compaction
 * running, a failed run. `previous` is kept when its rows have the same keys.
 */
export function tailRows(
	slices: Pick<LiveSlices, "answer" | "busy" | "failure" | "compactions" | "queued" | "nested">,
	committed: ReadonlySet<string>,
	standalone: ReadonlySet<string>,
	previous: readonly TailRow[],
): readonly TailRow[] {
	const rows: TailRow[] = [];
	if (standalone.size > 0) {
		for (const [parent, group] of slices.nested) {
			for (const slot of group) {
				const key = nestedKey(slot.callId);
				if (standalone.has(slot.name) && !committed.has(key))
					rows.push({ kind: "live-nested", key, parent, toolCall: slot.callId });
			}
		}
	}
	const answer = slices.answer;
	if (answer !== undefined && !committed.has(answerKey(answer)))
		rows.push({ kind: "streaming", key: answerKey(answer) });
	for (const compaction of slices.compactions ?? [])
		rows.push({ kind: "compacting", key: `cmp:${compaction.taskId}` });
	// Queued inputs show; a queued write is an entry waiting for a boundary, drawn once it is committed.
	for (const input of slices.queued) {
		if (input.mode !== "write") rows.push({ kind: "queued", key: `q:${input.id}`, item: input.id });
	}
	// A stopped run shows as the "Stopped" marker of its committed answer; any other failure as a notice here.
	if (slices.failure !== undefined && slices.failure.reason !== "aborted" && !slices.busy)
		rows.push({ kind: "run-failed", key: `rf:${slices.failure.taskId}` });
	return rows.length === previous.length && rows.every((row, i) => row.key === previous[i]!.key) ? previous : rows;
}
