// The coding app's own items in the menu of a session's tab (`TabMenuActions`), as the rail's rows have them: Share…,
// then Settings, before the plugins' items. On Chat they are the session's, on a thing's tab the thing's. Share opens in
// the sheet the rail opens (`ManageDialog`), Settings in the session's Settings tab, both over or beside the conversation,
// which stays. An item is asked while a menu draws and can read no hold, so the session's area, which draws the tabs and
// holds who may share what they show, hands over with each tab what it offers: what a tab shows is one object while it
// stays. A tab no area offered anything for (a side view, which is nothing to share or set; another app's) has neither.

import { PersonAddIcon, SettingsIcon } from "@earendil-works/pi-roam/v1/web";
import type { TabMenuAction, TabShows } from "@earendil-works/pi-roam/v1/web/layout";
import { messages } from "./messages.ts";
import { codingPlugin } from "./plugin.ts";

/** What a tab offers: what opens its Share (none: the reader may not share it) and its Settings. */
export type TabOffers = { readonly share: (() => void) | undefined; readonly settings: () => void };

const offers = new WeakMap<TabShows, TabOffers>();

/** `shows`, its tab's menu offering `offered`. */
export function offering(shows: TabShows, offered: TabOffers): TabShows {
	offers.set(shows, offered);
	return shows;
}

/** The items: before every plugin's, whose orders start higher. */
export const TAB_ITEMS: readonly TabMenuAction[] = [
	{
		id: codingPlugin.id("tab-share"),
		title: messages.message("share"),
		order: 1,
		icon: PersonAddIcon,
		appliesTo: (tab) => offers.get(tab)?.share !== undefined,
		run: async (tab) => afterMenu(offers.get(tab)?.share),
	},
	{
		id: codingPlugin.id("tab-settings"),
		title: messages.message("settings"),
		order: 2,
		icon: SettingsIcon,
		appliesTo: (tab) => offers.has(tab),
		run: async (tab) => afterMenu(offers.get(tab)?.settings),
	},
];

/** Runs `open` once the menu, on a phone its sheet, closed (it does as `run` answers): never one sheet on another. */
function afterMenu(open: (() => void) | undefined): void {
	if (open !== undefined) setTimeout(open);
}
