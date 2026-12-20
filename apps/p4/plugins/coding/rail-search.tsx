// Search at the title bar's end (`SearchItem`) opens the command menu, with the same contributions as the keyboard
// shortcut.

import { SearchIcon } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import { SearchItem } from "./contract.web.ts";

/** Search in ⋯'s menu while folded: its icon, its button's name and press. */
const SEARCH_ENTRY = { icon: SearchIcon };

/**
 * Search at the title bar's end, sized and spaced as every bar control (the chrome's). The button token renders
 * nothing when no plugin provides it.
 */
export function SearchTitleBarItem() {
	return (
		<TitleBarItem id={SearchItem} menu={SEARCH_ENTRY} place="end">
			<CommandMenuButton />
		</TitleBarItem>
	);
}
