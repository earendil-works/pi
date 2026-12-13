// What a turn's calls made for the reader (Max's Transcript spec, "Result"): each call's result as its tool's card
// draws it (`Result`: a file written, an artifact), one below the other, after the turn's answer under a quiet heading
// in the cards' own summary words ("Wrote 2 files", the run's line's words for these calls), or in place right after
// its call (`inline`, no heading: the run's line around it names the call). A settled script's calls that made
// something show at the script's place, in its calls' order, as calls of the run (`nestedToolCall`). Outside the run's
// line, which folds the work away: the result is what the work was for. Each re-renders at the frames that change its
// own call's slot.

import { Text } from "@earendil-works/elanor-react";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { activityWords, callStatus, nestedToolCall, toolCallOf } from "../cards.ts";
import { ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef, ResultRef } from "../rows.ts";
import { useCallStatus, useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** `results`, in order; `inline` for one call's shown in place. */
export function ResultsRow({ results, inline }: { readonly results: readonly ResultRef[]; readonly inline: boolean }) {
	return (
		<div className={styles.results} data-transcript-results="">
			{inline ? null : <Heading results={results} />}
			{results.map((result) =>
				result.kind === "call" ? (
					<Result key={result.call.toolCall} call={result.call} inline={inline} />
				) : (
					<NestedResult key={result.toolCall} call={result.call} toolCall={result.toolCall} name={result.name} />
				),
			)}
		</div>
	);
}

/** What the results are, in their cards' summary words: "Wrote 2 files"; "Wrote 2 files, made 1 chart". */
function Heading({ results }: { readonly results: readonly ResultRef[] }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	// A script's call counts under its own tool, as a call of the run.
	const calls = results.map((result) =>
		result.kind === "call" ? result.call : { kind: "call" as const, name: result.name },
	);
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

/** Settled script `call`'s call `toolCall` (of tool `name`): its result by its tool's card, from the script's list. */
function NestedResult(props: { readonly call: CallRef; readonly toolCall: string; readonly name: string }) {
	const { call, toolCall, name } = props;
	const { session } = useTranscript();
	const Card = useRegistry(ToolCards)?.get(name)?.value.card.result;
	const tool = useMemo(() => {
		const nested = toolCallOf(call, undefined, undefined, callStatus(call, undefined, false), session).calls?.find(
			(each) => each.toolCall === toolCall,
		);
		return nested === undefined ? undefined : nestedToolCall(nested);
	}, [call, session, toolCall]);
	return Card === undefined || tool === undefined ? null : <Card call={tool} inline={false} />;
}
