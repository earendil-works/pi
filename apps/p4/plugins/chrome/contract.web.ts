// The chrome's web contract (`/v1/web`, target §18): the components it offers others, as tokens the base bundle
// carries; their implementations come with the chrome's web facet (`Components`). `AppSwitcher`: the app switcher (π,
// the way Home, and "<App> ▾"), the one the chrome draws in its bar, for an app that draws its own bar to place in it.
// `AppTiles`: the same apps as a grid of tiles, for a launcher (the home app) and an app's "can't show" screen
// (`AppCannotShow`). `TopBarSlot`: where the page's top view puts controls of its own into
// the top bar (on a phone, the View sheet's "This tab").
// `ChromeMenu`: the chrome's statuses and the account's way in for an app that draws its own bar (`appView`'s
// `bar: "own"`).
// `Account`: the person and their account, for an app that places it itself (`appView`'s `account: "own"`).
// `PersonInitial`: a person as their initial in a circle, `Account`'s and wherever people show small (who is here).
// `PluginsPage`: the owner's Plugins page, for an app to host.

import { type PageShown, plugin } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { Theme } from "./preferences.ts";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("pi.chrome");

/**
 * The app switcher of the page the chrome draws: π, a link Home, and the app drawing the page by its title with ▾
 * ("Coding ▾"; "Home ▾" at home), its menu Home and every listed app, in plugin order, each with its icon, the drawing
 * one ✓; a pick sets the app keeping the path. The chrome draws it in its bar for an app that doesn't draw its own
 * bar; an app that does (`bar: "own"`) places it itself (the coding app: its rail's head, on a phone its drawer's top),
 * where it draws only while the frame draws that bar: nothing while the app hides the chrome, nor outside the frame.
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
 * The chrome's statuses and the account's way in for an app's own bar (`bar: "own"`), at both widths: the connection
 * while not connected, the owner's Plugins chip (compact) while it has something to say, and unless the app places
 * `Account` itself the account: on a phone its icon opening the account sheet (a history entry: Back closes it), on a
 * desktop the account menu. Nothing where the chrome draws its bar (an app without `bar: "own"`, a page no app draws,
 * the app's view failed) nor while the app hides the chrome.
 */
export const ChromeMenu = chromeWeb.component<Record<string, never>>("chrome-menu");

/**
 * The person signed in, for an app that places their account itself (`appView`'s `account: "own"`; the coding app at
 * its rail's foot): their initial in a circle and their name, the whole its button. A press opens the account: on a
 * desktop its menu (their own page, Sign out), on a phone its sheet (also the connection and the owner's Plugins chip
 * when there is something to say; a history entry). Nothing while signed out.
 */
export const Account = chromeWeb.component<Record<string, never>>("account");

/**
 * A person drawn small: the first character of `name`, upper-cased, in a soft circle (`Account`'s; who is in a
 * session). Decorative: it carries no name for assistive technology, so whoever places it names the people.
 */
export const PersonInitial = chromeWeb.component<{ readonly name: string }>("person-initial");

/**
 * The owner's Plugins page (target §21, "Plugins"): its status, Apply, Restart needed, one row per plugin by title
 * (its state at the end only when it isn't simply running), each opening its sheet (where it is, what fails of it on
 * each host). Nothing for anyone but an owner. The coding app hosts it under its own header.
 */
export const PluginsPage = chromeWeb.component<{
	/** `"host"`: the host's header names the page; it draws only its status line over the rows. */
	readonly titled?: "host";
}>("plugins-page");
