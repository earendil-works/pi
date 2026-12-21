// A `standalone` tool's call as a row of its own, outside its run (target §18, "Tool cards"): once done, its card's
// `Item` alone (an item card saying what happened: the thing shown, the terminal, the forward, the plugin, the server);
// while it runs, failed, or without an `Item`, the call's line as the steps view shows it (`CallLine`), opening its step.
// It re-renders at the frames that change its own slot.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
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
	const Item = card?.item;
	return (
		<div className={styles.card} data-transcript-call={call.name} data-status={status}>
			{Item !== undefined && status === "done" ? (
				<Item call={tool} />
			) : (
				<CallLine
					card={card}
					call={tool}
					failure={status === "error" ? card?.failure?.(tool) : undefined}
					step={call.toolCall}
				/>
			)}
		</div>
	);
}
