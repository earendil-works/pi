// The coding app's default `RailView` (target §20, "The rail"): one header row, the app's title with the root place's
// name, the things switch (an icon button, pressed while the rail shows things) and "+" (the add sheet at the root, what
// it made opening in the app); then the sections the model gives, in order, a plugin's own under its title (the
// coding plugin's Places has none). The same on a desktop's sidebar and in a phone's drawer; on a phone every control
// is a 48 px target. A plugin wanting another rail replaces this view (`componentOf(RailView, MyRail, { replaces:
// true })`).

import { Heading, IconButton } from "@earendil-works/elanor-react";
import { NewButton, ShapesIcon, useMessages, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const narrow = useNarrowViewport();
	const touch = narrow ? styles.touch : undefined;
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={model.root}>
			<div className={styles.top}>
				<Heading className={styles.title} level={2} size={6}>
					<span>{t("app")}</span>
					{model.rootName === undefined ? null : <span className={styles.rootName}>{model.rootName}</span>}
				</Heading>
				<IconButton
					aria-label={t("showThings")}
					aria-pressed={model.showThings}
					className={touch}
					data-coding-things-switch=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => model.setShowThings(!model.showThings)}
				>
					<ShapesIcon />
				</IconButton>
				<NewButton look="icon" opens workspace={model.root} />
			</div>
			{model.sections.map(({ id, title, Section }) => (
				<section className={styles.section} data-coding-section={id} key={id}>
					{title === undefined ? null : (
						<Heading className={styles.sectionTitle} level={3} size={6}>
							{text(title)}
						</Heading>
					)}
					<Section model={model} root={model.root} />
				</section>
			))}
		</nav>
	);
}
