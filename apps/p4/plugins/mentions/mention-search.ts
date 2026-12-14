// A source's search that answers late (target §18, "Completions"): a server's search, run after a pause in typing and
// cancelled when it is no longer wanted. The source reports `done: false` for the query at once, so the list knows to
// wait for it, then what the search answered; a query changed, the trigger closed or the source gone cancels the
// running search's context, and its answer is never reported. A failed search says why in the list (`error`: a
// refusal's message, the machine's), also one that throws before it answers a promise (it runs through the source's
// `useAction`, as `overlap`: a new query's search never waits on the old one, even one that ignores its cancel); only a
// failure that is no refusal is reported as a bug.

import { type Context, isChordError, type JsonValue, reportError, withAbortSignal } from "@earendil-works/p4/v1";
import { useAction } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import type { SourceItem, SourceProps } from "./contract.web.ts";

/** How long typing pauses before a search runs. */
const PAUSE_MS = 10;

/** What `useMentionSearch` may be told: which queries' answers are one step of a path (`Found.step`). */
export type MentionSearchOptions = { readonly step?: (query: string) => boolean };

const NO_OPTIONS: MentionSearchOptions = {};

/**
 * Runs `search` for `props.query` after a pause in typing and reports what it found to `props.report` (`done: false`
 * at once, then its items); cancels the run when the query changes or the source unmounts. `search` and `options` keep
 * their identity (memoize them): a new one runs again. A failed search reports nothing found, done, with why
 * (`error`).
 */
export function useMentionSearch<R extends JsonValue>(
	props: Pick<SourceProps<R>, "query" | "report">,
	search: (query: string, context: Context) => Promise<readonly SourceItem<R>[]>,
	options: MentionSearchOptions = NO_OPTIONS,
): void {
	const { query, report } = props;
	const { overlap } = useAction();
	useEffect(() => {
		const step = options.step?.(query) === true;
		const shown = step ? { step } : {};
		report({ query, items: [], done: false, ...shown });
		const abort = new AbortController();
		const timer = setTimeout(async () => {
			const result = await overlap(async (context) => {
				try {
					return await search(query, withAbortSignal(abort.signal, context));
				} catch (error) {
					// A refusal (the machine unreachable, a right gone) is the person's to read, no bug.
					if (!abort.signal.aborted && !isChordError(error))
						reportError(`mentions: a search for "${query}"`, error, context);
					throw error;
				}
			});
			if (abort.signal.aborted) return;
			report(
				result.kind === "done"
					? { query, items: result.value, done: true, ...shown }
					: { query, items: [], done: true, error: result.error, ...shown },
			);
		}, PAUSE_MS);
		return () => {
			clearTimeout(timer);
			abort.abort();
		};
	}, [query, report, search, options, overlap]);
}
