// The streaming answer's steps, before it is committed: its thinking (one thought, streaming while its last part is
// thinking) and its calls whose arguments still stream, as a run's line and the steps view show them alongside the
// run's committed steps. The same array until a step comes or a thought ends, so a streamed token renders nothing.

import { useCallback, useRef, useSyncExternalStore } from "react";
import type { LiveSlices, LiveStore } from "./live-store.ts";
import { streamingParts, thoughtId } from "./rows.ts";

/** A step of the streaming answer: its thinking, or a call whose arguments still stream. */
export type StreamingStep =
	| { readonly kind: "thought"; readonly at: number; readonly streaming: boolean }
	| { readonly kind: "call"; readonly at: number; readonly toolCall: string; readonly name: string };

/** No streaming steps. */
export const NO_STREAMING: readonly StreamingStep[] = [];

/**
 * The streaming answer's steps while `streams`: those after its text with `after`, else those before it; none once it
 * is committed among `committedAt` (the live slices lag the entries by a frame).
 */
export function useStreamingSteps(
	live: LiveStore,
	streams: boolean,
	after: boolean,
	committedAt: ReadonlySet<number>,
): readonly StreamingStep[] {
	const kept = useRef<readonly StreamingStep[]>(NO_STREAMING);
	const subscribe = useCallback(
		(listener: () => void) => (streams ? live.subscribe("answer", listener) : () => {}),
		[live, streams],
	);
	return useSyncExternalStore(subscribe, () => {
		const next = streams ? streamingStepsOf(live.get("answer"), after, committedAt) : NO_STREAMING;
		const before = kept.current;
		if (before.length === next.length && before.every((step, i) => sameStep(step, next[i]!))) return before;
		kept.current = next;
		return next;
	});
}

/**
 * `answer`'s steps: its thinking (one thought, streaming while its last part is thinking) before its text, its calls on
 * the side of its text `after` names (before it when it has none yet).
 */
function streamingStepsOf(
	answer: LiveSlices["answer"],
	after: boolean,
	committedAt: ReadonlySet<number>,
): readonly StreamingStep[] {
	if (answer === undefined || committedAt.has(answer.timestamp)) return NO_STREAMING;
	const parts = streamingParts(answer);
	const steps: StreamingStep[] = [];
	const at = answer.timestamp;
	if (!after && parts.thinking)
		steps.push({ kind: "thought", at, streaming: answer.content.at(-1)?.type === "thinking" });
	if (parts.text === after) {
		for (const part of answer.content)
			if (part.type === "toolCall") steps.push({ kind: "call", at, toolCall: part.id, name: part.name });
	}
	return steps;
}

/** A call part of the streaming answer, as its steps read it. */
export type StreamingCallPart = Extract<NonNullable<LiveSlices["answer"]>["content"][number], { type: "toolCall" }>;

/**
 * The part of `answer` (of time `at`) that is call `toolCall`, while it is that answer: the replica's own object, kept
 * while unchanged, so a selection of it renders only for its own tokens (`useLiveSelection`).
 */
export function streamingCallPart(
	answer: LiveSlices["answer"],
	at: number,
	toolCall: string,
): StreamingCallPart | undefined {
	if (answer?.timestamp !== at) return undefined;
	const part = answer.content.find((each) => each.type === "toolCall" && each.id === toolCall);
	return part?.type === "toolCall" ? part : undefined;
}

/** A streaming step's id, as its committed step's (`stepId`). */
export function streamingId(step: StreamingStep): string {
	return step.kind === "thought" ? thoughtId(step.at) : step.toolCall;
}

/** Whether two streaming steps show the same, field by field. */
function sameStep(one: StreamingStep, other: StreamingStep): boolean {
	if (one.kind === "thought")
		return other.kind === "thought" && one.at === other.at && one.streaming === other.streaming;
	return other.kind === "call" && one.at === other.at && one.toolCall === other.toolCall && one.name === other.name;
}
