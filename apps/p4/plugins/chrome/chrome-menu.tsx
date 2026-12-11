// `ChromeMenu` (the token is the chrome's contract's, `/v1/web/chrome`): the chrome's statuses for an app that draws
// the page's top bar and the account itself (`appView`'s `frame: "own"`), at both widths: the connection while not
// connected and the owner's Plugins chip in its compact form (an app's own bar is short of room: a rail's head beside
// the switcher, a phone's header). The frame says whether an app draws its own bar now (`OwnBar`, with the Plugins
// chip's state); where it doesn't (an app under the chrome's bar, a page no app draws, the chrome hidden, the app's
// view failed) the menu draws nothing.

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
