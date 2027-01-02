// The transcript's rows (pure), from the entries the page holds and the live slices.
// The committed part is recomputed only when the entries change (a commit, a page), never per token; the live tail per
// frame, but a new array only when its rows come or go. A script's nested calls are keyed alike settled and live, so
// the list keeps their place. Every row comes from the row cache: an unchanged row is the same object.

import { githubTags, repairOpenEnd } from "@earendil-works/elanor-markdown/core";
import type { EntryId } from "@earendil-works/pi-durable";
import { type EpochMs, epochOf, type JsonObject } from "@earendil-works/pi-roam/v1";
import { drawnInput, INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import type { AssistantMessage, EntryRecord, TranscriptItem } from "@earendil-works/pi-roam/v1/web";
import type { CutAnswer } from "./answer-blocks.ts";
import { isStandalone, listedArgs, listedCalls, type Standalone } from "./cards.ts";
import { answerOf, contextText, entryTime } from "./content.ts";
import type { NestedCall } from "./contract.web.ts";
import { type Detail, groupsNotes } from "./detail.ts";
import { type LiveSlices, showsQueuedInput } from "./live-store.ts";
import type { RowCache } from "./row-cache.ts";
import { entryOf } from "./run-times.ts";

/**
 * A tool call as rows carry it: its tool call id (pi-ai's), name and arguments, the answer that made it, and its result
 * once there. `kind` says where it came from: the answer that made it (`call`), or only its result, the call lying
 * outside the loaded entries (`result`: no arguments known, so it gets the generic card, never its tool's card).
 */
export type CallRef = {
	readonly kind: "call" | "result";
	readonly toolCall: string;
	readonly name: string;
	readonly args: JsonObject;
	readonly entry: EntryRecord;
	readonly result: EntryRecord | undefined;
};

/** One step of a run: a tool call, an answer's thinking, or (at detail 1) an answer's text that calls follow. */
export type Step =
	| { readonly kind: "call"; readonly call: CallRef }
	| { readonly kind: "thought"; readonly entry: EntryRecord }
	| { readonly kind: "note"; readonly entry: EntryRecord };

/**
 * A step's id in its run: a call's tool call id, a thought's answer's time (`t:<time>`, which the streaming answer has
 * before its entry does), a note's (`w:<time>`). Its run's line names its items by it, and the steps view names a run
 * by its first step's: a row's key follows the row before it, so a page loaded above could give another run the key a
 * run had.
 */
export function stepId(step: Step): string {
	switch (step.kind) {
		case "call":
			return step.call.toolCall;
		case "thought":
			return thoughtId(entryTime(step.entry));
		case "note":
			return `w:${entryTime(step.entry)}`;
	}
}

/** The id of the thought of the answer written at `at`. */
export function thoughtId(at: number): string {
	return `t:${at}`;
}

/** Where calls' results for the reader show, by their cards (`resultPlacement`, `cards.ts`). */
export type ResultPlacement = {
	/** Whether `call`'s result shows, in place (its card's `hasResult`). */
	readonly of: (call: CallRef) => boolean;
	/** Settled script `call`'s calls whose results show at its place, in order, as their cards get them. */
	readonly nested: (call: CallRef) => readonly NestedCall[];
};

/** A result for the reader: a call's own, or settled script `call`'s call `nested`, built once with the rows. */
export type ResultRef =
	| { readonly kind: "call"; readonly call: CallRef }
	| { readonly kind: "nested"; readonly call: CallRef; readonly nested: NestedCall };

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
	/**
	 * An answer's text (its thinking is its run's); `final` when its turn is over (no calls follow), with its foot.
	 * `alone`: it stands where its run's line waited (`inPlaceOf`), that line's key.
	 */
	| {
			readonly kind: "answer";
			readonly key: string;
			/** The row's key while its text was streaming. */
			readonly streamingKey: string;
			readonly entry: EntryRecord;
			readonly final: boolean;
			readonly alone: string | undefined;
			/** The block of it the row draws, once the list's rows are made (`answer-blocks.ts`). */
			readonly part?: AnswerPart;
	  }
	/**
	 * A run's steps. `answeredAt`: the run ends in an answer of only thinking (no text, no calls), whose time the row
	 * reports shown, as the read mark counts it an answer. `state`: `settled` as `committedRows` builds it; the
	 * transcript sets its run's line's while the agent works (`goingIndex`, `goingRow`).
	 */
	| {
			readonly kind: "activity";
			readonly key: string;
			readonly steps: readonly Step[];
			readonly answeredAt: EpochMs | undefined;
			readonly state: RunState;
	  }
	/** A `standalone` tool's call, a row of its own outside its run. */
	| { readonly kind: "call"; readonly key: string; readonly call: CallRef }
	/** At detail 4, a call as a row of its own: its words and status, as its step in the steps view. */
	| { readonly kind: "step"; readonly key: string; readonly call: CallRef }
	/**
	 * At detail 3 and 4, an answer's thinking as a row of its own: closed at 3, open at 4. `answeredAt` as an activity's:
	 * its answer was only thinking.
	 */
	| {
			readonly kind: "thought";
			readonly key: string;
			readonly entry: EntryRecord;
			readonly open: boolean;
			readonly answeredAt: EpochMs | undefined;
	  }
	/** What calls made for the reader, in place: one call's result, or a settled script's calls', one below the other. */
	| { readonly kind: "results"; readonly key: string; readonly results: readonly ResultRef[] }
	/** A settled script's call of a `standalone` tool (`toolCall`, its call id), right after the script's activity. */
	| { readonly kind: "nested"; readonly key: string; readonly call: CallRef; readonly toolCall: string }
	/** Another plugin's entry kind, drawn by its renderer (or its model message). */
	| { readonly kind: "entry"; readonly key: string; readonly entry: EntryRecord }
	| {
			readonly kind: "marker";
			readonly key: string;
			readonly entry: EntryRecord;
			readonly marks: MarkerKind;
			/** The committed text this marker can open. Checked once, not every time the row scrolls into view. */
			readonly view?: "summary" | "note" | undefined;
	  }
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
	/** The answer being written; `alone`: it stands where the run's line waited, that line's key. */
	| {
			readonly kind: "streaming";
			readonly key: string;
			readonly alone: string | undefined;
			readonly part?: AnswerPart;
	  }
	| { readonly kind: "queued"; readonly key: string; readonly item: number }
	/** The reader's message handed into the conversation, on its way (`handed-sends.tsx`): its send's id. */
	| { readonly kind: "handed"; readonly key: string; readonly id: string }
	/** A compaction running: its Durable task, which its Cancel names. */
	| { readonly kind: "compacting"; readonly key: string; readonly task: number }
	| { readonly kind: "run-failed"; readonly key: string }
	/** A running script's call of a `standalone` tool (`toolCall`), its script's call `parent`. */
	| { readonly kind: "live-nested"; readonly key: string; readonly parent: string; readonly toolCall: string };

/** The place above a run of the agent (the `RunHead` token); `after`: the entry the run follows. */
export type RunHeadRow = { readonly kind: "run-head"; readonly key: string; readonly after: EntryId | undefined };

/** Which block of an answer a row draws: the one at `start` of its text, cut in `cut`. */
export type AnswerPart = {
	readonly cut: CutAnswer;
	readonly start: number;
	readonly first: boolean;
	/** The last there is now: the answer's foot comes below it. */
	readonly last: boolean;
	/** No further text changes it. */
	readonly settled: boolean;
	/** The page's address names the answer, which is in several rows: each draws its part of the ring around it. */
	readonly ringed: boolean;
};

/** A block of answer `answer` after its first, which its own row draws. */
export type BlockRow = {
	readonly kind: "block";
	readonly key: string;
	readonly answer: AnswerRowOf;
	readonly part: AnswerPart;
};

/** Any row the list draws. */
export type AnyRow = Row | TailRow | RunHeadRow | BlockRow;

/** The raw HTML an answer's Markdown draws, GitHub's (`answer-markdown.tsx`); the streaming row repairs with it too. */
export const ANSWER_TAGS = githubTags;

/** An answer's row: committed (`answer`) or being written (`streaming`); one component draws both. */
export type AnswerRowOf = Extract<Row | TailRow, { readonly kind: "answer" | "streaming" }>;

/** The committed entry of a message row, including a drawn plugin input. */
export function messageEntry(row: AnyRow): EntryId | undefined {
	return row.kind === "answer" || row.kind === "user" || row.kind === "entry" ? row.entry.id : undefined;
}

/**
 * A row's scroll anchor: committed messages and compactions by their entry, a run's row by its last step and the
 * entry it came from. Two answers can use the same tool call id; one answer can have steps in two rows.
 * A run or compaction right below the edge takes another render key once an earlier page arrives, and the one
 * before it can take its key (`afterKey`): the cut of the list must stay at the same row.
 */
export function scrollAnchor(row: AnyRow): string {
	if (row.kind === "activity") {
		const last = row.steps.at(-1)!;
		// With only the result loaded, use the name the call will still answer to once its page arrives.
		if (last.kind === "call" && last.call.kind === "result") return `run:${last.call.toolCall}`;
		return `activity:${entryOf(last).id}:${last.kind}:${stepId(last)}`;
	}
	if (row.kind === "marker" && row.marks === "compacted") return `entry:${row.entry.id}`;
	if (row.kind === "block") return `${scrollAnchor(row.answer)}#${row.part.start}`;
	const entry = messageEntry(row);
	return entry === undefined ? row.key : `entry:${entry}`;
}

/** The old name of a run saved on Back (only where unambiguous), or a live answer's or compaction's once committed. */
export function scrollAnchorAlias(row: AnyRow): string | undefined {
	if (row.kind === "activity") return `run:${stepId(row.steps.at(-1)!)}`;
	if (row.kind === "marker" && row.marks === "compacted") return row.key;
	if (row.kind === "block") {
		const alias = scrollAnchorAlias(row.answer);
		return alias === undefined ? undefined : `${alias}#${row.part.start}`;
	}
	return row.kind === "answer" && row.key === row.streamingKey ? row.streamingKey : undefined;
}

/**
 * The committed entry of a scroll anchor (a message's own, the one a run follows), checked because Chrome restores it
 * from tab storage.
 */
export function anchoredEntry(anchor: string): EntryId | undefined {
	const prefix = ["entry:", "head:"].find((each) => anchor.startsWith(each));
	if (prefix === undefined) return undefined;
	// A block of an answer further down: its answer's entry brings it.
	const id = anchor.slice(prefix.length).replace(/#\d+$/, "");
	const entry = Number(id);
	return Number.isSafeInteger(entry) && entry > 0 && String(entry) === id ? (entry as EntryId) : undefined;
}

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
	// A person's message to the people here (chat mode): a message row as an input's.
	chat: ChatEntry.kind,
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
 * the steps view keeps its run: it names it by its first step, `stepId`).
 */
export function afterKey(prefix: "act" | "cmp", before: string): string {
	return `${prefix}:${before}`;
}

/**
 * The committed rows of `items`, each row from `cache` (see the file's head). One pass over the items for the results
 * and the calls made, one for the rows. A result whose call lies outside the loaded items (above the window) is a call
 * of its own with what the result says (the generic card's name and output), until a page brings the call: then the
 * call has it. `standalone` names the tools whose calls are rows of their own; `placement` where each call's result for
 * the reader shows; `detail` how much of a turn shows.
 */
export function committedRows(
	items: readonly TranscriptItem[],
	cache: RowCache<Row>,
	calls: CallCache,
	standalone: Standalone,
	placement: ResultPlacement,
	detail: Detail,
	revealEntry?: EntryId,
): readonly Row[] {
	const results = new Map<string, EntryRecord>();
	const called = new Set<string>();
	const answerTimes = new Set<number>();
	const duplicateAnswerTimes = new Set<number>();
	for (const item of items) {
		if (item.kind !== "entry") continue;
		if (item.entry.kind === KNOWN.assistant) {
			const message = item.entry.model?.[0] as AssistantMessage | undefined;
			if (message === undefined) continue;
			if (answerTimes.has(message.timestamp)) duplicateAnswerTimes.add(message.timestamp);
			else answerTimes.add(message.timestamp);
			for (const part of message.content) {
				if (part.type === "toolCall") called.add(part.id);
			}
		} else if (item.entry.kind === KNOWN.toolResult) {
			const id = (item.entry.model?.[0] as { toolCallId?: string } | undefined)?.toolCallId;
			if (id !== undefined) results.set(id, item.entry);
		}
	}
	const rows: Row[] = [];
	let hasRequests = false;
	const activity = new Activity(rows, cache, standalone, placement, detail);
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
				assistantRows(entry, results, activity, rows, cache, calls, duplicateAnswerTimes, revealEntry);
				break;
			case KNOWN.input:
			case KNOWN.user:
			case KNOWN.chat: {
				activity.flush();
				const key = `e:${entry.id}`;
				rows.push(cache.row(key, [entry], () => ({ kind: "user", key, entry })));
				break;
			}
			case KNOWN.compaction: {
				activity.flush();
				const key = afterKey("cmp", rows.at(-1)!.key);
				rows.push(
					cache.row(key, [entry], () => ({
						kind: "marker",
						key,
						entry,
						marks: "compacted",
						view: contextText(entry) === undefined ? undefined : "summary",
					})),
				);
				break;
			}
			case KNOWN.reset: {
				activity.flush();
				const key = `m:${entry.id}`;
				rows.push(
					cache.row(key, [entry], () =>
						contextText(entry) === undefined
							? { kind: "marker", key, entry, marks: "reset" }
							: { kind: "marker", key, entry, marks: "handoff", view: "note" },
					),
				);
				break;
			}
			default: {
				activity.flush();
				if (entry.kind === "pi.things.request") hasRequests = true;
				const key = `e:${entry.id}`;
				rows.push(cache.row(key, [entry], () => ({ kind: "entry", key, entry })));
			}
		}
	}
	activity.flush();
	cache.sweep();
	return hasRequests ? placeRequestRows(rows) : rows;
}

/** Place a request next to its loaded call, keeping the committed row as its anchor. */
function placeRequestRows(rows: readonly Row[]): readonly Row[] {
	const byCall = new Map<string, Row>();
	const after = new Map<Row, Row[]>();
	const moved = new Set<Row>();
	const remember = (call: CallRef, row: Row) => {
		if (call.kind !== "call") return;
		byCall.set(call.toolCall, row);
		for (const nested of listedCalls(call) ?? []) byCall.set(`${call.toolCall}/c${nested.id}`, row);
	};
	for (const row of rows) {
		if (row.kind === "activity") {
			for (const step of row.steps) if (step.kind === "call") remember(step.call, row);
		} else if (row.kind === "step" || row.kind === "call") remember(row.call, row);
		else if (row.kind === "nested") byCall.set(row.toolCall, row);
		else if (
			row.kind === "gap" ||
			row.kind === "user" ||
			row.kind === "marker" ||
			(row.kind === "answer" && row.final)
		)
			// A gap or a later turn is a boundary. A delayed placement keeps its chronological position there.
			byCall.clear();
		else if (row.kind === "entry" && row.entry.kind === "pi.things.request") {
			// Stored JSON: only the issuing id is read here. The renderer checks the rest of the payload.
			const data = row.entry.data;
			const toolCall = typeof data === "object" && data !== null && "toolCall" in data ? data.toolCall : undefined;
			const source = typeof toolCall === "string" ? byCall.get(toolCall) : undefined;
			if (source === undefined) continue;
			const following = after.get(source);
			if (following === undefined) after.set(source, [row]);
			else following.push(row);
			moved.add(row);
		}
	}
	return moved.size === 0 ? rows : rows.flatMap((row) => (moved.has(row) ? [] : [row, ...(after.get(row) ?? [])]));
}

/**
 * An answer's rows: its thinking into its run's activity, its text as an answer row (ending the run; at detail 1 a note
 * of the run when calls follow), its calls into the run after it, a stop or failure.
 */
function assistantRows(
	entry: EntryRecord,
	results: ReadonlyMap<string, EntryRecord>,
	activity: Activity,
	rows: Row[],
	cache: RowCache<Row>,
	calls: CallCache,
	duplicateAnswerTimes: ReadonlySet<number>,
	revealEntry: EntryId | undefined,
): void {
	const message = entry.model?.[0] as AssistantMessage | undefined;
	if (message === undefined) return;
	const parts = message.content;
	const text = parts.some((part) => part.type === "text" && part.text.trim() !== "");
	const thinking = parts.some((part) => part.type === "thinking" && part.thinking.trim() !== "");
	const called = parts.filter((part) => part.type === "toolCall");
	const onlyThinking = thinking && !text && called.length === 0;
	if (thinking) activity.thought(entry, onlyThinking ? epochOf(message.timestamp) : undefined);
	// A referenced answer must be readable even at the detail level that groups it under Steps.
	if (text && activity.notes && called.length > 0 && entry.id !== revealEntry) activity.note(entry);
	else if (text) {
		activity.flush();
		const stream = answerKey(message);
		// Usually the committed row takes over the live row. When timestamps collide, each committed answer keeps
		// an independent row, height and scroll anchor.
		const key = duplicateAnswerTimes.has(message.timestamp) ? `${stream}:${entry.id}` : stream;
		const final = called.length === 0;
		const alone = inPlaceOf(rows.at(-1)!);
		rows.push(
			cache.row(key, [entry, alone], () => ({ kind: "answer", key, streamingKey: stream, entry, final, alone })),
		);
	}
	for (const part of called) activity.call(calls.of(part, entry, results.get(part.id)));
	// A turn ends with its answer (no calls), a stop or a failure.
	const ended = called.length === 0 || message.stopReason === "aborted" || message.stopReason === "error";
	if (message.stopReason === "aborted") {
		activity.flush();
		const key = `stop:${entry.id}`;
		rows.push(cache.row(key, [entry], () => ({ kind: "marker", key, entry, marks: "stopped" })));
	} else if (message.stopReason === "error") {
		activity.flush();
		const key = `fail:${entry.id}`;
		rows.push(cache.row(key, [entry], () => ({ kind: "failed", key, entry })));
	}
	if (ended) activity.endTurn();
}

/**
 * A run of steps (calls and thoughts; at detail 1 notes too) between two texts, being collected into one activity row;
 * at detail 3 and 4 a thought, at 4 a call, is a row of its own instead.
 */
class Activity {
	readonly #rows: Row[];
	readonly #cache: RowCache<Row>;
	readonly #standalone: Standalone;
	readonly #placement: ResultPlacement;
	readonly #detail: Detail;
	#steps: Step[] = [];
	/** What the row's cache compares: each step's call or entry. */
	#inputs: (CallRef | EntryRecord)[] = [];
	#answeredAt: EpochMs | undefined;

	constructor(rows: Row[], cache: RowCache<Row>, standalone: Standalone, placement: ResultPlacement, detail: Detail) {
		this.#rows = rows;
		this.#cache = cache;
		this.#standalone = standalone;
		this.#placement = placement;
		this.#detail = detail;
	}

	/** Whether texts that calls follow are the run's notes (detail 1), not answers of their own. */
	get notes(): boolean {
		return groupsNotes(this.#detail);
	}

	/**
	 * Adds `call` to the run; a `standalone` tool's call (known by its call, not only its result) ends the run and is a
	 * row of its own, and a settled script with calls of one ends the run with them after it; at detail 4 every call is a
	 * `step` row. A call whose result shows in place ends the run with its result after it (live while it runs: the line
	 * before it goes on until then, `goingIndex`); one whose result shows after the answer, and at detail 1 every one,
	 * waits for the turn's end.
	 */
	call(call: CallRef): void {
		if (
			call.kind === "call" &&
			isStandalone(this.#standalone, call.name, () => ({ kind: "object", value: call.args }))
		) {
			this.flush();
			const key = `c:${call.toolCall}`;
			this.#rows.push(this.#cache.row(key, [call], () => ({ kind: "call", key, call })));
			return;
		}
		if (this.#detail === 4) {
			const key = `s:${call.toolCall}`;
			this.#rows.push(this.#cache.row(key, [call], () => ({ kind: "step", key, call })));
		} else {
			this.#steps.push({ kind: "call", call });
			this.#inputs.push(call);
		}
		if (call.kind === "call" && this.#placement.of(call)) {
			this.flush();
			this.#results(`r:${call.toolCall}`, [{ kind: "call", call }]);
		}
		const nested = call.kind === "call" ? this.#placement.nested(call) : [];
		if (nested.length > 0) {
			this.flush();
			this.#results(
				`rn:${call.toolCall}`,
				nested.map((each) => ({ kind: "nested", call, nested: each })),
			);
		}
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
		if (this.#standalone.size === 0) return [];
		return (listedCalls(call) ?? [])
			.filter((listed) => isStandalone(this.#standalone, listed.name, () => listedArgs(listed.args)))
			.map((listed) => `${call.toolCall}/c${listed.id}`);
	}

	/**
	 * Adds answer `entry`'s thinking to the run, at detail 3 and 4 as a row of its own; `answeredAt`: the answer was only
	 * thinking, written then.
	 */
	thought(entry: EntryRecord, answeredAt: EpochMs | undefined): void {
		if (this.#detail <= 2) {
			this.#steps.push({ kind: "thought", entry });
			this.#inputs.push(entry);
			this.#answeredAt = answeredAt;
			return;
		}
		this.flush();
		const key = `th:${entry.id}`;
		const open = this.#detail === 4;
		this.#rows.push(
			this.#cache.row(key, [entry, open, answeredAt], () => ({ kind: "thought", key, entry, open, answeredAt })),
		);
	}

	/** Adds answer `entry`'s text to the run as a note (detail 1: calls follow it). */
	note(entry: EntryRecord): void {
		this.#steps.push({ kind: "note", entry });
		this.#inputs.push(entry);
	}

	/** Ends the turn: its run. */
	endTurn(): void {
		this.flush();
	}

	/**
	 * A results row of `results` keyed `key`, in place; the same row while each result's call (and a script's call's id)
	 * is.
	 */
	#results(key: string, results: readonly ResultRef[]): void {
		const inputs = results.flatMap((result) =>
			result.kind === "call" ? [result.call] : [result.call, result.nested.toolCall],
		);
		this.#rows.push(this.#cache.row(key, inputs, () => ({ kind: "results", key, results })));
	}

	/** Ends the run: its row, keyed after the row before it. */
	flush(): void {
		const steps = this.#steps;
		const inputs = this.#inputs;
		const answeredAt = this.#answeredAt;
		this.#steps = [];
		this.#inputs = [];
		this.#answeredAt = undefined;
		if (steps.length === 0) return;
		const key = afterKey("act", this.#rows.at(-1)!.key);
		this.#rows.push(
			this.#cache.row(key, [answeredAt, ...inputs], () => ({
				kind: "activity",
				key,
				steps,
				answeredAt,
				state: "settled",
			})),
		);
	}
}

/**
 * Each call's `CallRef`, kept per tool-call part while its result stays the same (weak: parts leave with entries).
 */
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
 * The index of the committed row that is the run's line while the agent works: the last row, or the line right before
 * the last row when that is a call's result shown in place while the call runs (the run goes on past it once the call
 * is over: then the line after it waits).
 */
export function goingIndex(rows: readonly Row[]): number {
	const last = rows.length - 1;
	return runningInPlace(rows[last]!) && rows[last - 1]?.kind === "activity" ? last - 1 : last;
}

/** Whether `row` is a call's result shown in place while the call runs (no result committed yet). */
function runningInPlace(row: Row): boolean {
	// A results row holds one call's own result, or a settled script's calls'.
	return row.kind === "results" && row.results[0]?.call.result === undefined;
}

/**
 * `row`, the committed row at `goingIndex`, as the run's line while the agent works (`busy`;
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
 * keeps its height; `showsWords`), the line of its calls after its text, queued inputs, a failed run. At detail 1 the
 * answer being written has no row (its text may still turn out a note of the run: it shows once committed as the
 * answer) and the run's line goes on through it. `last` is the last committed row; a row of `previous` drawing the same
 * is kept, and `previous` itself when all of them are.
 */
export function tailRows(
	slices: Pick<LiveSlices, "answer" | "busy" | "failure" | "compactions" | "queued" | "nested">,
	committed: ReadonlySet<string>,
	last: Row,
	standalone: Standalone,
	detail: Detail,
	previous: readonly TailRow[],
): readonly TailRow[] {
	const rows: TailRow[] = [];
	if (standalone.size > 0) {
		for (const [parent, group] of slices.nested) {
			for (const slot of group) {
				const key = nestedKey(slot.callId);
				const args = () => ({ kind: "object", value: slot.arguments as JsonObject }) as const;
				if (isStandalone(standalone, slot.name, args) && !committed.has(key))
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
			task: compaction.taskId,
		});
	}
	const answer = slices.answer;
	// Committed already when the last row is its own (the slices lag the entries by a frame).
	const fresh = answer !== undefined && responseOf(last) !== answer.timestamp;
	const parts = answer === undefined || !fresh ? undefined : streamingParts(answer);
	const shown = answer !== undefined && showsWords(answer, previous);
	// An answer that begins with its words stands where the run's line waited, with no line before it.
	const line = afterKey("act", last.key);
	const waited = slices.busy && goesOn(last, fresh);
	const words = detail !== 1 && parts !== undefined && shown;
	const alone = waited && words && parts?.thinking === false;
	if (waited && !alone) rows.push({ kind: "working", key: line, after: false, state: words ? "answered" : "going" });
	// The answer's row comes with its first words: its thinking is the run's line's.
	if (detail !== 1 && answer !== undefined && !committed.has(answerKey(answer)) && shown)
		rows.push({ kind: "streaming", key: answerKey(answer), alone: alone ? line : undefined });
	const after = answer === undefined ? undefined : afterKey("act", answerKey(answer));
	if (slices.busy && words && (parts?.calls ?? 0) > 0 && after !== undefined && !committed.has(after))
		rows.push({ kind: "working", key: after, after: true, state: "going" });
	for (const input of slices.queued) {
		if (showsQueuedInput(input)) rows.push({ kind: "queued", key: `q:${input.id}`, item: input.id });
	}
	// A stopped run shows as the "Stopped" marker of its committed answer; any other failure as a notice here.
	if (slices.failure !== undefined && slices.failure.reason !== "aborted" && !slices.busy)
		rows.push({ kind: "run-failed", key: `rf:${slices.failure.taskId}` });
	// Each row drawing the same as one before keeps that one's object (a queued input's row as another one leaves), so
	// its memo row renders not; the array is the one before when every row is.
	const before = new Map(previous.map((row) => [row.key, row]));
	const kept = rows.map((row) => {
		const old = before.get(row.key);
		return old !== undefined && sameTail(row, old) ? old : row;
	});
	return kept.length === previous.length && kept.every((row, i) => row === previous[i]) ? previous : kept;
}

// An opening fence or table header can have text but nothing to display. Even an empty row's padding would
// move the list. Once the row exists, still check its text parts, but skip Markdown end repair.
function showsWords(answer: NonNullable<LiveSlices["answer"]>, previous: readonly TailRow[]): boolean {
	if (!streamingParts(answer).text) return false;
	const key = answerKey(answer);
	if (previous.some((row) => row.key === key)) return true;
	// SAFETY: the live answer is the JSON form of an assistant message; its text parts are the same strings.
	return repairOpenEnd(answerOf(answer as unknown as AssistantMessage).text, ANSWER_TAGS).text.trim() !== "";
}

/**
 * `rows` with a head above each run of the agent, all it does from a message to its answer: before its first row after a
 * message to it (also one it takes while it works, which no new run begins with), a reset or the answer that ended the
 * run before. Keyed by the entry it follows, so it stays as the run's first row goes from the live tail to its committed
 * one. A run whose start isn't loaded (below the edge with more above, or a gap) has none.
 */
export function withRunHeads(rows: readonly AnyRow[], cache: RowCache<RunHeadRow>): readonly AnyRow[] {
	const all: AnyRow[] = [];
	let start: { readonly after: EntryId | undefined } | undefined;
	for (const row of rows) {
		// A stop's or failure's row is of the answer it cut off, whose words are the row before it.
		const isCutOff = (row.kind === "marker" && row.marks === "stopped") || row.kind === "failed";
		if (start !== undefined && isAgents(row) && !(isCutOff && row.entry.id === start.after)) {
			const { after } = start;
			const key = `head:${after ?? "start"}`;
			all.push(cache.row(key, [after], () => ({ kind: "run-head", key, after })));
			start = undefined;
		}
		all.push(row);
		if (row.kind === "edge") start = row.more ? undefined : { after: undefined };
		// What follows a cut-off answer without a message is the same run going on.
		else if (row.kind === "gap" || isCutOff) start = undefined;
		else {
			const after = runBoundary(row);
			if (after !== undefined) start = { after };
		}
	}
	cache.sweep();
	return all;
}

/** Whether `row` is the agent's own: its steps, its words, or how its run ended. */
function isAgents(row: AnyRow): boolean {
	switch (row.kind) {
		case "edge":
		case "gap":
		case "user":
		case "entry":
		case "queued":
		case "handed":
		case "compacting":
		case "run-head":
		// Blocks are cut after the heads are set.
		case "block":
			return false;
		case "marker":
			return row.marks === "stopped";
		default:
			return true;
	}
}

/** The entry of `row` where a head may stand right after it; none for a row inside a run. */
function runBoundary(row: AnyRow): EntryId | undefined {
	switch (row.kind) {
		case "user":
			// Said to the people here (chat mode), not to the agent: its run goes on.
			return row.entry.kind === KNOWN.chat ? undefined : row.entry.id;
		case "entry":
			return drawnInput(row.entry) === undefined ? undefined : row.entry.id;
		case "marker":
			return row.marks === "reset" || row.marks === "handoff" ? row.entry.id : undefined;
		case "answer":
			return row.final ? row.entry.id : undefined;
		case "activity":
		case "thought":
			// An answer of only thinking ended its run.
			if (row.answeredAt === undefined) return undefined;
			return row.kind === "thought" ? row.entry.id : entryOf(row.steps.at(-1)!).id;
		default:
			return undefined;
	}
}

/**
 * Whether two tail rows draw the same: the same key, a run's line in the same state, an answer in the same place, a
 * compaction's marker for the same task (the first one's key follows the row before it, not its task).
 */
function sameTail(row: TailRow, other: TailRow): boolean {
	if (row.key !== other.key) return false;
	if (row.kind === "compacting") return other.kind === "compacting" && row.task === other.task;
	if (row.kind === "working") return other.kind === "working" && row.state === other.state;
	if (row.kind === "streaming") return other.kind === "streaming" && row.alone === other.alone;
	return true;
}

/**
 * The key of the run's line an answer right after committed row `previous` takes the place of, as the live tail placed
 * it (`tailRows`: a run's line waited there, and the answer came with no thinking before its words); none after a run
 * (its line), or where the rows before it are not loaded (the edge, a gap).
 */
function inPlaceOf(previous: Row): string | undefined {
	if (previous.kind === "edge" || previous.kind === "gap" || !goesOn(previous, true)) return undefined;
	return afterKey("act", previous.key);
}

/**
 * Whether the run goes on after committed row `last` with a line of its own: not after an activity (the run's line
 * already), a final answer (one of only thinking too) or a stop (the run is over: the busy slice lags them by a
 * frame); after a failure only while a fresh answer streams (a retry).
 */
function goesOn(last: Row, fresh: boolean): boolean {
	switch (last.kind) {
		case "activity":
			return false;
		case "thought":
			return last.answeredAt === undefined;
		case "answer":
			return !last.final;
		case "marker":
			return last.marks !== "stopped";
		case "failed":
			return fresh;
		case "results":
			return !runningInPlace(last);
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
