// `AppTiles` (the token is `/v1/web`'s, `contract.web.ts`): the app switcher's groups (`useSwitcherGroups`) as a grid
// of tiles, for a launcher (the home app's main area): every app the reader can reach in the switcher's order, an
// anchored app once per root (its title, named by the workspace it opens), the global apps by title (at home the one
// home resolves to left out, as the switcher does), each tile the app's icon and a link to where the switcher's entry
// goes. The app drawing the page has no tile either (a launcher doesn't launch itself). What it reaches off the path is
// the page hold's (`app-reach.tsx`), so it fetches nothing of its own.

import { Card, Grid, Text } from "@earendil-works/elanor-react";
import { followLink, type PageShown, useLinkHref, useMessageText } from "@earendil-works/p4/v1/web";
import type { MouseEvent } from "react";
import styles from "./app-tiles.module.css";
import { type SwitcherEntry, useSwitcherGroups } from "./switcher.ts";

/** The tiles of `page`'s switcher, but for the app drawing it. */
export function AppTilesPart({ page }: { readonly page: PageShown }) {
	const groups = useSwitcherGroups(page);
	const href = useLinkHref();
	const drawing = page.kind === "app" ? page.app.app : undefined;
	const entries = groups.flatMap((group) => group.entries).filter((entry) => entry.app.app !== drawing);
	return (
		<Grid.Root data-app-tiles="">
			{entries.map((entry) => (
				<Grid.Item key={entry.key} span={{ base: 6, xSmall: 4, small: 3, large: 2 }}>
					<Tile entry={entry} href={href(entry.path)} />
				</Grid.Item>
			))}
		</Grid.Root>
	);
}

/**
 * One tile: the app's icon and title, an anchored app's root by its workspace's name under it; a link at `href` (the
 * list's `useLinkHref()` of the entry's path).
 */
function Tile({ entry, href }: { readonly entry: SwitcherEntry; readonly href: string }) {
	const text = useMessageText();
	const { Icon } = entry.app;
	return (
		<Card
			data-app-tile={entry.app.app}
			data-app-tile-root={entry.kind === "root" ? entry.root.workspace : undefined}
			// biome-ignore lint/a11y/useAnchorContent: Elanor's Card renders its children (the icon, the title) inside it.
			render={<a href={href} onClick={(event: MouseEvent) => followLink(event, entry.path)} />}
		>
			<span aria-hidden className={styles.icon}>
				<Icon />
			</span>
			<Text className={styles.title} render={<span />}>
				{text(entry.app.title)}
			</Text>
			{entry.kind === "root" ? (
				<Text className={styles.root} render={<span />}>
					{entry.root.name}
				</Text>
			) : null}
		</Card>
	);
}
