// A conversation's steps as a trace: runs (an input and the work it started), each a list of spans placed in time
// (model calls from their request's start for their duration, tool calls ending at their result, the calls a script
// made inside its tool call) and markers (the prompt changing, a compaction, a reset). Built on the page from the
// steps the worker sends, so the trace grows with each page of earlier entries loaded.

import type { NestedCall, Step, StepMessage, Usage } from "./own.ts";

/** A model response's step message. */
export type ModelMessage = Extract<StepMessage, { role: "assistant" }>;

/** A tool result's step message. */
export type ResultMessage = Extract<StepMessage, { role: "toolResult" }>;

/** A system message's step message. */
export type SystemMessage = Extract<StepMessage, { role: "system" }>;

/** One row of a run's waterfall. */
export type Span =
	| {
			readonly kind: "model";
			readonly key: string;
			readonly entry: number;
			readonly start: number;
			readonly end: number;
			readonly message: ModelMessage;
			readonly error: boolean;
	  }
	| {
			readonly kind: "tool";
			readonly key: string;
			readonly entry: number;
			readonly start: number;
			readonly end: number;
			readonly message: ResultMessage;
			/** The arguments' size, from the call the model made. */
			readonly argumentBytes: number | null;
			readonly error: boolean;
	  }
	| {
			readonly kind: "nested";
			readonly key: string;
			readonly entry: number;
			/** Laid out one after another from the tool call's start: a nested call records its duration only. */
			readonly start: number;
			readonly end: number;
			readonly call: NestedCall;
			readonly error: boolean;
	  }
	| {
			/** A call the model made that has no result yet: still running, or never answered (the run was stopped). */
			readonly kind: "waiting";
			readonly key: string;
			/** The model response that made the call. */
			readonly entry: number;
			/** When the model response ended; it has no end of its own. */
			readonly start: number;
			readonly end: number;
			readonly call: ModelMessage["calls"][number];
			readonly error: false;
	  }
	| {
			readonly kind: "marker";
			readonly key: string;
			readonly entry: number;
			readonly at: number | null;
			readonly marker: Marker;
	  };

/** What a marker row says happened. */
export type Marker =
	| { readonly kind: "prompt"; readonly message: SystemMessage }
	| { readonly kind: "compaction" }
	| { readonly kind: "reset" }
	| { readonly kind: "other"; readonly entryKind: string };

/** An input and the work it started, up to the next input. */
export type Run = {
	/** The entry that started it (`null`: it started before the loaded entries). */
	readonly entry: number | null;
	readonly input: string | null;
	readonly start: number;
	readonly end: number;
	readonly spans: readonly Span[];
	readonly totals: Totals;
};

/** Sums over a run or the whole trace. */
export type Totals = {
	readonly modelCalls: number;
	readonly toolCalls: number;
	readonly errors: number;
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly cost: number;
};

/** The whole trace: its runs in order, its totals, and every model call's context for the chart. */
export type Trace = {
	readonly runs: readonly Run[];
	readonly totals: Totals;
	readonly requests: readonly Request[];
};

/** One model call's input as the chart shows it, and the marker before it (a compaction, a reset), if any. */
export type Request = {
	readonly entry: number;
	readonly input: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly after: "compaction" | "reset" | null;
	readonly error: boolean;
};

/** Durable's entry kinds that move the context's head. */
const COMPACTION = "pi.compaction";
const RESET = "pi.reset";

/** `steps` (oldest first) as a trace (see the file's head). */
export function traceOf(steps: readonly Step[]): Trace {
	const runs: RunBuilder[] = [];
	const requests: Request[] = [];
	// Each tool call's arguments size by its id, from the model call that made it.
	const argumentBytes = new Map<string, number>();
	// The calls without a result so far, by id: a result is newer than its call, so a loaded call has its result loaded.
	const unanswered = new Map<string, Extract<Span, { kind: "waiting" }> & { readonly run: RunBuilder }>();
	let pendingHead: Request["after"] = null;
	const current = (at: number): RunBuilder => {
		const last = runs.at(-1);
		if (last !== undefined) return last;
		const started = newRun(null, null, at);
		runs.push(started);
		return started;
	};
	for (const step of steps) {
		if (step.kind === COMPACTION || step.kind === RESET) {
			pendingHead = step.kind === COMPACTION ? "compaction" : "reset";
			const at = step.messages[0]?.at ?? null;
			addSpan(current(at ?? 0), {
				kind: "marker",
				key: `${step.entry}`,
				entry: step.entry,
				at,
				marker: { kind: pendingHead },
			});
			continue;
		}
		if (step.messages.length === 0) {
			const run = runs.at(-1);
			if (run !== undefined)
				addSpan(run, {
					kind: "marker",
					key: `${step.entry}`,
					entry: step.entry,
					at: null,
					marker: { kind: "other", entryKind: step.kind },
				});
			continue;
		}
		step.messages.forEach((message, at) => {
			const key = `${step.entry}:${at}`;
			switch (message.role) {
				case "user":
					runs.push(newRun(step.entry, inputTitle(message.preview), message.at));
					return;
				case "system":
					addSpan(current(message.at), {
						kind: "marker",
						key,
						entry: step.entry,
						at: message.at,
						marker: { kind: "prompt", message },
					});
					return;
				case "assistant": {
					const error = message.stopReason === "error" || message.errorMessage !== null;
					const end = message.at + (message.durationMs ?? 0);
					for (const call of message.calls) {
						argumentBytes.set(call.id, call.bytes);
						const run = current(message.at);
						unanswered.set(call.id, {
							kind: "waiting",
							key: `${key}:${call.id}`,
							entry: step.entry,
							start: end,
							end,
							call,
							error: false,
							run,
						});
					}
					addSpan(current(message.at), {
						kind: "model",
						key,
						entry: step.entry,
						start: message.at,
						end,
						message,
						error,
					});
					requests.push({
						entry: step.entry,
						input: message.usage.input,
						cacheRead: message.usage.cacheRead,
						cacheWrite: message.usage.cacheWrite,
						after: pendingHead,
						error,
					});
					pendingHead = null;
					return;
				}
				case "toolResult": {
					const start = message.at - (message.durationMs ?? 0);
					const run = current(start);
					addSpan(run, {
						kind: "tool",
						key,
						entry: step.entry,
						start,
						end: message.at,
						message,
						argumentBytes: argumentBytes.get(message.call) ?? null,
						error: message.isError,
					});
					unanswered.delete(message.call);
					let from = start;
					message.nested.forEach((call, index) => {
						const end = from + (call.durationMs ?? 0);
						addSpan(run, {
							kind: "nested",
							key: `${key}:${index}`,
							entry: step.entry,
							start: from,
							end,
							call,
							error: call.status === "error",
						});
						from = end;
					});
					return;
				}
			}
		});
	}
	for (const { run, ...waiting } of unanswered.values()) addSpan(run, waiting);
	const built = runs.map(finished);
	return { runs: built, totals: sum(built.map((run) => run.totals)), requests };
}

/** The sender block the harness starts an input with (its values escaped: no `"` or `>` of their own). */
const SENDER = /^<sender [^>]*?name="([^"]*)"[^>]*\/>\s*/;

/** An input's preview as a run's title: its sender block, when it has one, as the sender's name. */
function inputTitle(preview: string): string {
	const sender = SENDER.exec(preview);
	if (sender === null) return preview;
	const name = sender[1]!
		.replaceAll("&quot;", '"')
		.replaceAll("&lt;", "<")
		.replaceAll("&gt;", ">")
		.replaceAll("&amp;", "&");
	return `${name}: ${preview.slice(sender[0].length)}`;
}

/** A run being built: its spans grow, its end moves. */
type RunBuilder = { entry: number | null; input: string | null; start: number; end: number; spans: Span[] };

/** A new run started by entry `entry` with input `input` at `at`. */
function newRun(entry: number | null, input: string | null, at: number): RunBuilder {
	return { entry, input, start: at, end: at, spans: [] };
}

/** Adds `span` to `run`, moving its end to the span's. */
function addSpan(run: RunBuilder, span: Span): void {
	run.spans.push(span);
	const end = span.kind === "marker" ? span.at : span.end;
	if (end !== null && end > run.end) run.end = end;
	// A run whose first loaded step is a call (it started before the loaded entries) starts at its earliest span.
	const start = span.kind === "marker" ? span.at : span.start;
	if (run.entry === null && start !== null && (run.spans.length === 1 || start < run.start)) run.start = start;
}

/** `run` with its totals. */
function finished(run: RunBuilder): Run {
	let totals = NO_TOTALS;
	for (const span of run.spans) {
		if (span.kind === "model") totals = plusModel(totals, span.message.usage, span.error);
		else if (span.kind === "tool")
			totals = { ...totals, toolCalls: totals.toolCalls + 1, errors: totals.errors + (span.error ? 1 : 0) };
	}
	return { ...run, totals };
}

/** Totals of nothing. */
const NO_TOTALS: Totals = {
	modelCalls: 0,
	toolCalls: 0,
	errors: 0,
	input: 0,
	output: 0,
	cacheRead: 0,
	cacheWrite: 0,
	cost: 0,
};

/** `totals` with one model call of `usage` added. */
function plusModel(totals: Totals, usage: Usage, error: boolean): Totals {
	return {
		...totals,
		modelCalls: totals.modelCalls + 1,
		errors: totals.errors + (error ? 1 : 0),
		input: totals.input + usage.input,
		output: totals.output + usage.output,
		cacheRead: totals.cacheRead + usage.cacheRead,
		cacheWrite: totals.cacheWrite + usage.cacheWrite,
		cost: totals.cost + usage.cost,
	};
}

/** Every one of `all` summed. */
function sum(all: readonly Totals[]): Totals {
	return all.reduce(
		(a, b) => ({
			modelCalls: a.modelCalls + b.modelCalls,
			toolCalls: a.toolCalls + b.toolCalls,
			errors: a.errors + b.errors,
			input: a.input + b.input,
			output: a.output + b.output,
			cacheRead: a.cacheRead + b.cacheRead,
			cacheWrite: a.cacheWrite + b.cacheWrite,
			cost: a.cost + b.cost,
		}),
		NO_TOTALS,
	);
}

/** A model call's whole input: what was sent fresh, written to the cache and read from it. */
export function contextTokens(usage: Pick<Usage, "input" | "cacheRead" | "cacheWrite">): number {
	return usage.input + usage.cacheRead + usage.cacheWrite;
}
