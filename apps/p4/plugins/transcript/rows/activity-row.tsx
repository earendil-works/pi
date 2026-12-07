// A turn's run of tool calls as one row (the Ticker stand-in): the cards' summary words, whether a call still runs, how
// many failed; opened, its calls follow as rows of their own. It re-renders when a call starts or ends running, never
// for a call's output.

import { useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useSyncExternalStore } from "react";
import { activityWords, callStatus } from "../cards.ts";
import { ToolCards } from "../contract.web.ts";
import { messages } from "../messages.ts";
import type { CallRef } from "../rows.ts";
import { Ticker } from "../stand-ins/ticker.tsx";
import { useTranscript } from "../transcript-context.ts";

/** The activity row of `calls`, its key `rowKey`, open or not. */
export function ActivityRow(props: {
	readonly rowKey: string;
	readonly calls: readonly CallRef[];
	readonly open: boolean;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const cards = useRegistry(ToolCards);
	const { model, toggle } = useTranscript();
	const { calls } = props;
	const { live } = model;
	const subscribe = useCallback(
		(listener: () => void) => {
			const stops = [
				live.subscribe("busy", listener),
				...calls.map((call) => live.subscribe(`slot:${call.toolCall}`, listener)),
			];
			return () => {
				for (const stop of stops) stop();
			};
		},
		[live, calls],
	);
	// A number, so a frame that changes a slot's output but no status renders nothing.
	const running = useSyncExternalStore(subscribe, () => {
		const busy = live.get("busy");
		return calls.filter((call) => {
			const status = callStatus(call, live.get(`slot:${call.toolCall}`), busy);
			return status === "pending" || status === "running" || status === "parked";
		}).length;
	});
	const failed = calls.filter((call) => {
		const status = callStatus(call, undefined, true);
		return status === "error" || status === "interrupted";
	}).length;
	return (
		<Ticker
			words={activityWords(
				calls,
				cards,
				text,
				(count) => t("used", count),
				(parts) => t("joined", parts),
			)}
			running={running > 0}
			failures={failed === 0 ? undefined : t("failures", failed)}
			open={props.open}
			onOpen={(open) => toggle(props.rowKey, open)}
		/>
	);
}
