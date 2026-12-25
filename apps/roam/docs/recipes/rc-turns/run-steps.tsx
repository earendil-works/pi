// A run of the agent's work with its steps listed in the chat: the built-in line, and below it each step as it comes,
// until the reader hides them.
import { Button } from "@earendil-works/elanor-react";
import type { MessageData, TableItem } from "@earendil-works/pi-roam/v1";
import { useMessages, useMessageText, usePageSlot, useRegistry } from "@earendil-works/pi-roam/v1/web";
import {
	type RunLineProps,
	type RunStep,
	type ToolCardEntry,
	ToolCards,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { memo, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";
import styles from "./run-steps.module.css";
import { turnsWeb } from "./web-plugin.ts";

/** Whether a run's steps show, by run. A page slot: the chat lets go of rows far away, and their state with them. */
const StepsShown = turnsWeb.pageSlot<boolean>("steps-shown", { initial: true });

/** The run's line, which still opens the Steps view, over its steps. */
export function RunSteps({ session, conversation, run, root, children }: RunLineProps) {
	const { steps } = useSyncExternalStore(run.subscribe, run.get);
	const first = steps[0]; // it names the run, the same once the run is over; none before the first step
	return (
		<section ref={root}>
			{children}
			{first === undefined ? null : <Steps run={`${session}/${conversation}/${first.step}`} steps={steps} />}
		</section>
	);
}

/** The steps of `run` and the button that hides them. */
function Steps({ run, steps }: { readonly run: string; readonly steps: readonly RunStep[] }) {
	const { t } = useMessages(messages);
	const [shown, setShown] = usePageSlot(StepsShown, run);
	return (
		<>
			<Button aria-expanded={shown} density="compact" hierarchy="tertiary" onClick={() => setShown(!shown)}>
				{shown ? t("hideSteps") : t("showSteps")}
			</Button>
			{shown ? (
				<ol className={styles.steps}>
					{steps.map((step) => (
						<Step key={step.step} step={step} />
					))}
				</ol>
			) : null}
		</>
	);
}

/** One step. A memo: a step's object stays while nothing of it changes, so a streamed word draws one step again. */
const Step = memo(function Step({ step }: { readonly step: RunStep }) {
	const cards = useRegistry(ToolCards);
	const text = useMessageText();
	return <li data-turns-step={step.kind}>{wordsOf(step, cards, text)}</li>;
});

/** A thought's or a note's own words; a call in its tool's card's words, the present ones until it is over. */
function wordsOf(
	step: RunStep,
	cards: ReadonlyMap<string, TableItem<ToolCardEntry>> | undefined,
	text: (message: MessageData) => string,
): string {
	if (step.kind !== "call") return step.text;
	const { call } = step;
	const card = cards?.get(call.name)?.value.card;
	const goesOn = call.status === "pending" || call.status === "running" || call.status === "parked";
	const label = (goesOn ? card?.running?.(call) : undefined) ?? card?.describe?.(call);
	if (label === undefined) return call.name;
	const verb = text(label.verb);
	// A verb given the object says it where the reader's language wants it; any other is followed by it.
	return label.object === undefined || label.verb.params.includes(label.object) ? verb : `${verb} ${label.object}`;
}
