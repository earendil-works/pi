// A script's call of a `standalone` tool as a row of its own, right after the script (target §18, "Tool cards"): the
// call's card's `Item` alone once done (an item card saying what happened), else (running, failed, no `Item`) its line
// as the steps view shows it (`CallLine`, opening the script's step). While the script runs it re-renders at the
// frames that change its live nested slots.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { callStatus, liveNested, toolCallOf } from "../cards.ts";
import { type NestedCall, ToolCards } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useLiveSelection, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";
import { CallLine } from "./step-row.tsx";

/** Settled script `call`'s call `toolCall`. */
export function NestedRow({ call, toolCall }: { readonly call: CallRef; readonly toolCall: string }) {
	const { session } = useTranscript();
	const nested = useMemo(
		() =>
			toolCallOf(call, undefined, undefined, callStatus(call, undefined, false), session).calls?.find(
				(each) => each.toolCall === toolCall,
			),
		[call, session, toolCall],
	);
	return nested === undefined ? null : <NestedCard call={nested} script={call.toolCall} />;
}

/** Running script `parent`'s call `toolCall`, from its live slot. */
export function LiveNestedRow({ parent, toolCall }: { readonly parent: string; readonly toolCall: string }) {
	const { session } = useTranscript();
	// Its own slot of its script's: the live store keeps an unchanged slot's object, so a sibling's output renders
	// nothing here.
	const slot = useLiveSelection(`nested:${parent}`, (slots) => slots?.find((each) => each.callId === toolCall));
	const nested = useMemo(() => (slot === undefined ? undefined : liveNested(slot, { session })), [slot, session]);
	return nested === undefined ? null : <NestedCard call={nested} script={parent} />;
}

/** The call's `Item` once done, else its line; `script`, its script's call. */
function NestedCard({ call, script }: { readonly call: NestedCall; readonly script: string }) {
	const card = useRegistry(ToolCards)?.get(call.name)?.value.card;
	const Item = card?.item;
	return (
		<div className={styles.card} data-status={call.status} data-transcript-shown={call.name}>
			{Item !== undefined && call.status === "done" ? (
				<Item call={call} />
			) : (
				<CallLine card={card} call={call} failure={undefined} step={script} />
			)}
		</div>
	);
}
