// A run as its line's component gets it (`RunLine`): its steps as plain values, and as they change.
// Nothing here is read or followed until a component asks, so the built-in line, which follows the live slices itself,
// pays nothing for it. A step's object stays the same until something of that step changes.

import { epochOf, type SessionId } from "@earendil-works/pi-roam/v1";
import type { AssistantMessage, EntryRecord } from "@earendil-works/pi-roam/v1/web";
import { callStatus, toolCallOf } from "./cards.ts";
import { answerOf, entryTime } from "./content.ts";
import type { CallStatus, Run, RunSource, RunStep } from "./contract.web.ts";
import type { LiveNestedSlot, LiveSlices, LiveSlot, LiveStore } from "./live-store.ts";
import { type CallRef, type RunState, type Step, stepId } from "./rows.ts";
import { endOf, entryOf, startOf } from "./run-times.ts";
import { type StreamingStep, streamingCallPart, streamingId, streamingStepsOf } from "./streaming-steps.ts";

/** A call's step as last made, with what it was made of. */
type KeptCall = {
	readonly slot: LiveSlot | undefined;
	readonly nested: readonly LiveNestedSlot[] | undefined;
	readonly status: CallStatus;
	readonly step: RunStep;
};

/** A run's steps as last made, for the life of its line: by call, by thought or note, and the streaming ones by id. */
export class RunStepCache {
	readonly calls = new WeakMap<CallRef, KeptCall>();
	/** By entry, not by step: a commit builds a run's thoughts and notes anew over the same entries. */
	readonly texts = { thought: new WeakMap<EntryRecord, RunStep>(), note: new WeakMap<EntryRecord, RunStep>() };
	streaming: ReadonlyMap<string, { readonly of: unknown; readonly step: RunStep }> = new Map();
}

/** What a run's line stands for: its row (see `ActivityRow`) in `session`. */
export type RunPlace = {
	readonly session: SessionId;
	readonly steps: readonly Step[];
	readonly state: RunState;
	readonly after: boolean;
};

/** The run at `place`, read from `live` when asked; `kept` holds its steps while its line shows. */
export function runSource(live: LiveStore, place: RunPlace, kept: RunStepCache): RunSource {
	const { steps, state, after } = place;
	let committedAt: ReadonlySet<number> | undefined;
	let last: Run | undefined;
	return {
		subscribe(listener) {
			const open = steps.flatMap((step) =>
				step.kind === "call" && step.call.result === undefined ? [step.call] : [],
			);
			const stops = state === "settled" ? [] : [live.subscribe("answer", listener)];
			if (open.length > 0) stops.push(live.subscribe("busy", listener));
			for (const { toolCall } of open)
				stops.push(live.subscribe(`slot:${toolCall}`, listener), live.subscribe(`nested:${toolCall}`, listener));
			return () => {
				for (const stop of stops) stop();
			};
		},
		get() {
			const answer = state === "settled" ? undefined : live.get("answer");
			committedAt ??= new Set(steps.map((step) => entryTime(entryOf(step))));
			const streaming = streamingStepsOf(answer, after, committedAt);
			const next = [
				...steps.map((step) => committedStep(live, step, place.session, kept)),
				...streamingSteps(answer, streaming, place.session, kept),
			];
			if (
				last !== undefined &&
				last.steps.length === next.length &&
				next.every((step, i) => step === last!.steps[i])
			)
				return last;
			const startedAt = startOf(steps, streaming);
			last = {
				working: state === "going",
				steps: next,
				startedAt: startedAt === undefined ? undefined : epochOf(startedAt),
				endedAt: next.length === 0 ? undefined : epochOf(endOf(steps, streaming)),
			};
			return last;
		},
	};
}

/** Committed step `step`: a call from its result or its live slots, a thought's or a note's words. */
function committedStep(live: LiveStore, step: Step, session: SessionId, kept: RunStepCache): RunStep {
	if (step.kind !== "call") {
		const texts = kept.texts[step.kind];
		let made = texts.get(step.entry);
		if (made === undefined) {
			const { thinking, text } = answerOf(step.entry.model![0] as AssistantMessage);
			made = {
				kind: step.kind,
				step: stepId(step),
				text: step.kind === "thought" ? thinking : text,
				streaming: false,
			};
			texts.set(step.entry, made);
		}
		return made;
	}
	const { call } = step;
	const settled = call.result !== undefined;
	const slot = settled ? undefined : live.get(`slot:${call.toolCall}`);
	const nested = settled ? undefined : live.get(`nested:${call.toolCall}`);
	const status = callStatus(call, slot, live.get("busy"));
	const before = kept.calls.get(call);
	if (before !== undefined && before.slot === slot && before.nested === nested && before.status === status)
		return before.step;
	const made: RunStep = {
		kind: "call",
		step: call.toolCall,
		call: toolCallOf(call, slot, nested, status, session),
		streaming: false,
	};
	kept.calls.set(call, { slot, nested, status, step: made });
	return made;
}

/** The streaming answer's steps, each kept while its own part of the answer is. */
function streamingSteps(
	answer: LiveSlices["answer"],
	streaming: readonly StreamingStep[],
	session: SessionId,
	kept: RunStepCache,
): readonly RunStep[] {
	const made = new Map<string, { readonly of: unknown; readonly step: RunStep }>();
	for (const step of streaming) {
		const id = streamingId(step);
		const before = kept.streaming.get(id);
		if (step.kind === "call") {
			const part = streamingCallPart(answer, step.at, step.toolCall);
			if (part === undefined) continue;
			made.set(
				id,
				before?.of === part
					? before
					: {
							of: part,
							step: {
								kind: "call",
								step: id,
								streaming: true,
								call: {
									name: part.name,
									args: { kind: "object", value: part.arguments },
									status: "pending",
									session,
									toolCall: id,
									output: "",
									images: [],
									diagnostics: [],
								},
							},
						},
			);
			continue;
		}
		const { thinking } = answerOf(answer as unknown as AssistantMessage);
		const same = before?.of === thinking && before.step.streaming === step.streaming;
		made.set(
			id,
			same
				? before
				: { of: thinking, step: { kind: "thought", step: id, text: thinking, streaming: step.streaming } },
		);
	}
	kept.streaming = made;
	return [...made.values()].map((each) => each.step);
}
