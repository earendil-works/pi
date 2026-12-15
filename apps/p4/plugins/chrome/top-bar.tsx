// The chrome's own end items in a desktop's title bar (target §21 "The chrome").
// The bar names only the app and what the page puts in it: where the page is, the app's own rail says.

import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { AccountMenu } from "./account-menu.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";

/** The desktop's own end items: the owner's Plugins chip (`chip`), the connection, the command menu's button, the account. */
export function TopBarActions({ chip }: { readonly chip: PluginsStatus }) {
	return (
		<>
			{chip.kind === "none" ? null : <PluginsChip compact={false} state={chip} />}
			<ConnectionStatus narrow={false} />
			<CommandMenuButton />
			<AccountMenu />
		</>
	);
}
