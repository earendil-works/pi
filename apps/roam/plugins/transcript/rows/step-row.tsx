// A call as a row of its own (detail 4): its step's line as the steps view shows it, on a Ticker of one item; the same
// line heads a `standalone` tool's call's row (`call-row.tsx`, `nested-row.tsx`).

import { Ticker } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/pi-roam/v1";
import { ChevronRightIcon, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { CallIcon, CallWords, Extra, useFailureWord } from "../call-words.tsx";
import { callFailed, cardCallOf, toolCallOf } from "../cards.ts";
import { type CardCall, type ToolCard, ToolCards } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useOpenSteps } from "../steps-sheet.tsx";
import { useRunShown } from "../steps-shown.ts";
import { useCallSlots, useCallStatus, useTranscript } from "../transcript-context.ts";
import { useLineAtRest } from "./line-at-rest.ts";

/** `call`'s line. */
export function StepRow({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic words.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const cardCall = useMemo(() => cardCallOf(call, status, session), [call, status, session]);
	const failure = status === "error" ? card?.failure?.(toolCallOf(call, slot, nested, status, session)) : undefined;
	return <CallLine card={card} call={cardCall} failure={failure} step={call.toolCall} />;
}

/**
 * A call's line as the steps view shows it, on a Ticker of one item: its icon and words, how it failed (`failure`, its
 * card's word, else the generic), and a press opening the steps view at step `step` (a script's call: its script's).
 * A step's row (detail 4) and a `standalone` tool's call, a row of its own, draw it.
 */
export function CallLine({
	card,
	call,
	failure,
	step,
}: {
	readonly card: ToolCard | undefined;
	readonly call: CardCall;
	readonly failure: MessageData | undefined;
	readonly step: string;
}) {
	const { session, conversation } = useTranscript();
	const openSteps = useOpenSteps();
	const running = call.status === "pending" || call.status === "running";
	const failed = callFailed(call.status);
	const word = useFailureWord(call.status, failure);
	// The steps view names the run by the step pressed; it finds the run holding it.
	const open = useRunShown(session, conversation, step);
	const line = useLineAtRest(running, open);
	const press = openSteps === undefined ? undefined : () => openSteps({ conversation, run: step, step });
	return (
		<Ticker.Root active={running} live={false}>
			<Ticker.Line
				{...line}
				data-transcript-step-row={call.name}
				data-status={call.status}
				render={
					press === undefined
						? undefined
						: (line) => <button {...line} type="button" aria-expanded={open} onClick={press} />
				}
			>
				<Ticker.Viewport>
					<Ticker.Item value={step} semantic={failed ? "negative" : "neutral"}>
						<CallIcon card={card} call={call} />
						<CallWords card={card} call={call} />
						{word === undefined ? null : <Extra negative>{word}</Extra>}
					</Ticker.Item>
				</Ticker.Viewport>
				{press === undefined ? null : (
					<Ticker.End aria-hidden>
						<ChevronRightIcon />
					</Ticker.End>
				)}
			</Ticker.Line>
		</Ticker.Root>
	);
}
