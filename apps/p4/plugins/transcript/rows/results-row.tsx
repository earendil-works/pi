// What a turn's calls made for the reader (Max's Transcript spec, "Result"): each call's result as its tool's card
// draws it (`Result`: a file written, an artifact), one below the other, after the turn's answer under a quiet heading
// in the cards' own summary words ("Wrote 2 files", the run's line's words for these calls), or in place right after
// its call (`inline`, no heading: the run's line around it names the call). Outside the run's line, which folds the
// work away: the result is what the work was for. Each re-renders at the frames that change its own call's slot.

import { Text } from "@earendil-works/elanor-react";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { activityWords, toolCallOf } from "../cards.ts";
import { ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef } from "../rows.ts";
import { useCallStatus, useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** `calls`' results, in order; `inline` for one shown in place. */
export function ResultsRow({ calls, inline }: { readonly calls: readonly CallRef[]; readonly inline: boolean }) {
	return (
		<div className={styles.results} data-transcript-results="">
			{inline ? null : <Heading calls={calls} />}
			{calls.map((call) => (
				<Result key={call.toolCall} call={call} inline={inline} />
			))}
		</div>
	);
}

/** What the results are, in their cards' summary words: "Wrote 2 files"; "Wrote 2 files, made 1 chart". */
function Heading({ calls }: { readonly calls: readonly CallRef[] }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const words = activityWords(
		calls,
		cards,
		text,
		(tool, count) => t("used", tool, count),
		(parts) => t("joined", parts),
	);
	return (
		<Text className={styles.resultsHeading} data-transcript-results-heading="">
			{words}
		</Text>
	);
}

/** One call's result, by its card. */
function Result({ call, inline }: { readonly call: CallRef; readonly inline: boolean }) {
	const { session } = useTranscript();
	const slot = useLiveSlice(`slot:${call.toolCall}`);
	const nested = useLiveSlice(`nested:${call.toolCall}`);
	const status = useCallStatus(call);
	const Card = useRegistry(ToolCards)?.get(call.name)?.value.card.result;
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return Card === undefined ? null : <Card call={tool} inline={inline} />;
}
