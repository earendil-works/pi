// A source's search that answers late (target §18, "Completions"): a server's search, run after a pause in typing and
// cancelled when it is no longer wanted. The source reports `done: false` for the query at once, so the list knows to
// wait for it, then what the search answered; a query changed, the trigger closed or the source gone cancels the
// running search's context, and its answer is never reported.

import { BACKGROUND_CONTEXT, type Context, type JsonValue, reportError, withCancel } from "@earendil-works/p4/v1";
import { useEffect } from "react";
import type { SourceItem, SourceProps } from "./contract.web.ts";

/** How long typing pauses before a search runs. */
const PAUSE_MS = 150;

/**
 * Runs `search` for `props.query` after a pause in typing and reports what it found to `props.report` (`done: false`
 * at once, then its items); cancels the run when the query changes or the source unmounts. `search` keeps its identity
 * (memoize it): a new one runs again. A failed search reports nothing found, done.
 */
export function useMentionSearch<R extends JsonValue>(
	props: Pick<SourceProps<R>, "query" | "report">,
	search: (query: string, context: Context) => Promise<readonly SourceItem<R>[]>,
): void {
	const { query, report } = props;
	useEffect(() => {
		report({ query, items: [], done: false });
		const { context, cancel } = withCancel(BACKGROUND_CONTEXT);
		const timer = setTimeout(() => {
			search(query, context).then(
				(items) => {
					if (context.abortSignal?.aborted !== true) report({ query, items, done: true });
				},
				(error: unknown) => {
					if (context.abortSignal?.aborted === true) return;
					reportError(`mentions: a search for "${query}"`, error, BACKGROUND_CONTEXT);
					report({ query, items: [], done: true });
				},
			);
		}, PAUSE_MS);
		return () => {
			clearTimeout(timer);
			cancel();
		};
	}, [query, report, search]);
}
