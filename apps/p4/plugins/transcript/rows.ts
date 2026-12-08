// The transcript's rows (pure): the committed part from the entries the page holds, recomputed only when they change (a
// commit appended, a page loaded), never per token; and the live tail (the streaming answer, queued inputs, a
// compaction running, a failed run) from the live slices. A turn's consecutive tool calls are one `activity` row, its
// words from the cards' summaries; opened, its calls (and the thoughts between them) follow it as rows of their own, so
// the list virtualizes them like any row. Every row comes from the row cache: an unchanged row is the same object.

import { INPUT_ENTRY, type JsonObject } from "@earendil-works/p4/v1";
import type { AssistantMessage, EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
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
	| { readonly kind: "run-failed"; readonly key: string };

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

/** The response an answer belongs to: its start time, the same while it streams and once committed. */
export function answerKey(message: { readonly timestamp: number }): string {
	return `a:${message.timestamp}`;
}

/**
 * The committed rows of `items`, opened activities' calls in place (`open`: their keys), each row from `cache` (see
 * the file's head). One pass over the items for the results and the calls made, one for the rows. A result whose call
 * lies outside the loaded items (above the window) is a call of its own with what the result says (the generic card's
 * name and output), until a page brings the call: then the call has it.
 */
export function committedRows(
	items: readonly TranscriptItem[],
	open: ReadonlySet<string>,
	cache: RowCache<Row>,
	calls: CallCache,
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
	const activity = new Activity(rows, open, cache);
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
			const key = `gap:${item.after}`;
			rows.push(cache.row(key, [item], () => ({ kind: "gap", key, gap: item })));
			continue;
		}
		const entry = item.entry;
		switch (entry.kind) {
			case KNOWN.toolResult: {
				const id = (entry.model?.[0] as { toolCallId?: string } | undefined)?.toolCallId;
				if (id !== undefined && !called.has(id)) activity.call(calls.ofResult(entry, id));
				break;
			}
			case KNOWN.system:
				break;
			case KNOWN.assistant:
				assistantRows(entry, results, activity, rows, cache, calls);
				break;
			case KNOWN.input:
			case KNOWN.user: {
				activity.flush();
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
	for (const part of called) activity.call(calls.of(part, entry, results.get(part.id)));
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

/** One step of a turn's activity: a call, or the thinking of a step that wrote no text. */
type Step =
	| { readonly kind: "call"; readonly call: CallRef }
	| { readonly kind: "thought"; readonly entry: EntryRecord };

/** A turn's run of calls (and the thoughts between them) being collected into one activity row. */
class Activity {
	readonly #rows: Row[];
	readonly #open: ReadonlySet<string>;
	readonly #cache: RowCache<Row>;
	#calls: CallRef[] = [];
	#steps: Step[] = [];

	constructor(rows: Row[], open: ReadonlySet<string>, cache: RowCache<Row>) {
		this.#rows = rows;
		this.#open = open;
		this.#cache = cache;
	}

	call(call: CallRef): void {
		this.#calls.push(call);
		this.#steps.push({ kind: "call", call });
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

/** Each call's `CallRef`, kept per tool-call part while its result stays the same (weak: parts leave with entries). */
export class CallCache {
	readonly #refs = new WeakMap<object, CallRef>();

	/** The call of `part` in `entry`, with `result`. */
	of(
		part: { readonly id: string; readonly name: string; readonly arguments: Record<string, unknown> },
		entry: EntryRecord,
		result: EntryRecord | undefined,
	): CallRef {
		const kept = this.#refs.get(part);
		if (kept !== undefined && kept.result === result) return kept;
		const ref: CallRef = {
			kind: "call",
			toolCall: part.id,
			name: part.name,
			args: part.arguments as JsonObject,
			entry,
			result,
		};
		this.#refs.set(part, ref);
		return ref;
	}

	/** The call of result `result` (call `id`) whose call isn't loaded: its tool's name, no arguments, the result. */
	ofResult(result: EntryRecord, toolCall: string): CallRef {
		const kept = this.#refs.get(result);
		if (kept !== undefined) return kept;
		const name = (result.model?.[0] as { toolName?: string } | undefined)?.toolName ?? "";
		const ref: CallRef = { kind: "result", toolCall, name, args: {}, entry: result, result };
		this.#refs.set(result, ref);
		return ref;
	}
}

/**
 * The live tail's rows: the streaming answer (keyed as its committed answer will be, so the list keeps its height),
 * queued inputs, a compaction running, a failed run. `previous` is kept when its rows have the same keys.
 */
export function tailRows(
	slices: Pick<LiveSlices, "answer" | "busy" | "failure" | "compactions" | "queued">,
	committed: ReadonlySet<string>,
	previous: readonly TailRow[],
): readonly TailRow[] {
	const rows: TailRow[] = [];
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
