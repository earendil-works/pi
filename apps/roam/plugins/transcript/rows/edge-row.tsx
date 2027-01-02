// The list's top edge (one height in every state) and a gap between held entries, which loads its entries once drawn
// near the reader (`list/near.ts`). A gap's failed load waits for Retry.

import { Button, Text } from "@earendil-works/elanor-react";
import { HistoryIcon, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useContext, useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { useNear } from "../list/near.ts";
import { RowsAbove } from "../list/rows-above.ts";
import { messages } from "../messages.ts";
import type { Gap } from "../rows.ts";
import { useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** The top edge. */
export function EdgeRow() {
	const { t } = useMessages(messages);
	const { model, feed, deferEarlier } = useTranscript();
	const { overlap } = useAction(feed);
	const held = useSyncExternalStore(model.subscribe, () => model.earlier());
	// Rows above the list's drawn ones: there is more, whatever the model holds.
	const waiting = useContext(RowsAbove);
	const earlier = waiting && held !== "failed" ? "more" : held;
	switch (earlier) {
		case "failed":
			return (
				<Failed
					text={t("earlierFailed")}
					onRetry={() => model.retryEarlier(overlap)}
					data={{ "data-transcript-edge": "failed" }}
				/>
			);
		case "start":
			return <Edge text={t("start")} value={earlier} />;
		case "loading":
			return <Edge text={t("loadingEarlier")} value={earlier} />;
		case "more":
			if (deferEarlier)
				return (
					<div className={styles.edge} data-transcript-edge="more">
						<LoadEarlier onClick={() => model.loadEarlier(overlap)} />
					</div>
				);
			// A flick can reach the edge before rows already here can be drawn above the reader.
			return <Edge text={t(waiting ? "loadingEarlier" : "earlier")} value={earlier} />;
	}
}

/**
 * The top edge of a conversation not held yet whose start is known (a new session's, its first message on its way): as
 * the held list's edge will say it.
 */
export function StartEdge() {
	const { t } = useMessages(messages);
	return <Edge text={t("start")} value="start" />;
}

/** Manual history loading, at the edge and in the steps view of an older run. */
export function LoadEarlier({ onClick }: { readonly onClick: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Button
			className={styles.history}
			data-transcript-load-earlier=""
			density="compact"
			hierarchy="tertiary"
			iconStart={<HistoryIcon />}
			onClick={onClick}
		>
			{t("loadEarlier")}
		</Button>
	);
}

/** The edge's words in one of its states. */
function Edge({ text, value }: { readonly text: string; readonly value: string }) {
	return (
		<Text className={styles.edge} data-transcript-edge={value}>
			{text}
		</Text>
	);
}

/** A gap: its entries load when it is drawn near the reader; a failed load says so, with Retry. */
export function GapRow({ gap }: { readonly gap: Gap }) {
	const { t } = useMessages(messages);
	const { model, feed, loadGapsManually } = useTranscript();
	const action = useAction(feed);
	const failed = useSyncExternalStore(model.subscribe, () => model.gapFailed(gap));
	const [element, setElement] = useState<HTMLElement | null>(null);
	const near = useNear(element);
	// The run of the language now (a language change loads nothing again); a gap's page loads beside a page or another
	// gap's (`overlap`).
	const run = useEffectEvent(action.overlap);
	useEffect(() => {
		if (!loadGapsManually && near) model.fillGap(gap, run);
	}, [model, gap, loadGapsManually, near]);
	if (failed)
		return (
			<Failed
				text={t("gapFailed")}
				onRetry={() => model.retryGap(gap, action.overlap)}
				data={{ "data-transcript-gap": "failed" }}
			/>
		);
	if (loadGapsManually)
		return (
			<div className={styles.edge} data-transcript-gap="">
				<Button
					density="compact"
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => model.fillGap(gap, action.overlap)}
				>
					{t(action.pending ? "loadingEarlier" : "gap")}
				</Button>
			</div>
		);
	return (
		<Text ref={setElement} className={styles.edge} data-transcript-gap="">
			{t("gap")}
		</Text>
	);
}

/** A load that failed, in the edge's one height: its words and Retry. */
function Failed(props: {
	readonly text: string;
	readonly onRetry: () => void;
	/** The row's test hook. */
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.edge} {...props.data}>
			<Text role="alert">{props.text}</Text>
			<Button data-transcript-retry="" density="compact" hierarchy="tertiary" onClick={props.onRetry}>
				{t("retry")}
			</Button>
		</div>
	);
}
