// Code mode's card's detail (ERNDL-1278; target §18, "Tool cards"): how many calls the script made and how many
// failed, the script, and each nested call in order, described by its own tool's card (`describe`, then its
// `CallInput` and `CallDetail`), the generic words for a tool without one.

import { CodeSnippet, Text } from "@earendil-works/elanor-react";
import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { cardWords } from "./cards.ts";
import { type NestedCall, type ToolCall, ToolCards } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rows/rows.module.css";

/** The script's detail: its calls' count and failures, its source, its nested calls. */
export function ScriptDetail({ call }: { readonly call: ToolCall }) {
	const { t } = useMessages(messages);
	const calls = call.calls ?? [];
	const failed = calls.filter((nested) => nested.status === "error").length;
	const code = call.args.kind === "object" ? call.args.value.code : undefined;
	return (
		<div className={styles.cardDetail} data-transcript-script="">
			<Text className={styles.cardCaption} data-transcript-script-calls="">
				{t("scriptCalls", calls.length, failed)}
			</Text>
			{typeof code === "string" ? (
				<>
					<Text className={styles.cardCaption}>{t("script")}</Text>
					<CodeSnippet>{code}</CodeSnippet>
				</>
			) : null}
			{calls.map((nested) => (
				<Nested call={nested} key={nested.id} />
			))}
		</div>
	);
}

/** A nested call: its tool's card's words and parts, else the generic words. */
function Nested({ call }: { readonly call: NestedCall }) {
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const card = cards?.get(call.name)?.value.card;
	const label = card?.describe?.(call).label;
	const words = cardWords(label, call, text);
	const { CallInput, CallDetail } = card ?? {};
	return (
		<div data-status={call.status} data-transcript-nested={call.name}>
			<Text className={styles.cardHead}>
				<span className={styles.cardWords}>{words}</span>
			</Text>
			{CallInput === undefined ? null : <CallInput call={call} />}
			{CallDetail === undefined ? null : <CallDetail call={call} />}
		</div>
	);
}
