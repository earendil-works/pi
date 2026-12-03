// One tool call's card, in an opened activity: the card its tool's plugin gives (`toolCard`), else the generic card
// (the tool's name and its first short string argument; detail: the arguments and the output), also for a missing
// plugin. Its fields live from the call's slot while it runs, settled from its result; it re-renders at the frames
// that change its own slot.

import { CodeSnippet, Text } from "@earendil-works/elanor-react";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { callStatus, cardCallOf, toolCallOf } from "../cards.ts";
import { type CallStatus, type CardCall, type ToolCall, type ToolCard, ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef } from "../rows.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/** A short string argument the generic card names a call by: at most this long. */
const SHORT = 120;

/** `call`'s card. */
export function CallRow({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const slot = useLiveSlice(`slot:${call.id}`);
	const nested = useLiveSlice(`nested:${call.id}`);
	const busy = useLiveSlice("busy");
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: the generic card, until it loads.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const status = callStatus(call, slot, busy);
	const tool = toolCallOf(call, slot, nested, status, session);
	return (
		<div className={styles.card} data-transcript-call={call.name} data-status={status}>
			<CardHead card={card} call={cardCallOf(call, status, session)} />
			{card === undefined ? <GenericDetail call={tool} /> : <CardBody card={card} call={tool} />}
		</div>
	);
}

/** The card's line: its words (its card's `describe`, `running` while it runs, else the generic) and its status. */
function CardHead({ card, call }: { readonly card: ToolCard | undefined; readonly call: CardCall }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const running = call.status === "running" || call.status === "pending";
	const label = running ? card?.running?.(call) : card?.describe?.(call).label;
	const words = label === undefined ? genericWords(call) : [text(label.verb), label.object].filter(Boolean).join(" ");
	const failure = call.status === "error" ? card?.failure?.(call) : undefined;
	const status = statusKey(call.status);
	return (
		<Text className={styles.cardHead}>
			<span className={styles.cardWords}>{words}</span>
			<span className={styles.cardStatus}>{failure ?? (status === undefined ? "" : t(status))}</span>
		</Text>
	);
}

/** A contributed card's result (and detail). */
function CardBody({ card, call }: { readonly card: ToolCard; readonly call: ToolCall }) {
	const { Result, Detail } = card;
	const placement = card.hasResult?.(call) ?? (Result === undefined ? false : "after");
	return (
		<>
			{Result !== undefined && placement !== false ? <Result call={call} inline={placement === "inline"} /> : null}
			{Detail === undefined ? null : <Detail call={call} />}
		</>
	);
}

/** The generic detail: the arguments and the output, and the result's images. */
function GenericDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const args = call.args.kind === "object" ? JSON.stringify(call.args.value, null, 2) : call.args.text;
	return (
		<div className={styles.cardDetail}>
			<Text className={styles.cardCaption}>{t("arguments")}</Text>
			<CodeSnippet>{args}</CodeSnippet>
			{call.output === "" ? null : (
				<>
					<Text className={styles.cardCaption}>{t("output")}</Text>
					<CodeSnippet>{call.output}</CodeSnippet>
				</>
			)}
			<Images images={call.images} />
		</div>
	);
}

/** The generic card's words: the tool's name and its first short string argument. */
function genericWords(call: CardCall): string {
	if (call.args.kind === "cut") return call.name;
	const first = Object.values(call.args.value).find(
		(value): value is string => typeof value === "string" && value.length <= SHORT,
	);
	return first === undefined ? call.name : `${call.name} ${first}`;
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
