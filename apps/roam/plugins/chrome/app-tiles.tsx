// `AppTiles`: the page's apps (`switcher.ts`) as a list, in their order, for a launcher and for `AppCannotShow`'s ways
// on, each row a link with Launch; past `SEARCHED` apps a search sits above it. The app drawing the page has no row (a
// launcher doesn't launch itself). It draws the page the chrome's frame draws (`ShownPage`), so while the next address
// loads a kept app's rows keep its path. Everything it reads is a page-wide hold, so it fetches nothing of its own.

import { Card, Stack, Text } from "@earendil-works/elanor-react";
import { matchesWords } from "@earendil-works/pi-roam/v1";
import {
	Apps,
	ChevronRightIcon,
	SearchField,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import type { PageShown } from "@earendil-works/pi-roam/v1/web/kit";
import { useContext, useState } from "react";
import styles from "./app-tiles.module.css";
import { messages } from "./messages.ts";
import { ShownPage } from "./shown-page.ts";
import { type SwitcherEntry, useSwitcherEntries } from "./switcher.ts";

/** The list of the apps of the page the frame draws (see the file's head). */
export function AppTilesPart() {
	const page = useContext(ShownPage);
	return page === undefined ? null : <Tiles page={page} />;
}

/** More apps than this, and a search shows above the list. */
const SEARCHED = 6;

/** The list of `page`'s apps, but for the app drawing it, filtered by the search. */
function Tiles({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const drawing = page.kind === "app" ? page.app.id : undefined;
	const entries = useSwitcherEntries(page, useRegistry(Apps)).filter((entry) => entry.app.id !== drawing);
	const [query, setQuery] = useState("");
	const shown = entries.filter((entry) => matchesWords(text(entry.app.title), query));
	return (
		<Stack align="stretch" data-app-tiles="" gap="small">
			{entries.length > SEARCHED ? (
				<SearchField autoFocus={false} onChange={setQuery} placeholder={t("searchApps")} value={query} />
			) : null}
			{shown.map((entry) => (
				<Tile entry={entry} key={entry.app.id} />
			))}
		</Stack>
	);
}

/** One row: the app's icon, its title and Launch; the whole a link at its entry's `href`. */
function Tile({ entry }: { readonly entry: SwitcherEntry }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { icon: Icon } = entry.app;
	return (
		<Card
			className={styles.tile}
			data-app-tile={entry.app.id}
			// biome-ignore lint/a11y/useAnchorContent: Elanor's Card renders its children (the icon, the title) inside it.
			render={<a href={entry.href} />}
		>
			<span aria-hidden className={styles.icon}>
				<Icon />
			</span>
			<Text className={styles.title} render={<span />}>
				{text(entry.app.title)}
			</Text>
			<span aria-hidden className={styles.launch}>
				{t("launch")}
				<ChevronRightIcon />
			</span>
		</Card>
	);
}
