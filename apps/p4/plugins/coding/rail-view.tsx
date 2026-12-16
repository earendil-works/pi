// The coding app's default `RailView` (target §20, "The rail"), the same on a desktop sidebar and in a phone's drawer.
// A plugin wanting another rail replaces this view (`componentOf(RailView, MyRail, { replaces: true })`).

import { Heading } from "@earendil-works/elanor-react";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import type { RailModel } from "./rail-model.ts";
import { RailNew } from "./rail-new.tsx";
import { RailSearch } from "./rail-search.tsx";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={model.root}>
			<RailSearch newAction={<RailNew model={model} />}>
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
			</RailSearch>
		</nav>
	);
}
