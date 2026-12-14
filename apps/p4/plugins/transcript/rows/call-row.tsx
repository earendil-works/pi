// One tool call's card, in an opened activity: the card its tool's plugin gives (`toolCard`), else the generic card
// (its words `cardWords`' generic ones, its detail the arguments and the result, `CallResult`: what the call gave back
// without Durable's diagnostics, a failure's error marked as one; a card's own detail may show it too), also for a
// missing plugin. Its fields live from the call's slot while it runs, settled from its result; it re-renders at the
// frames that change its own slot.

import { Text } from "@earendil-works/elanor-react";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { callFailed, callLabel, cardWords, shownOutput, toolCallOf } from "../cards.ts";
import { type CallStatus, type ToolCall, type ToolCard, ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef } from "../rows.ts";
import { CodeSection } from "../step-code.tsx";
import { useCallSlots, useCallStatus, useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/** `call`'s card. */
export function CallRow({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic card, until it loads.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return (
		<div className={styles.card} data-transcript-call={call.name} data-status={status}>
			<CardHead card={card} call={tool} />
			{card === undefined ? <GenericDetail call={tool} /> : <CardBody card={card} call={tool} />}
		</div>
	);
}

/** The card's line: its words (its card's `describe`, `running` while it runs, else the generic) and its status. */
function CardHead({ card, call }: { readonly card: ToolCard | undefined; readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const words = cardWords(callLabel(card, call), call, text);
	const failure = call.status === "error" ? card?.failure?.(call) : undefined;
	const status = statusKey(call.status);
	return (
		<Text className={styles.cardHead}>
			<span className={styles.cardWords}>{words}</span>
			<span className={styles.cardStatus}>
				{failure !== undefined ? text(failure) : status === undefined ? "" : t(status)}
			</span>
		</Text>
	);
}

/** A contributed card's result (and detail). */
function CardBody({ card, call }: { readonly card: ToolCard; readonly call: ToolCall }) {
	const { result: Result, detail: Detail } = card;
	const placement = card.hasResult?.(call) ?? (Result === undefined ? false : "after");
	return (
		<>
			{Result !== undefined && placement !== false ? <Result call={call} inline={placement === "inline"} /> : null}
			{Detail === undefined ? null : <Detail call={call} />}
		</>
	);
}

/** The generic detail: the arguments, then the result (`CallResult`). */
function GenericDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	// Written out once per arguments, not at every frame of a running call's output.
	const value = call.args.kind === "object" ? call.args.value : undefined;
	const text = call.args.kind === "object" ? undefined : call.args.text;
	const args = useMemo(
		() => (value === undefined ? { code: text ?? "" } : { code: JSON.stringify(value, null, 2), language: "json" }),
		[value, text],
	);
	return (
		<div className={styles.cardDetail}>
			<CodeSection label={t("arguments")} code={args} />
			<CallResult call={call} />
		</div>
	);
}

/**
 * A call's result as the generic detail shows it: what it gave back (`shownOutput`, none while empty), marked as an
 * error when it failed, and its images.
 */
export function CallResult({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const output = shownOutput(call);
	const failed = callFailed(call.status);
	return (
		<>
			{output === "" ? null : (
				<CodeSection label={failed ? t("error") : t("output")} code={{ code: output }} error={failed} />
			)}
			<Images images={call.images} />
		</>
	);
}

/** A status's word's key, none for a call done. */
function statusKey(
	status: CallStatus,
): "statusRunning" | "statusParked" | "statusError" | "statusInterrupted" | "statusCancelled" | undefined {
	switch (status) {
		case "pending":
		case "running":
			return "statusRunning";
		case "parked":
			return "statusParked";
		case "error":
			return "statusError";
		case "interrupted":
			return "statusInterrupted";
		case "cancelled":
			return "statusCancelled";
		case "done":
			return undefined;
	}
}
