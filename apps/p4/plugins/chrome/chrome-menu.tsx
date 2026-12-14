// `ChromeMenu`: the chrome's statuses for an app that places the chrome's items itself (`appView`'s `frame: "own"`).
// The Plugins chip is in its compact form: the app's items are short of room. Where the frame says the app's items
// aren't drawn now (`OwnBar`), the menu draws nothing.

import { useContext } from "react";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import { OwnBar } from "./shown-page.ts";

/** The menu (see the file's head). */
export function ChromeMenuPart() {
	const own = useContext(OwnBar);
	if (own === undefined) return null;
	return (
		<>
			<ConnectionStatus narrow />
			{own.chip.kind === "none" ? null : <PluginsChip compact state={own.chip} />}
		</>
	);
}
