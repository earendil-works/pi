// The coding app's default `RailView` (target §20, "The rail"), the same on a desktop sidebar and in a phone's drawer.
// A plugin wanting another rail replaces this view (`componentOf(RailView, MyRail, { replaces: true })`).

import { Heading, Stack } from "@earendil-works/elanor-react";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";
import { RailNew } from "./rail-new.tsx";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { root, sections } = model;
	const header: ReactNode[] = [];
	const body: ReactNode[] = [];
	for (const { part, slot, title, component: Section } of sections) {
		if (slot === "header") {
			header.push(<Section key={part} model={model} root={root} />);
			continue;
		}
		body.push(
			<section className={styles.section} data-coding-section={part} key={part}>
				{title === undefined ? null : (
					<Heading className={styles.sectionTitle} level={3} size={6}>
						{text(title)}
					</Heading>
				)}
				<Section model={model} root={root} />
			</section>,
		);
	}
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
			<Stack align="stretch" className={styles.head} gap="medium">
				<Stack
					align="center"
					className={`${styles.controls} ${styles.actions}`}
					data-coding-rail-actions=""
					direction="row"
					gap="small"
					wrap="wrap"
				>
					{header}
				</Stack>
				<RailNew model={model} />
			</Stack>
			<Stack align="stretch" data-coding-browse="" gap="small">
				{body}
			</Stack>
		</nav>
	);
}
