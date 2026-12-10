// The desktop's top bar (target §21 "The chrome"), Elanor's `Layout.Header` with `TopNavigation`: the app switcher
// (`AppSwitcher`: π Home and "<App> ▾") on the left; the owner's Plugins chip, the connection and the account menu on
// the right (no account menu while an app places the account itself: `useOwnAccount`). The bar names only the app:
// what the page shows says itself in the main area (an app's header, a view's title row), and where it is, the app's
// own rail.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { AccountMenu } from "./account-menu.tsx";
import { AppSwitcherPart } from "./app-switcher.tsx";
import type { ChipState } from "./chip-state.ts";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import { useOwnAccount } from "./shown-page.ts";
import styles from "./top-bar.module.css";

/** The desktop's bar, with the owner's Plugins chip (`chip`). */
export function TopBar({ chip }: { readonly chip: ChipState }) {
	const ownAccount = useOwnAccount();
	return (
		<Layout.Header data-top-bar="desktop" render={<TopNavigation.Root className={styles.bar} />}>
			<TopNavigation.Identity className={styles.identity}>
				<AppSwitcherPart />
			</TopNavigation.Identity>
			<TopNavigation.Actions className={`${styles.actions} ${styles.boundedActions}`}>
				{chip.kind === "none" ? null : <PluginsChip compact={false} state={chip} />}
				<ConnectionStatus narrow={false} />
				{ownAccount ? null : <AccountMenu />}
			</TopNavigation.Actions>
		</Layout.Header>
	);
}
