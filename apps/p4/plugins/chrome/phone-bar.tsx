// The phone's top bar (target §21 "The chrome", phone): the wordmark; where the page is as one button (the owner's
// name, Home at home, else "Workspaces" while it loads, is denied or is no workspace), which opens the places sheet
// (the crumbs and the app switcher); the View button, which opens the View sheet when it has something ("This tab" from
// a mounted `TopBarSlot`, "This workspace" when the page has a View menu); the owner's Plugins chip as its icon; the
// connection only while not connected, with its word; the account button, which opens the account sheet (the person's
// own page, an owner's Admin, Sign out). The place and the buttons are touch targets of 48 px (Elanor's x-large size).
// Phone Back is the browser's history: the sheets are entries of it (`useSheet`), nothing is kept besides. A View sheet
// asked for closes through `useSheet` when the page's view changes in place (an app uninstalled while it drew) or
// nothing is left to offer in it (no "This tab", no View menu), open or still opening, so no empty sheet or stranded
// entry stays.

import { Button, IconButton, Layout, TopNavigation } from "@earendil-works/elanor-react";
import { AppsIcon, KeyboardArrowDownIcon, PersonIcon, useMe, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";
import { ownerName } from "./breadcrumb.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet, PlacesSheet, ViewSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";
import type { BarProps } from "./top-bar.tsx";

/**
 * The phone's bar; `slot` says whether a `TopBarSlot` is mounted, `onSlot` takes the View sheet's "This tab", `view`
 * names the view the page shows (none while it shows none).
 */
export function PhoneBar(
	props: BarProps & {
		readonly slot: boolean;
		readonly onSlot: (element: HTMLElement | null) => void;
		/** What the page shows, as one text to compare: a view's id, or `app:` and an app's id (not a view id itself). */
		readonly shown: string | undefined;
	},
) {
	const { t } = useMessages(messages);
	const { page, home, crumbs, menu, chip } = props;
	const sheet = useSheet();
	const me = useMe();
	const place = (crumbs === undefined ? undefined : ownerName(crumbs)) ?? (home ? t("home") : t("workspaces"));
	// The View sheet is the view's it was asked for on: another shown in its place (an app uninstalled) closes it,
	// still opening (its entry pushed, the sheet not shown yet: `close` cancels that too) or open, so neither an empty
	// sheet nor its entry stays. Asked for until its sheet ends; a navigation ends it anyway.
	const askedOn = useRef<{ readonly shown: string | undefined } | undefined>(undefined);
	const { close } = sheet;
	// It closes too once it has nothing left to offer in place (the tab's last choice gone: its app uninstalled).
	const offers = props.slot || menu !== undefined;
	useEffect(() => {
		if (askedOn.current !== undefined && (askedOn.current.shown !== props.shown || !offers)) close();
	}, [props.shown, offers, close]);
	const openView = () => {
		askedOn.current = { shown: props.shown };
		sheet.open("view", {
			ended: () => {
				askedOn.current = undefined;
			},
		});
	};
	return (
		<>
			<Layout.Header data-top-bar="phone" render={<TopNavigation.Root className={styles.bar} />}>
				<TopNavigation.Identity className={styles.identity}>
					<span className={styles.wordmark} data-wordmark="">
						{t("wordmark")}
					</span>
					<Button
						className={styles.place}
						data-place=""
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
						onClick={() => sheet.open("places")}
					>
						<span className={styles.placeLabel}>{place}</span>
					</Button>
				</TopNavigation.Identity>
				<TopNavigation.Actions className={styles.actions}>
					{props.slot || menu !== undefined ? (
						<IconButton aria-label={t("view")} className={styles.touch} data-view-button="" onClick={openView}>
							<AppsIcon />
						</IconButton>
					) : null}
					{chip.kind === "none" ? null : <PluginsChip compact state={chip} />}
					<ConnectionStatus narrow />
					{me?.kind === "person" ? (
						<IconButton
							aria-label={t("account")}
							className={styles.touch}
							data-account-menu=""
							onClick={() => sheet.open("account")}
						>
							<PersonIcon />
						</IconButton>
					) : null}
				</TopNavigation.Actions>
			</Layout.Header>
			{sheet.isOpen("places") ? <PlacesSheet crumbs={crumbs} page={page} sheet={sheet} title={place} /> : null}
			{sheet.isOpen("view") ? <ViewSheet menu={menu} onSlot={props.onSlot} sheet={sheet} slot={props.slot} /> : null}
			{sheet.isOpen("account") ? <AccountSheet chip={chip} sheet={sheet} /> : null}
		</>
	);
}
