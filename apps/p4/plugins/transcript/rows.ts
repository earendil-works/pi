// The transcript's rows (pure): the committed part from the entries the page holds, recomputed only when they change (a
// commit appended, a page loaded), never per token; and the live tail (the run's line before its first step, the
// streaming answer, queued inputs, a compaction running, a failed run) from the live slices, recomputed per frame but a
// new array only when its rows come or go. A run of the agent's work between two texts (its thinking and tool calls) is
// one `activity` row (p3's activity wheel, Elanor's Ticker): every answer's thinking goes to its run, its text is an
// `answer` row of its own; opened, the run's steps follow it as rows of their own, so the list virtualizes them like
// any row. A call of a `standalone` tool is a row of its own outside the activity; a script's calls of one follow the
// script as rows of their own (`nested`: settled, from its result's list; while it runs, the live tail's `live-nested`,
// keyed alike so the list keeps their place). Each call carries the author of the input that began its turn, when the
// loaded entries show it. Every row comes from the row cache: an unchanged row is the same object.

import { repairOpenEnd } from "@earendil-works/elanor-markdown/core";
import { type EpochMs, epochOf, type JsonObject } from "@earendil-works/p4/v1";
import { INPUT_ENTRY, type InputAuthor, inputAuthor } from "@earendil-works/p4/v1/harness";
import type { AssistantMessage, EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { CODEMODE_TOOL } from "./cards.ts";
import { answerOf, entryTime } from "./content.ts";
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

/** One step of a run: a tool call, or an answer's thinking. */
export type Step =
	| { readonly kind: "call"; readonly call: CallRef }
	| { readonly kind: "thought"; readonly entry: EntryRecord };

/**
 * A step's id in its run: a call's tool call id, a thought's answer's time (`t:<time>`, which the streaming answer has
 * before its entry does). Its run's line names its items by it, and an opened run is kept by its first step's: a
 * row's key follows the row before it, so a page loaded above could give another run an open run's key.
 */
export function stepId(step: Step): string {
	return step.kind === "call" ? step.call.toolCall : thoughtId(entryTime(step.entry));
}

/** The id of the thought of the answer written at `at`. */
export function thoughtId(at: number): string {
	return `t:${at}`;
}

/** What a marker row marks: the context compacted, handed off or begun anew, or a run stopped. */
export type MarkerKind = "compacted" | "handoff" | "reset" | "stopped";

/** A gap between entries the page holds (Durable's), which the row loads when shown. */
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;

/** One committed row. */
export type Row =
	/** The top edge: earlier entries to load (`more`), or the conversation's start. */
	| { readonly kind: "edge"; readonly key: "edge"; readonly more: boolean }
	| { readonly kind: "gap"; readonly key: string; readonly gap: Gap }
	/** A message to the agent. */
	| { readonly kind: "user"; readonly key: string; readonly entry: EntryRecord }
	/** An answer's text (its thinking is its run's); `final` when its turn is over (no calls follow), with its foot. */
	| { readonly kind: "answer"; readonly key: string; readonly entry: EntryRecord; readonly final: boolean }
	/**
	 * A run's steps, opened or not. `answeredAt`: the run ends in an answer of only thinking (no text, no calls), whose
	 * time the row reports shown, as the read mark counts it an answer. `state`: `settled` as `committedRows` builds it;
	 * the transcript sets the last one's while the agent works (`goingRow`).
	 */
	| {
			readonly kind: "activity";
			readonly key: string;
			readonly steps: readonly Step[];
			readonly open: boolean;
			readonly answeredAt: EpochMs | undefined;
			readonly state: RunState;
	  }
	/** A call's card: a step of an open run (`run`, the run's key), or a `standalone` tool's call (no run). */
	| { readonly kind: "call"; readonly key: string; readonly call: CallRef; readonly run: string | undefined }
	/** A settled script's call of a `standalone` tool (`toolCall`, its call id), right after the script's activity. */
	| { readonly kind: "nested"; readonly key: string; readonly call: CallRef; readonly toolCall: string }
	/** An answer's thinking, a step of the open run `run` (its key). */
	| { readonly kind: "thought"; readonly key: string; readonly entry: EntryRecord; readonly run: string }
	/** Another plugin's entry kind, drawn by its renderer (or its model message). */
	| { readonly kind: "entry"; readonly key: string; readonly entry: EntryRecord }
	| { readonly kind: "marker"; readonly key: string; readonly entry: EntryRecord; readonly marks: MarkerKind }
	/** An answer that failed: its error, as a notice. */
	| { readonly kind: "failed"; readonly key: string; readonly entry: EntryRecord };

/**
 * Where a run's line stands: `settled` (over, or not the run going on now); `going`: the run the agent works on, which
 * also shows the streaming answer's steps before its text; `answered`: the streaming answer has words, which end the
 * run (its line quiet, its summary), its steps before them shown until it is committed.
 */
export type RunState = "settled" | "going" | "answered";

/** One row of the live tail. */
export type TailRow =
	/**
	 * The run's line while no committed activity stands for it, keyed as its activity will be: before its first step
	 * ("Working…"), with the streaming answer's steps before its text; `after`: with the streaming answer's calls after
	 * its text (a note, then calls), keyed after the answer.
	 */
	| {
			readonly kind: "working";
			readonly key: string;
			readonly after: boolean;
			readonly state: Exclude<RunState, "settled">;
	  }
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
 * The key of a run's activity, or of a compaction's marker (`prefix`): the key of the row before it. So the line that
 * stands for a run before anything of it is committed ("Working…", a thought streaming), keyed by the last committed
 * row then, is the one element the run's committed steps and summary go on (Elanor's Ticker and Marker: one element per
 * run, or it neither rolls nor announces its end), as is "Compacting context…" with its "Context compacted". The cost:
 * a row right below the window's top edge or a gap changes its key once earlier entries load there (it mounts again;
 * an opened run stays open: it is kept by its first step, `stepId`).
 */
export function afterKey(prefix: "act" | "cmp", before: string): string {
	return `${prefix}:${before}`;
}

/**
 * The index of the last of `rows` that isn't an open run's step: what the next row is keyed after (whether a run before
 * it is open or not), and the run's line while the agent works. The edge row is first and never a step.
 */
export function lastIndex(rows: readonly Row[]): number {
	let index = rows.length - 1;
	while (index > 0 && stepOfRun(rows[index]!)) index--;
	return index;
}

/** Whether `row` is a step of an open run. */
function stepOfRun(row: Row): boolean {
	return (row.kind === "call" || row.kind === "thought") && row.run !== undefined;
}

/**
 * The committed rows of `items`, opened runs' steps in place (`open`: their first steps' ids, `stepId`), each row from
 * `cache` (see the file's head). One pass over the items for the results and the calls made, one for the rows. A result
 * whose call lies outside the loaded items (above the window) is a call of its own with what the result says (the
 * generic card's name and output), until a page brings the call: then the call has it. `standalone` names the tools
 * whose calls are rows of their own.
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
			case KNOWN.compaction: {
				activity.flush();
				const key = afterKey("cmp", rows[lastIndex(rows)]!.key);
				rows.push(cache.row(key, [entry], () => ({ kind: "marker", key, entry, marks: "compacted" })));
				break;
			}
			case KNOWN.reset: {
				activity.flush();
				const marks: MarkerKind = entry.model === undefined ? "reset" : "handoff";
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

/**
 * An answer's rows: its thinking into its run's activity, its text as an answer row (ending the run), its calls into
 * the run after it, a stop or failure.
 */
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
	if (thinking) activity.thought(entry);
	if (text) {
		activity.flush();
		const key = answerKey(message);
		const final = called.length === 0;
		rows.push(cache.row(key, [entry], () => ({ kind: "answer", key, entry, final })));
	} else if (thinking && called.length === 0) {
		activity.answered(epochOf(message.timestamp));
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

/** A run of steps (calls and thoughts) between two texts, being collected into one activity row. */
class Activity {
	readonly #rows: Row[];
	readonly #open: ReadonlySet<string>;
	readonly #cache: RowCache<Row>;
	readonly #standalone: ReadonlySet<string>;
	#steps: Step[] = [];
	/** What the row's cache compares: each step's call or entry. */
	#inputs: (CallRef | EntryRecord)[] = [];
	#answeredAt: EpochMs | undefined;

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
			this.#rows.push(this.#cache.row(key, [call], () => ({ kind: "call", key, call, run: undefined })));
			return;
		}
		this.#steps.push({ kind: "call", call });
		this.#inputs.push(call);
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

	/** Adds answer `entry`'s thinking to the run. */
	thought(entry: EntryRecord): void {
		this.#steps.push({ kind: "thought", entry });
		this.#inputs.push(entry);
	}

	/** The run ends in an answer of only thinking, written at `at`. */
	answered(at: EpochMs): void {
		this.#answeredAt = at;
	}

	/** Ends the run: its row, keyed after the row before it, and its steps' rows when it is open. */
	flush(): void {
		const steps = this.#steps;
		const inputs = this.#inputs;
		const answeredAt = this.#answeredAt;
		this.#steps = [];
		this.#inputs = [];
		this.#answeredAt = undefined;
		if (steps.length === 0) return;
		const key = afterKey("act", this.#rows[lastIndex(this.#rows)]!.key);
		const open = this.#open.has(stepId(steps[0]!));
		this.#rows.push(
			this.#cache.row(key, [open, answeredAt, ...inputs], () => ({
				kind: "activity",
				key,
				steps,
				open,
				answeredAt,
				state: "settled",
			})),
		);
		if (!open) return;
		for (const step of steps) {
			switch (step.kind) {
				case "call": {
					const { call } = step;
					const callKey = `c:${call.toolCall}`;
					this.#rows.push(
						this.#cache.row(callKey, [call, key], () => ({ kind: "call", key: callKey, call, run: key })),
					);
					break;
				}
				case "thought": {
					const { entry } = step;
					const thoughtKey = `t:${entry.id}`;
					this.#rows.push(
						this.#cache.row(thoughtKey, [entry, key], () => ({
							kind: "thought",
							key: thoughtKey,
							entry,
							run: key,
						})),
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

/** The streaming answer's shape: whether it has words, thinking, and how many calls. */
export type StreamingParts = { readonly text: boolean; readonly thinking: boolean; readonly calls: number };

/** What a streaming answer has so far (`LiveSlices.answer`), as far as rows place it. */
export function streamingParts(answer: NonNullable<LiveSlices["answer"]>): StreamingParts {
	let text = false;
	let thinking = false;
	let calls = 0;
	for (const part of answer.content) {
		if (part.type === "text") text ||= part.text.trim() !== "";
		else if (part.type === "thinking") thinking ||= part.thinking.trim() !== "";
		else if (part.type === "toolCall") calls++;
	}
	return { text, thinking, calls };
}

/**
 * `row`, the last committed row but an open run's steps (`lastIndex`), as the run's line while the agent works (`busy`;
 * `answering`: the streaming answer has words, see `RunState`), else as committed. A run that ended in an answer of
 * only thinking stays settled: its turn is over, also when the next run is busy before its input's entry arrives.
 */
export function goingRow(row: Row, busy: boolean, answering: boolean): Row {
	if (row.kind !== "activity" || !busy || row.answeredAt !== undefined) return row;
	return { ...row, state: answering ? "answered" : "going" };
}

/**
 * The live tail's rows: running scripts' calls of `standalone` tools (keyed as their settled rows will be), a
 * compaction running (the first keyed as its marker will be), the run's line while no committed activity stands for it
 * (`working`), the streaming answer from its first words that show (keyed as its committed answer will be, so the list
 * keeps its height; `showsWords`), the line of its calls after its text, queued inputs, a failed run. `last` is the
 * last committed row but an open run's steps (`lastIndex`); `previous` is kept when its rows draw the same.
 */
export function tailRows(
	slices: Pick<LiveSlices, "answer" | "busy" | "failure" | "compactions" | "queued" | "nested">,
	committed: ReadonlySet<string>,
	last: Row,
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
	for (const [index, compaction] of (slices.compactions ?? []).entries()) {
		// The live slices lag the entries by a frame: a compaction marker last is the running one's, committed already.
		if (index === 0 && last.kind === "marker" && last.marks === "compacted") continue;
		rows.push({
			kind: "compacting",
			key: index === 0 ? afterKey("cmp", last.key) : `cmp:task:${compaction.taskId}`,
		});
	}
	const answer = slices.answer;
	// Committed already when the last row is its own (the slices lag the entries by a frame).
	const fresh = answer !== undefined && responseOf(last) !== answer.timestamp;
	const parts = answer === undefined || !fresh ? undefined : streamingParts(answer);
	const words = answer !== undefined && showsWords(answer, previous);
	// An answer that begins with its words stands where the run's line waited (p3's), with no line before it.
	if (slices.busy && goesOn(last, fresh) && (parts === undefined || !words || parts.thinking))
		rows.push({
			kind: "working",
			key: afterKey("act", last.key),
			after: false,
			state: parts !== undefined && words ? "answered" : "going",
		});
	// The answer's row comes with its first words: its thinking is the run's line's.
	if (answer !== undefined && !committed.has(answerKey(answer)) && words)
		rows.push({ kind: "streaming", key: answerKey(answer) });
	const after = answer === undefined ? undefined : afterKey("act", answerKey(answer));
	if (slices.busy && parts !== undefined && words && parts.calls > 0 && after !== undefined && !committed.has(after))
		rows.push({ kind: "working", key: after, after: true, state: "going" });
	// Queued inputs show; a queued write is an entry waiting for a boundary, drawn once it is committed.
	for (const input of slices.queued) {
		if (input.mode !== "write") rows.push({ kind: "queued", key: `q:${input.id}`, item: input.id });
	}
	// A stopped run shows as the "Stopped" marker of its committed answer; any other failure as a notice here.
	if (slices.failure !== undefined && slices.failure.reason !== "aborted" && !slices.busy)
		rows.push({ kind: "run-failed", key: `rf:${slices.failure.taskId}` });
	return rows.length === previous.length && rows.every((row, i) => sameTail(row, previous[i]!)) ? previous : rows;
}

/**
 * Whether streaming `answer` shows words: drawn already (in `previous`), or text its Markdown does not hold back while
 * it is written (all of it held: a code fence's opening line, a table's header row). An empty row would still take its
 * padding, and the list, following the end, would move up for it before the first block came. Once drawn it stays, so
 * the text is read only until then.
 */
function showsWords(answer: NonNullable<LiveSlices["answer"]>, previous: readonly TailRow[]): boolean {
	if (!streamingParts(answer).text) return false;
	const key = answerKey(answer);
	if (previous.some((row) => row.key === key)) return true;
	// SAFETY: the live answer is the JSON form of an assistant message; its text parts are the same strings.
	return repairOpenEnd(answerOf(answer as unknown as AssistantMessage).text).text.trim() !== "";
}

/** Whether two tail rows draw the same: the same key, and a run's line in the same state. */
function sameTail(row: TailRow, other: TailRow): boolean {
	return row.key === other.key && (row.kind !== "working" || (other.kind === "working" && row.state === other.state));
}

/**
 * Whether the run goes on after committed row `last` with a line of its own: not after an activity (the run's line
 * already), a final answer or a stop (the run is over: the busy slice lags them by a frame); after a failure only while
 * a fresh answer streams (a retry).
 */
function goesOn(last: Row, fresh: boolean): boolean {
	switch (last.kind) {
		case "activity":
			return false;
		case "answer":
			return !last.final;
		case "marker":
			return last.marks !== "stopped";
		case "failed":
			return fresh;
		default:
			return true;
	}
}

/** The start time of the response `row` shows, for a row of one (an answer, a stop, a failure). */
function responseOf(row: Row): number | undefined {
	if (row.kind !== "answer" && row.kind !== "failed" && !(row.kind === "marker" && row.marks === "stopped"))
		return undefined;
	return entryTime(row.entry);
}
