// The chrome's web contract (`/v1/web`, target §18): the components it offers others, as tokens the base bundle
// carries; their implementations come with the chrome's web facet (`Components`). `AppSwitcher`: the app switcher (π,
// the way Home, and "<App> ▾"), the one the chrome draws in its bar, for an app that draws a phone's bar itself to
// place at the top of its drawer. `AppTiles`: the same apps as a grid of tiles, for a launcher (the home app) and an
// app's "can't show" screen (`AppCannotShow`). `TopBarSlot`: where the page's top view puts controls of its own into
// the top bar (on a phone, the View sheet's "This tab"; Super Admin's focused tab's View | Settings and View ▾).
// `ChromeMenu`: the account's way in for an app that draws a phone's one bar itself (`appView`'s `phoneBar: "own"`).
// `PluginsPage`: the owner's Plugins page, for an app to host.

import { type PageShown, plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("p4.chrome");

/**
 * The app switcher of the page the chrome draws: π, a link Home, and the app drawing the page by its title with ▾
 * ("Coding ▾"; "Home ▾" at home), its menu Home and every listed app, in plugin order, each with its icon, the drawing
 * one ✓; a pick sets the app keeping the path. The chrome draws it in its bar on a desktop, and on a phone for an app
 * that doesn't draw its own bar; an app that does (`phoneBar: "own"`) places it at the top of its drawer. Nothing
 * outside the chrome's frame.
 */
export const AppSwitcher = chromeWeb.component<Record<string, never>>("app-switcher");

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
 * The account's way in from an app's own phone bar (`phoneBar: "own"`): the account icon, the connection beside it
 * while not connected and the owner's Plugins chip, opening the account sheet (a history entry: Back closes it).
 * Nothing where the chrome draws its own bar (a desktop, another app).
 */
export const ChromeMenu = chromeWeb.component<Record<string, never>>("chrome-menu");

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
