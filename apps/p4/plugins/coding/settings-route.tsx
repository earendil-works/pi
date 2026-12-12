// The ⚙ inside the coding app (target §20): always the Settings of what the main area shows, in the app, shown
// pressed while there (the header's gear, `MainHeader`). A place's or a session's opens its Settings face in the main
// area, a thing's (one with a view of its own) its Settings face there: both the app's piece `~settings` (a history
// entry: Back returns); pressed again, the main area's own screen in place. A thing whose only face is Settings shows
// it pressed and inert. The app provides how (`SettingsRoute`), so every screen of the main area draws the same gear.
// Every Settings face the app draws offers only Opens with and Inherit things of its Manage rows (`CODING_MANAGE`):
// Move, Archive and Delete are the rail's ⋯ and the Here sheets' already.

import type { SettingsManage } from "@earendil-works/p4/v1/web";
import { createContext } from "react";

/** The Manage rows the app's Settings faces offer (`Settings`' `manage`): the rest are its rail's and sheets'. */
export const CODING_MANAGE: readonly SettingsManage[] = ["opensWith", "inheritThings"];

/**
 * The Settings face of the main area's focus (a place's, a session's, a thing's): whether it shows (`shown`), opening
 * it, and closing it (the main area's screen in place).
 */
export const SettingsRoute = createContext<{
	readonly shown: boolean;
	readonly open: () => void;
	readonly close: () => void;
}>({ shown: false, open: () => {}, close: () => {} });
