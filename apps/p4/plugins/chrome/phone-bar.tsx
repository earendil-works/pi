// The phone's top bar (target §21 "The chrome", phone), for a page no app with its own bar draws (Home, an app under
// the chrome's bar, a page no app draws): the app switcher (`AppSwitcher`: π Home and "<App> ▾"); the View button,
// which opens the View sheet while the page's top view put controls into `TopBarSlot` ("This tab"); the owner's Plugins
// chip as its icon; the connection only while not connected, with its word; the account button, which opens the
// account sheet (the person's own page, an owner's Admin, Sign out). The buttons are touch targets of 48 px (Elanor's
// x-large size). Phone Back is the browser's history: the sheets are entries of it (`useSheet`), nothing is kept
// besides. A View sheet asked for closes through `useSheet` when the page's view changes in place (an app uninstalled
// while it drew) or nothing is left to offer in it (no "This tab"), open or still opening, so no empty sheet or
// stranded entry stays.

import { IconButton, Layout, TopNavigation } from "@earendil-works/elanor-react";
import { AppsIcon, PersonIcon, useMe, useMessages, useSheet } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";
import { AppSwitcherPart } from "./app-switcher.tsx";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { messages } from "./messages.ts";
import { AccountSheet, ViewSheet } from "./page-sheets.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import styles from "./top-bar.module.css";

/**
 * The phone's bar: the owner's Plugins chip (`chip`); `slot` says whether a `TopBarSlot` is mounted, `onSlot` takes
 * the View sheet's "This tab", `shown` names the view the page shows (none while it shows none).
 */
export function PhoneBar(props: {
	readonly chip: ChipState;
	readonly slot: boolean;
	readonly onSlot: (element: HTMLElement | null) => void;
	/** What the page shows, as one text to compare: a view's id, or `app:` and an app's id (not a view id itself). */
	readonly shown: string | undefined;
}) {
	const { t } = useMessages(messages);
	const { chip, slot } = props;
	const sheet = useSheet();
	const me = useMe();
	// The View sheet is the view's it was asked for on: another shown in its place (an app uninstalled) closes it,
	// still opening (its entry pushed, the sheet not shown yet: `close` cancels that too) or open, so neither an empty
	// sheet nor its entry stays. Asked for until its sheet ends; a navigation ends it anyway.
	const askedOn = useRef<{ readonly shown: string | undefined } | undefined>(undefined);
	const { close } = sheet;
	// It closes too once it has nothing left to offer (the tab's slot gone: its view unmounted).
	useEffect(() => {
		if (askedOn.current !== undefined && (askedOn.current.shown !== props.shown || !slot)) close();
	}, [props.shown, slot, close]);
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
					<AppSwitcherPart />
				</TopNavigation.Identity>
				<TopNavigation.Actions className={styles.actions}>
					{slot ? (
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
			{sheet.isOpen("view") ? <ViewSheet onSlot={props.onSlot} sheet={sheet} /> : null}
			{sheet.isOpen("account") ? <AccountSheet chip={chip} sheet={sheet} /> : null}
		</>
	);
}
