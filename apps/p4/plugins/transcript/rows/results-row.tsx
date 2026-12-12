// What a turn's calls made for the reader (Max's Transcript spec, "Result"): each call's result as its tool's card
// draws it (`Result`: a file written, an artifact), one below the other, after the turn's answer, or in place right
// after its call (`inline`). Outside the run's line, which folds the work away: the result is what the work was for.
// Each re-renders at the frames that change its own call's slot.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { callStatus, toolCallOf } from "../cards.ts";
import { ToolCards } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** `calls`' results, in order; `inline` for one shown in place. */
export function ResultsRow({ calls, inline }: { readonly calls: readonly CallRef[]; readonly inline: boolean }) {
	return (
		<div className={styles.results} data-transcript-results="">
			{calls.map((call) => (
				<Result key={call.toolCall} call={call} inline={inline} />
			))}
		</div>
	);
}

/** One call's result, by its card. */
function Result({ call, inline }: { readonly call: CallRef; readonly inline: boolean }) {
	const { session } = useTranscript();
	const slot = useLiveSlice(`slot:${call.toolCall}`);
	const nested = useLiveSlice(`nested:${call.toolCall}`);
	const busy = useLiveSlice("busy");
	const Card = useRegistry(ToolCards)?.get(call.name)?.value.card.Result;
	const status = callStatus(call, slot, busy);
	// One call object while its fields stay: the card's own memos and effects keyed on it run only when it changed.
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return Card === undefined ? null : <Card call={tool} inline={inline} />;
}
