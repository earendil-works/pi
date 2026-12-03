// The list's top edge (one height in every state: earlier messages to load, loading, the conversation's start) and a
// gap between held entries, which loads its entries once drawn.

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useSyncExternalStore } from "react";
import { messages } from "../messages.ts";
import type { Gap } from "../rows.ts";
import { useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** The top edge. */
export function EdgeRow() {
	const { t } = useMessages(messages);
	const { model } = useTranscript();
	const earlier = useSyncExternalStore(model.subscribe.bind(model), () => model.earlier());
	return (
		<Text className={styles.edge} data-transcript-edge={earlier}>
			{earlier === "start" ? t("start") : earlier === "loading" ? t("loadingEarlier") : t("earlier")}
		</Text>
	);
}

/** A gap: its entries load when it is drawn. */
export function GapRow({ gap }: { readonly gap: Gap }) {
	const { t } = useMessages(messages);
	const { model } = useTranscript();
	useEffect(() => model.fillGap(gap), [model, gap]);
	return (
		<Text className={styles.edge} data-transcript-gap="">
			{t("gap")}
		</Text>
	);
}
