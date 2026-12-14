// What a call's step on the steps view's timeline shows (target §18, "Tool cards"), for a call of the run and a
// script's call alike: its input (its card's, else its arguments as JSON; arguments kept only cut as their text), its
// output (its card's, else what it gave back: a failure without output by its error's words), and how it stands on the
// timeline. Its opened parts are `call-parts.tsx`'s.

import { callFailed, shownOutput } from "./cards.ts";
import type { CallStatus, StepCode, ToolCall, ToolCard } from "./contract.web.ts";
import type { TimelineStatus } from "./stand-ins/timeline.tsx";

/**
 * A call's input: the cut text of arguments only kept cut (a settled script's long call: no card can read them), else
 * its card's, else its arguments as JSON (none without any).
 */
export function stepInput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (tool.args.kind === "cut") return { code: tool.args.text };
	if (card?.input !== undefined) return card.input(tool);
	return Object.keys(tool.args.value).length === 0
		? null
		: { code: JSON.stringify(tool.args.value, null, 2), language: "json" };
}

/**
 * A call's output: its card's, else what it gave back (`shownOutput`; none while it has nothing), in the card's
 * `outputLanguage` unless it failed (its error is words).
 */
export function stepOutput(card: ToolCard | undefined, tool: ToolCall): StepCode | null {
	if (card?.output !== undefined) return card.output(tool);
	const text = shownOutput(tool);
	if (text === "") return null;
	const language = callFailed(tool.status) ? undefined : card?.outputLanguage?.(tool);
	return language === undefined ? { code: text } : { code: text, language };
}

/** A call's status as the timeline shows it: under way, failed, or done (a cancelled call too: a stop isn't a failure). */
export function timelineStatus(status: CallStatus): TimelineStatus {
	switch (status) {
		case "pending":
		case "running":
		case "parked":
			return "running";
		case "error":
		case "interrupted":
			return "failed";
		case "done":
		case "cancelled":
			return "done";
	}
}

/**
 * Where a step shows a call: a call of the run, or a script's call (inside the script's step). Only a script's call
 * has a `reused` part (`StepPart`): a call of the run's `Detail` is its own.
 */
export type StepPlace = "run" | "script";

/**
 * What draws in place of an opened call's output: nothing (`none`: the output part); its card's own part (`own`: a
 * call of the run's `Detail`, a script's call's `CallDetail`), which says what it shows; or, for a script's call, the
 * part its card draws for a call of the run (`reused`: its `Detail`), which shows the output the script no longer has.
 */
export type StepPart = "none" | "own" | "reused";

/**
 * What an opened call's step has of its output: its text or its pictures (`shown`; a failure's error too), none, or
 * none because its card's `output` answered none (`declined`: the card says there is nothing to show).
 */
export type StepOutputShown = "shown" | "none" | "declined";

/**
 * What the output part has of `tool`'s output (`StepOutputShown`), its step's output being `output` (`stepOutput`'s):
 * its text, else its pictures (a read of a picture is the picture alone), else none or what its card declined.
 */
export function outputShown(card: ToolCard | undefined, tool: ToolCall, output: StepCode | null): StepOutputShown {
	if (output !== null || tool.images.length > 0) return "shown";
	return card?.output === undefined ? "none" : "declined";
}

/** The lines an opened step says after its parts: a status line, then a note; each a message key, or none. */
export type StepLines = {
	readonly status: "runningNow" | "statusParked" | undefined;
	readonly note: "noOutput" | "outputNotKept" | undefined;
};

/** The lines `stepLines` answers, one object each. */
const WAITING: StepLines = { status: "statusParked", note: undefined };
const RUNNING: StepLines = { status: "runningNow", note: undefined };
const QUIET: StepLines = { status: undefined, note: undefined };
const NOT_KEPT: StepLines = { status: undefined, note: "outputNotKept" };
const NO_OUTPUT: StepLines = { status: undefined, note: "noOutput" };

/**
 * The lines an opened step says after its parts, by where it shows, what draws in place of its output (`StepPart`),
 * its status and its output (`StepOutputShown`). "Over" is done, failed, interrupted or cancelled.
 *
 * | place  | part           | status           | output         | status line | note                  |
 * | ------ | -------------- | ---------------- | -------------- | ----------- | --------------------- |
 * | any    | any            | parked           | any            | Waiting     | none                  |
 * | any    | none           | pending, running | none, declined | Running…    | none                  |
 * | any    | none           | pending, running | shown          | none        | none                  |
 * | any    | own, reused    | pending, running | any            | none        | none                  |
 * | any    | any            | over             | shown          | none        | none                  |
 * | any    | any            | over             | declined       | none        | none                  |
 * | any    | own            | over             | none           | none        | none                  |
 * | run    | none           | over             | none           | none        | No output.            |
 * | script | none, reused   | over             | none           | none        | its output isn't kept |
 *
 * Waiting is said whatever draws: no part shows that a hook holds the call. "Running…" stands in for output not come
 * yet; a part draws its call live. A card's own part replaces the output part and says what it shows; a script's call
 * over without output had it only while it ran (Durable drops it as the call ends), which the output part and a reused
 * part, drawn to show output, say; a call of the run without output says it had none.
 */
export function stepLines(place: StepPlace, status: CallStatus, part: StepPart, output: StepOutputShown): StepLines {
	switch (status) {
		case "parked":
			return WAITING;
		case "pending":
		case "running":
			return part === "none" && output !== "shown" ? RUNNING : QUIET;
		case "done":
		case "error":
		case "interrupted":
		case "cancelled":
			if (output !== "none" || part === "own") return QUIET;
			return place === "script" ? NOT_KEPT : NO_OUTPUT;
	}
}
