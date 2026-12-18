// The coding app's default `RailView` (target §20, "The rail"), the same on a desktop sidebar and in a phone's drawer.
// A plugin wanting another rail replaces this view (`componentOf(RailView, MyRail, { replaces: true })`).

import { Heading } from "@earendil-works/elanor-react";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { CodingRailSection } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";
import { InboxSection } from "./rail-inbox.tsx";
import type { RailModel } from "./rail-model.ts";
import { RailSearch } from "./rail-search.tsx";
import { PlacesSection } from "./rail-sections.tsx";

/** The rail over `model` (see the file's head). */
export function RailViewImpl({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { root, sections } = model;
	// Only this view nests Inbox in Places. A replacement rail gets both sections independently.
	const places = sections.find((entry) => entry.section === PlacesSection);
	const inbox = places && sections.find((entry) => entry.section === InboxSection);
	const draw = (
		{ id, title, section: Section }: CodingRailSection,
		content = <Section model={model} root={root} />,
	) => (
		<section className={styles.section} data-coding-section={id} key={id}>
			{title === undefined ? null : (
				<Heading className={styles.sectionTitle} level={3} size={6}>
					{text(title)}
				</Heading>
			)}
			{content}
		</section>
	);
	return (
		<nav aria-label={t("rail")} className={styles.rail} data-coding-rail={root}>
			<RailSearch model={model}>
				{sections.map((entry) => {
					if (entry === inbox) return null;
					if (entry === places && inbox)
						return draw(entry, <PlacesSection beforeArchive={draw(inbox)} model={model} root={root} />);
					return draw(entry);
				})}
			</RailSearch>
		</nav>
	);
}
