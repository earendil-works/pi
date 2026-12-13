// A call as a row of its own (detail 4): its step's line, as the steps view shows it, on a Ticker of one item: its
// icon and words (in the present tense and breathing while it runs), a failure's word after a middle dot. Inside a
// session area it is a button that shows the call in the steps view, opened; elsewhere it only shows.

import { Ticker } from "@earendil-works/elanor-react";
import { ChevronRightIcon, useRegistry } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useMemo } from "react";
import { CallIcon, CallWords, Extra, useFailureWord } from "../call-words.tsx";
import { callFailed, cardCallOf, toolCallOf } from "../cards.ts";
import { StepsPane, ToolCards, useSessionSide } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useShownRun } from "../steps-shown.ts";
import { useCallStatus, useLiveSlice, useTranscript } from "../transcript-context.ts";

/** `call`'s line. */
export function StepRow({ call }: { readonly call: CallRef }) {
	const { session, conversation } = useTranscript();
	const side = useSessionSide();
	const slot = useLiveSlice(`slot:${call.toolCall}`);
	const nested = useLiveSlice(`nested:${call.toolCall}`);
	const status = useCallStatus(call);
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic words.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const cardCall = useMemo(() => cardCallOf(call, status, session), [call, status, session]);
	const running = status === "pending" || status === "running";
	const failed = callFailed(status);
	const failure = useFailureWord(
		status,
		status === "error" ? card?.failure?.(toolCallOf(call, slot, nested, status, session)) : undefined,
	);
	const [showing] = useShownRun(session);
	// The steps view names the run by the step pressed; it finds the run holding it.
	const open = showing?.conversation === conversation && showing.run === call.toolCall;
	const press =
		side === undefined
			? undefined
			: () => side.open(StepsPane, { conversation, run: call.toolCall, step: call.toolCall });
	return (
		<Ticker.Root active={running} live={false}>
			<Ticker.Line
				data-transcript-step-row={call.name}
				data-status={status}
				render={
					press === undefined
						? undefined
						: (line) => <button {...line} {...PANE_OPENS} type="button" aria-expanded={open} onClick={press} />
				}
			>
				<Ticker.Viewport>
					<Ticker.Item value={call.toolCall} semantic={failed ? "negative" : "neutral"}>
						<CallIcon card={card} call={cardCall} />
						<CallWords card={card} call={cardCall} />
						{failure === undefined ? null : <Extra negative>{failure}</Extra>}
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
