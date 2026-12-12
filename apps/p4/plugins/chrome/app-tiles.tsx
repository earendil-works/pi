// `AppTiles` (the token is the chrome's contract's, `/v1/web/chrome`): the app switcher's entries
// (`useSwitcherEntries`) as a grid of tiles, for a launcher (the home app's main area) and for `AppCannotShow`'s ways
// on: every app in the switcher's order, each tile the app's icon and title and a link to where the switcher's entry
// goes (its `href` the owner's `useLinkHref()` of it, as the switcher's: under the host's link base in a frame that
// gives one). The app drawing the page has no tile (a launcher doesn't launch itself). It draws the page the chrome's
// frame draws (`ShownPage`: while the next address loads, the page still drawn, so a kept app's tiles keep its path);
// nothing outside it. Everything it reads is a page-wide hold, so it fetches nothing of its own.

import { Card, Grid, Text } from "@earendil-works/elanor-react";
import { type PageShown, useLinkHref, useMessageText } from "@earendil-works/p4/v1/web";
import { useContext } from "react";
import styles from "./app-tiles.module.css";
import { ShownPage } from "./shown-page.ts";
import { type SwitcherEntry, useSwitcherEntries } from "./switcher.ts";

/** The tiles of the switcher of the page the frame draws (see the file's head). */
export function AppTilesPart() {
	const page = useContext(ShownPage);
	return page === undefined ? null : <Tiles page={page} />;
}

/** The tiles of `page`'s switcher, but for the app drawing it. */
function Tiles({ page }: { readonly page: PageShown }) {
	const href = useLinkHref();
	const drawing = page.kind === "app" ? page.app.app : undefined;
	const entries = useSwitcherEntries(page).filter((entry) => entry.app.app !== drawing);
	return (
		<Grid.Root data-app-tiles="">
			{entries.map((entry) => (
				<Grid.Item key={entry.app.app} span={{ base: 6, xSmall: 4, small: 3, large: 2 }}>
					<Tile entry={entry} href={href(entry.path)} />
				</Grid.Item>
			))}
		</Grid.Root>
	);
}

/** One tile: the app's icon and title; a link at `href` (the list's `useLinkHref()` of the entry's path). */
function Tile({ entry, href }: { readonly entry: SwitcherEntry; readonly href: string }) {
	const text = useMessageText();
	const { Icon } = entry.app;
	return (
		<Card
			data-app-tile={entry.app.app}
			// biome-ignore lint/a11y/useAnchorContent: Elanor's Card renders its children (the icon, the title) inside it.
			render={<a href={href} />}
		>
			<span aria-hidden className={styles.icon}>
				<Icon />
			</span>
			<Text className={styles.title} render={<span />}>
				{text(entry.app.title)}
			</Text>
		</Card>
	);
}
