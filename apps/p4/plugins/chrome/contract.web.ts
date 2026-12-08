// The chrome's web contract (`/v1/web`, target §18): the components it offers others, as tokens the base bundle
// carries; their implementations come with the chrome's web facet (`Components`). `WorkspaceSwitcher`: the app
// switcher (Home and every app the reader can reach), for an app's own bar. `AppTiles`: the same apps as a grid of
// tiles, for a launcher (the home app). `TopBarSlot`: where the page's top view
// puts controls of its own into the top bar (on a phone, the View sheet's "This tab"; Super Admin's focused tab's View
// | Settings and View ▾). `ChromeMenu`: the chrome's way in for an app that draws a phone's one bar itself
// (`appView`'s `phoneBar: "own"`). `PluginsPage`: the owner's Plugins page, for an app to host.

import { type PageShown, plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("p4.chrome");

/**
 * The app switcher of `page` (what `usePageView()` answers): Home and every app the reader can reach, those on the
 * page's path first, grouped by app; a pick sets the app keeping the path. Its trigger names the app drawing the
 * page, else where it is.
 */
export const WorkspaceSwitcher = chromeWeb.component<{ readonly page: PageShown }>("workspace-switcher");

/**
 * The apps of `page`'s switcher as a grid of tiles (the home app's main area): the same apps in the same order, each a
 * link to where its switcher entry goes, but for the app drawing the page.
 */
export const AppTiles = chromeWeb.component<{ readonly page: PageShown }>("app-tiles");

/**
 * Controls of the page's top view for the top bar: shown in the phone's View sheet, "This tab", while it is open;
 * nothing on a desktop (a view shows them itself there).
 */
export const TopBarSlot = chromeWeb.component<{ readonly children: ReactNode }>("top-bar-slot");

/**
 * The chrome's menu in an app's own phone bar (`phoneBar: "own"`): the places sheet (the app switcher, the way up, the
 * View menu's choices, the account's entries). Without children one icon, with the connection beside it while not
 * connected and the owner's Plugins chip; with children those as a button with ▾. Where the chrome draws its own bar
 * (a desktop, another app) the children alone, or nothing. Its sheet is a history entry: Back closes it.
 */
export const ChromeMenu = chromeWeb.component<{ readonly children?: ReactNode }>("chrome-menu");

/**
 * The owner's Plugins page (target §21, "Plugins"): its status, Apply, Restart needed, one row per plugin by title
 * (its state at the end only when it isn't simply running), each opening its sheet (where it is, what fails of it on
 * each host). Nothing for anyone but an owner. The coding app hosts it under its own header; Super Admin's Plugins tab
 * shows it too.
 */
export const PluginsPage = chromeWeb.component<{
	/** `"host"`: the host's header names the page; it draws only its status line over the rows. */
	readonly titled?: "host";
}>("plugins-page");
