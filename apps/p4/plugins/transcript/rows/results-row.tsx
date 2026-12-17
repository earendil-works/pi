// What a turn's calls made for the reader (Max's Transcript spec, "Result"), each as its tool's card draws it.
// Outside the run's line, which folds the work away: the result is what the work was for. Many fold under their
// heading. Each re-renders at the frames that change its own call's slot.

import { Collapsible, Text } from "@earendil-works/elanor-react";
import { ExpandMoreIcon, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { activityWords, nestedToolCall, toolCallOf } from "../cards.ts";
import { type NestedCall, ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef, ResultRef } from "../rows.ts";
import { useCallSlots, useCallStatus, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/**
 * From this many results on they start folded: a few stay open, as a written file's chip or a chart is what the turn
 * was for; a long list (a plugin's 39 files) would push the conversation away.
 */
const FOLDED_FROM = 4;

/**
 * `results`, in order; `inline` for one call's shown in place. From `FOLDED_FROM` results on, after the answer, they
 * show folded under their heading, which opens them.
 */
export function ResultsRow({ results, inline }: { readonly results: readonly ResultRef[]; readonly inline: boolean }) {
	const cards = results.map((result) =>
		result.kind === "call" ? (
			<Result key={result.call.toolCall} call={result.call} inline={inline} />
		) : (
			<NestedResult key={result.nested.toolCall} nested={result.nested} />
		),
	);
	if (inline)
		return (
			<div className={styles.results} data-transcript-results="">
				{cards}
			</div>
		);
	if (results.length < FOLDED_FROM)
		return (
			<div className={styles.results} data-transcript-results="">
				<Text className={styles.resultsHeading} data-transcript-results-heading="">
					<HeadingWords results={results} />
				</Text>
				{cards}
			</div>
		);
	// Closed, the panel mounts none of the cards: a turn that wrote 40 files renders one line until it is opened.
	return (
		<Collapsible.Root className={styles.results} data-transcript-results="">
			<Collapsible.Trigger
				className={`${styles.resultsHeading} ${styles.resultsToggle}`}
				data-transcript-results-heading=""
			>
				<HeadingWords results={results} />
				<ExpandMoreIcon className={styles.fold} aria-hidden />
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.resultsPanel}>{cards}</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** What the results are, in their cards' summary words: "Wrote 2 files"; "Wrote 2 files, made 1 chart". */
function HeadingWords({ results }: { readonly results: readonly ResultRef[] }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	// A script's call counts under its own tool, as a call of the run.
	const calls = results.map((result) =>
		result.kind === "call" ? result.call : { kind: "call" as const, name: result.nested.name },
	);
	return activityWords(
		calls,
		cards,
		text,
		(tool, count) => t("used", tool, count),
		(parts) => t("joined", parts),
	);
}

/** One call's result, by its card. */
function Result({ call, inline }: { readonly call: CallRef; readonly inline: boolean }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const Card = useRegistry(ToolCards)?.get(call.name)?.value.card.result;
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return Card === undefined ? null : <Card call={tool} inline={inline} />;
}

/**
 * A settled script's call `nested` (built once with the rows, `resultPlacement`): its result by its tool's card, as a
 * call of the run.
 */
function NestedResult({ nested }: { readonly nested: NestedCall }) {
	const Card = useRegistry(ToolCards)?.get(nested.name)?.value.card.result;
	const tool = useMemo(() => nestedToolCall(nested), [nested]);
	return Card === undefined ? null : <Card call={tool} inline={false} />;
}
