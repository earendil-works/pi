// `ChromeMenu` (the token is the chrome's contract's, `/v1/web/chrome`): the chrome's statuses for an app that places
// the chrome's items itself (`appView`'s `frame: "own"`), at both widths: the connection while not connected and the
// owner's Plugins chip in its compact form (the app's items are short of room: beside the switcher, at a phone's bar's
// end). The frame says whether the app's items are drawn now (`OwnBar`, with the Plugins chip's state); where they
// aren't (an app under the chrome's own items, a page no app draws, the chrome hidden, the app's view failed) the menu
// draws nothing.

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
