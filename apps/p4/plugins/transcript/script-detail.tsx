// Code mode's card's detail (target §18, "Tool cards"), below the script (its input) in its step of the steps view: the
// script's calls under how many it made and how many failed, each a step of its own on one line (its tool's card's icon
// and words, a failure's or a stop's word and its time pinned at its end) that opens to what a call of the run shows
// (its card's description, here in the opened part so the line stays one line; its input, its error or output; a card's
// `CallInput` and `CallDetail` in their place, else its `Detail` while the call's arguments are whole: a command's
// terminal, an edit's changes), the generic words for a tool without a card; then the script's output
// (without code mode's header) and its images. A call's output lives only while it runs: an opened call over without
// one says it isn't kept.

import { Text } from "@earendil-works/elanor-react";
import { useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { memo, useMemo } from "react";
import { CallImages, type CallPart, CallParts, DescriptionWords, OUTPUT_PART, StepEnd } from "./call-parts.tsx";
import { stepInput, stepOutput, timelineStatus } from "./call-step.ts";
import { CallIcon, CallWords, useFailureWord } from "./call-words.tsx";
import { nestedToolCall } from "./cards.ts";
import { scriptOutput } from "./codemode-card.ts";
import { type NestedCall, type ToolCall, type ToolCard, ToolCards } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./script-detail.module.css";
import * as Timeline from "./stand-ins/timeline.tsx";
import { CodeSection } from "./step-code.tsx";
import stepStyles from "./steps-view.module.css";

/** The script's detail: its calls, then its output and images. */
export function ScriptDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const calls = call.calls ?? NO_CALLS;
	const failed = calls.filter((nested) => nested.status === "error").length;
	const cards = useRegistry(ToolCards);
	const output = scriptOutput(call);
	return (
		<div className={styles.script} data-transcript-script="">
			{calls.length === 0 ? null : (
				<Timeline.Section
					label={<span data-transcript-script-calls="">{t("scriptCalls", calls.length, failed)}</span>}
				>
					<Timeline.Root>
						{calls.map((nested) => (
							<NestedStep call={nested} card={cards?.get(nested.name)?.value.card} key={nested.toolCall} />
						))}
					</Timeline.Root>
				</Timeline.Section>
			)}
			{output === null ? null : <CodeSection label={t("output")} code={output} />}
			<CallImages images={call.images} />
		</div>
	);
}

/** No calls. */
const NO_CALLS: readonly NestedCall[] = [];

/**
 * A script's call as a step: one line, its failure's or stop's word and its time pinned at its end, opening to its
 * card's description (not when it failed: its error says why), its input and its error or output, or its card's part
 * for it (`CallDetail`, else its step's `Detail`), and that its output isn't kept once over without it. Memoized: a frame
 * changing another call of the script keeps this call's object.
 */
const NestedStep = memo(function NestedStep(props: { readonly call: NestedCall; readonly card: ToolCard | undefined }) {
	const { call, card } = props;
	const { t } = useMessages(messages);
	const tool = useMemo(() => nestedToolCall(call), [call]);
	const status = timelineStatus(call.status);
	const failure = useFailureWord(call.status, call.status === "error" ? card?.failure?.(tool) : undefined);
	const word = failure ?? (call.status === "cancelled" ? t("statusCancelled") : undefined);
	const description = status === "failed" ? undefined : card?.description?.(tool);
	const { callInput: CallInput, callDetail: CallDetail, detail: Detail } = card ?? {};
	// Its card's part for a script's call, else the one its calls of the run open to (a command's terminal, an edit's
	// changes) while its arguments are whole; arguments kept only cut no card can read: their text, as its input.
	const part: CallPart =
		CallDetail !== undefined
			? { kind: "own", node: <CallDetail call={call} /> }
			: Detail !== undefined && tool.args.kind === "object"
				? { kind: "reused", node: <Detail call={tool} /> }
				: OUTPUT_PART;
	return (
		<Timeline.Item value={call.toolCall} data-transcript-nested={call.name} status={status}>
			<Timeline.Trigger
				icon={<CallIcon card={card} call={call} />}
				end={
					word === undefined && call.durationMs === undefined ? undefined : (
						<StepEnd word={word} negative={failure !== undefined} durationMs={call.durationMs} />
					)
				}
			>
				<Timeline.Title>
					<CallWords card={card} call={call} />
				</Timeline.Title>
			</Timeline.Trigger>
			<Timeline.Panel>
				{description === undefined || description === "" ? null : (
					<Text className={stepStyles.muted}>
						<DescriptionWords description={description} />
					</Text>
				)}
				{CallInput === undefined ? null : <CallInput call={call} />}
				<CallParts
					place="script"
					card={card}
					tool={tool}
					input={CallInput === undefined ? stepInput(card, tool) : null}
					output={stepOutput(card, tool)}
					part={part}
				/>
			</Timeline.Panel>
		</Timeline.Item>
	);
});
