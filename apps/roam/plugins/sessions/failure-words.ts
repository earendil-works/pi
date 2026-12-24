// What a person reads of a run that failed, wherever the page says it: the words that came with the failure ("Rate
// limited"), else its reason's in the reader's language, never the reason's code ("model_error"). A session's mark has
// the reason alone (`reasonOf`: a row's summary holds no detail), a subagent's row both.

import type { RunFailureReason } from "@earendil-works/pi-durable";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";

/** A run's failure as its reporter gives it: Durable's reason, and the text that came with it, if any. */
export type RunFailed = { readonly reason: string; readonly detail?: string | undefined };

/** Each of Durable's reasons in words (an aborted run is stopped, not failed). */
const WORDS = {
	model_error: "failedModel",
	no_model: "failedNoModel",
	reset: "failedReset",
	faulted: "failedFault",
	orphaned: "failedOrphaned",
	interrupted: "failedInterrupted",
	restart_limit: "failedRestarts",
	nothing_to_answer: "failedNothing",
	turn_limit: "failedTurns",
} as const satisfies Readonly<Record<Exclude<RunFailureReason, "aborted">, string>>;

/** The reasons whose detail says nothing to a person: another code ("missing_task"), a bare count ("3 turns"). */
const WORDLESS: ReadonlySet<string> = new Set(["orphaned", "turn_limit"]);

/**
 * The words of `failure` for a person; `undefined` for none, and for one without a detail whose reason is none of
 * Durable's (a list's own words, a reason a later Pi stored): the caller says what it shows then.
 */
export function useFailureWords(failure: RunFailed | undefined): string | undefined {
	const { t } = useMessages(messages);
	if (failure === undefined) return undefined;
	const { reason, detail } = failure;
	if (detail !== undefined && detail !== "" && !WORDLESS.has(reason)) return detail;
	return Object.hasOwn(WORDS, reason) ? t(WORDS[reason as keyof typeof WORDS]) : undefined;
}
