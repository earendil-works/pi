// The chrome's own end items in a phone's title bar, for a page whose app doesn't place them itself. The account is a
// touch target of 48 px (Elanor's x-large size); it opens the person's own modal route, a history entry.

import type { PluginsStatus } from "@earendil-works/p4/v1/control";
import { PhoneBarAccount } from "./account.tsx";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";

/** The phone's own end items: the owner's Plugins chip (`chip`), the connection, the account. */
export function PhoneBarActions({ chip }: { readonly chip: PluginsStatus }) {
	return (
		<>
			{chip.kind === "none" ? null : <PluginsChip compact state={chip} />}
			<ConnectionStatus narrow />
			<PhoneBarAccount />
		</>
	);
}
