// The chrome's own end items in a desktop's title bar (target §21 "The chrome"): the statuses and the account, the same
// for every app. The bar names nothing itself: where the page is, the app's own rail says.

import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import { BarAccount } from "./account.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";

/** The desktop's own end items: the owner's Plugins chip (`chip`), the connection while not connected, the account. */
export function TopBarActions({ chip }: { readonly chip: PluginsStatus }) {
	return (
		<>
			{chip.kind === "none" ? null : <PluginsChip compact={false} state={chip} />}
			<ConnectionStatus />
			<BarAccount />
		</>
	);
}
