// `ChromeMenu`: the chrome's statuses for an app that places the chrome's items itself (`appView`'s `frame: "own"`).
// Wherever the app declares it, it shows at the title bar's end, where the chrome's own statuses go, and never folds:
// "Offline" stays in sight. The Plugins chip is in its compact form: the app's items are short of room. On a desktop the
// command menu's button follows them (on a phone the app places it where its navigation is). Where the frame
// says the app's items aren't drawn now (`OwnBar`), the menu draws nothing.

import { createPortal, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { useContext } from "react";
import { ConnectionStatus } from "./connection.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import { OwnBar } from "./shown-page.ts";
import { useTitleBar } from "./title-bar.tsx";

/** The menu (see the file's head). */
export function ChromeMenuPart() {
	const own = useContext(OwnBar);
	const end = useTitleBar().targets.end;
	const narrow = useNarrowViewport();
	if (own === undefined || end === null) return null;
	return createPortal(
		<>
			<ConnectionStatus narrow />
			{own.chip.kind === "none" ? null : <PluginsChip compact state={own.chip} />}
			{/* A phone's bar keeps its room for the screen's title: there the app places the menu's button itself. */}
			{narrow ? null : <CommandMenuButton />}
		</>,
		end,
	);
}
