// A script's call of a `standalone` tool as a row of its own, right after the script (target §18, "Tool cards"): the
// tool's card's `CallDetail`, else its words, in a card's frame. Settled, from the script's result's list (`nested`);
// while the script runs, from its live nested slots (`live-nested`), re-rendering at the frames that change them.

import { Text } from "@earendil-works/elanor-react";
import { useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { callStatus, cardWords, liveNested, toolCallOf } from "../cards.ts";
import { type NestedCall, ToolCards } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useLiveSlice, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** Settled script `call`'s call `toolCall`. */
export function NestedRow({ call, toolCall }: { readonly call: CallRef; readonly toolCall: string }) {
	const { session } = useTranscript();
	// One nested call while the script's result and the session stay: its card's memos keyed on it hold.
	const nested = useMemo(
		() =>
			toolCallOf(call, undefined, undefined, callStatus(call, undefined, false), session).calls?.find(
				(each) => each.toolCall === toolCall,
			),
		[call, session, toolCall],
	);
	return nested === undefined ? null : <NestedCard call={nested} />;
}

/** Running script `parent`'s call `toolCall`, from its live slot. */
export function LiveNestedRow({ parent, toolCall }: { readonly parent: string; readonly toolCall: string }) {
	const { session } = useTranscript();
	const slot = useLiveSlice(`nested:${parent}`)?.find((each) => each.callId === toolCall);
	// One nested call per slot: the live store keeps an unchanged slot's object.
	const nested = useMemo(() => (slot === undefined ? undefined : liveNested(slot, { session })), [slot, session]);
	return nested === undefined ? null : <NestedCard call={nested} />;
}

/** The call's card: its tool's `CallDetail`, else its words. */
function NestedCard({ call }: { readonly call: NestedCall }) {
	const text = useMessageText();
	const card = useRegistry(ToolCards)?.get(call.name)?.value.card;
	const Detail = card?.CallDetail;
	return (
		<div className={styles.card} data-status={call.status} data-transcript-shown={call.name}>
			{Detail === undefined ? (
				<Text className={styles.cardHead}>
					<span className={styles.cardWords}>{cardWords(card?.describe?.(call).label, call, text)}</span>
				</Text>
			) : (
				<Detail call={call} />
			)}
		</div>
	);
}
