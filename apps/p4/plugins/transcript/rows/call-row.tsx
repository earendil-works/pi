// A `standalone` tool's call as a row of its own, outside its run (target §18, "Tool cards"): the call's line as the
// steps view shows it (`CallLine`), and below it what the call made, its card's `Result` (an item card: the thing
// shown, the forward opened). Its input and output are its step's, in the steps view the line opens. It re-renders at
// the frames that change its own slot.

import { useRegistry } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { toolCallOf } from "../cards.ts";
import { ToolCards } from "../contract.web.ts";
import type { CallRef } from "../rows.ts";
import { useCallSlots, useCallStatus, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";
import { CallLine } from "./step-row.tsx";

/** `call`'s row. */
export function CallRow({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const cards = useRegistry(ToolCards);
	// A call known only by its result has no arguments its tool's card could read: its line only, until it loads.
	const card = call.kind === "call" ? cards?.get(call.name)?.value.card : undefined;
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	const Result = card?.result;
	const shown = Result !== undefined && (card?.hasResult?.(tool) ?? true);
	return (
		<div className={styles.card} data-transcript-call={call.name} data-status={status}>
			<CallLine
				card={card}
				call={tool}
				failure={status === "error" ? card?.failure?.(tool) : undefined}
				step={call.toolCall}
			/>
			{shown ? <Result call={tool} inline /> : null}
		</div>
	);
}
