// The chrome's own trailing items in a desktop's title bar (target §21 "The chrome"; the bar is `title-bar.tsx`, its
// leading item the app switcher): the owner's Plugins chip, the connection and the account menu, at the bar's end. The
// bar names only the app and what the page puts in it: where the page is, the app's own rail says.

import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import { AccountMenu } from "./account-menu.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";

/** The desktop's own trailing items, with the owner's Plugins chip (`chip`). */
export function TopBarActions({ chip }: { readonly chip: PluginsStatus }) {
	return (
		<>
			{chip.kind === "none" ? null : <PluginsChip compact={false} state={chip} />}
			<ConnectionStatus narrow={false} />
			<AccountMenu />
		</>
	);
}
