// The phone's top bar (target §21 "The chrome", phone): the wordmark; where the page is as one button (the owner's
// name, Home at home, else "Workspaces" while it loads, is denied or is no workspace), which opens the places sheet
// (the crumbs and the switcher); the View button, which opens the View sheet when it has something ("This tab" from a
// mounted `TopBarSlot`, "This workspace" when the page has a View menu); the owner's Plugins chip as its icon; the
// connection only while not connected, with its word; the account button, which opens the account sheet (the person's
// own page, Sign out). The place and the buttons are touch targets of 48 px (Elanor's x-large size). Phone Back is the
// browser's history: the sheets are entries of it (`useSheet`), nothing is kept besides.

import { Button, IconButton, Layout, TopNavigation } from "@earendil-works/elanor-react";
import { AppsIcon, KeyboardArrowDownIcon, PersonIcon, useMe, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { ownerName } from "./breadcrumb.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet, PlacesSheet, ViewSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";
import type { BarProps } from "./top-bar.tsx";

/** The phone's bar; `slot` says whether a `TopBarSlot` is mounted, `onSlot` takes the View sheet's "This tab". */
export function PhoneBar(
	props: BarProps & { readonly slot: boolean; readonly onSlot: (element: HTMLElement | null) => void },
) {
	const { t } = useMessages(messages);
	const { home, crumbs, menu, chip } = props;
	const sheet = useSheet();
	const me = useMe();
	const place = (crumbs === undefined ? undefined : ownerName(crumbs)) ?? (home ? t("home") : t("workspaces"));
	return (
		<>
			<Layout.Header data-top-bar="phone" render={<TopNavigation.Root className={styles.bar} />}>
				<TopNavigation.Identity className={styles.identity}>
					<span className={styles.wordmark}>{t("wordmark")}</span>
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
						<IconButton
							aria-label={t("view")}
							className={styles.touch}
							data-view-button=""
							onClick={() => sheet.open("view")}
						>
							<AppsIcon />
						</IconButton>
					) : null}
					{chip.kind === "none" ? null : <PluginsChip narrow state={chip} />}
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
			{sheet.isOpen("places") ? <PlacesSheet crumbs={crumbs} sheet={sheet} title={place} /> : null}
			{sheet.isOpen("view") ? <ViewSheet menu={menu} onSlot={props.onSlot} sheet={sheet} slot={props.slot} /> : null}
			{sheet.isOpen("account") ? <AccountSheet sheet={sheet} /> : null}
		</>
	);
}
