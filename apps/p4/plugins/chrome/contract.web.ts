// The chrome's web contract (`/v1/web`, target §18): the components it offers others, as tokens the base bundle
// carries; their implementations come with the chrome's web facet (`Components`). `WorkspaceSwitcher`: the app
// switcher (Home and every app), for an app's own bar. `AppTiles`: the same apps as a grid of tiles, for a launcher
// (the home app) and an app's "can't show" screen (`AppCannotShow`). `TopBarSlot`: where the page's top view
// puts controls of its own into the top bar (on a phone, the View sheet's "This tab"; Super Admin's focused tab's View
// | Settings and View ▾). `ChromeMenu`: the chrome's way in for an app that draws a phone's one bar itself
// (`appView`'s `phoneBar: "own"`).

import { type PageShown, plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("p4.chrome");

/**
 * The app switcher of `page` (what `usePageView()` answers): Home and every app, in plugin order, named by its title;
 * a pick sets the app keeping the path. Its trigger names the app drawing the page, else where it is.
 */
export const WorkspaceSwitcher = chromeWeb.component<{ readonly page: PageShown }>("workspace-switcher");

/**
 * The apps of `page`'s switcher as a grid of tiles (the home app's main area, `AppCannotShow`'s ways on): the same apps
 * in the same order, each a link to where its switcher entry goes, but for the app drawing the page.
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
