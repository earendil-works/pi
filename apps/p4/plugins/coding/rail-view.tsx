// The coding app's default `RailView` (target §20, "The rail"), the same on a desktop sidebar and in a phone's drawer.
// A plugin wanting another rail replaces this view (`componentOf(RailView, MyRail, { replaces: true })`).

import { Heading } from "@earendil-works/elanor-react";
import { AddIcon, AddThing, useMessages, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";
import { useNewSession } from "./start.tsx";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	// Whether the add sheet is open at the root.
	const [adding, setAdding] = useState(false);
	const newSession = useNewSession();
	// The root's facts: whether the reader may make anything there ("+ New").
	const root = model.source.useFacts(model.root);
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={model.root}>
			{model.offersAny(root.kind === "ready" ? root.value : undefined) ? (
				<div className={styles.top}>
					<button
						className={styles.plainRow}
						data-coding-new=""
						data-narrow={narrow ? "" : undefined}
						onClick={() => setAdding(true)}
						type="button"
					>
						<AddIcon />
						<span className={styles.name}>{t("new")}</span>
					</button>
				</div>
			) : null}
			{model.sections.map(({ id, title, section: Section }) => (
				<section className={styles.section} data-coding-section={id} key={id}>
					{title === undefined ? null : (
						<Heading className={styles.sectionTitle} level={3} size={6}>
							{text(title)}
						</Heading>
					)}
					<Section model={model} root={model.root} />
				</section>
			))}
			{adding ? (
				<AddThing
					instead={newSession}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					opens
					workspace={model.root}
				/>
			) : null}
		</nav>
	);
}
