// A run of the agent's work with its steps listed in the chat: the built-in line, and below it each step as it comes.
import type { MessageData, TableItem } from "@earendil-works/pi-roam/v1";
import { useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	type RunLineProps,
	type RunStep,
	type ToolCardEntry,
	ToolCards,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useSyncExternalStore } from "react";
import styles from "./run-steps.module.css";

/** The run's line, which still opens the Steps view, over its steps. */
export function RunSteps({ run, root, children }: RunLineProps) {
	const { steps } = useSyncExternalStore(run.subscribe, run.get);
	return (
		<section ref={root}>
			{children}
			{steps.length === 0 ? null : (
				<ol className={styles.steps}>
					{steps.map((step) => (
						<Step key={step.step} step={step} />
					))}
				</ol>
			)}
		</section>
	);
}

/** One step. A memo: a step's object stays while nothing of it changes, so a streamed word draws one step again. */
const Step = memo(function Step({ step }: { readonly step: RunStep }) {
	const cards = useRegistry(ToolCards);
	const text = useMessageText();
	return <li data-turns-step={step.kind}>{wordsOf(step, cards, text)}</li>;
});

/** A thought's or a note's own words; a call in its tool's card's words, as the built-in line says it. */
function wordsOf(
	step: RunStep,
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	text: (message: MessageData) => string,
): string {
	if (step.kind !== "call") return step.text;
	const { call } = step;
	const card = cards?.get(call.name)?.value.card;
	const runs = call.status === "pending" || call.status === "running";
	const label = (runs ? card?.running?.(call) : undefined) ?? card?.describe?.(call);
	if (label === undefined) return call.name;
	const verb = text(label.verb);
	// A verb given the object says it where the reader's language wants it; any other is followed by it.
	return label.object === undefined || label.verb.params.includes(label.object) ? verb : `${verb} ${label.object}`;
}
