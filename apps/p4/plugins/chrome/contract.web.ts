// The chrome's web contract (`@earendil-works/p4/v1/web/chrome`, target §18): the components it offers others, as
// tokens; their implementations come with the chrome's web facet (`Components`). `AppSwitcher`: the app switcher (π,
// the way Home, and "<App> ▾"), the one the chrome draws in its bar, for an app that draws its own bar to place in it.
// `AppTiles`: the same apps as a grid of tiles, for a launcher (the home app) and an app's "can't show" screen
// (`AppCannotShow`). `TopBarSlot`: where the page's top view puts controls of its own into the top bar (on a phone, the
// View sheet's "This tab"). `ChromeMenu`: the chrome's statuses for an app that draws the page's top bar and account
// itself (`appView`'s `frame: "own"`). `Account`: the person and their account, for such an app to place.
// `PersonInitial`: a person as their initial in a circle, `Account`'s and wherever people show small (who is here).
// `ChromeVariant`: the switcher's and the account's compact form, for a collapsed sidebar.
// `PluginsPage`: the owner's Plugins page, for an app to host. `ChromeChoice` and `useChrome`: an app with `frame:
// "app"` says whether the chrome shows.

import { namedContext, plugin } from "@earendil-works/p4/v1/web";
import { type ReactNode, useContext, useLayoutEffect } from "react";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { Theme } from "./preferences.ts";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("pi.chrome");

/**
 * How an app's own bar draws the switcher and the account: whole (`"default"`), or their compact form in a collapsed
 * sidebar (`"compact"`), the same controls with less in them, so the focus and the tab order stay (Elanor's Sidebar).
 */
export type ChromeVariant = "default" | "compact";

/**
 * The app switcher of the page the chrome draws: π, a link Home, and the app drawing the page by its title with ▾
 * ("Coding ▾"; "Home ▾" at home), its menu Home and every listed app, in plugin order, each with its icon, the drawing
 * one ✓; a pick sets the app keeping the path. The chrome draws it in its bar for an app that doesn't draw its own
 * bar; an app that does (`frame: "own"`) places it itself (the coding app: its rail's head, on a phone its drawer's
 * top), where it draws only while the frame draws that bar: nothing while the app hides the chrome, nor outside the
 * frame. `variant` `"compact"` (a collapsed sidebar's): π over the drawing app's icon, the same link and the same
 * trigger of the menu, each named in a tooltip.
 */
export const AppSwitcher = chromeWeb.component<{ readonly variant?: ChromeVariant }>("app-switcher");

/**
 * The apps of the switcher of the page the chrome's frame draws as a grid of tiles (the home app's main area,
 * `AppCannotShow`'s ways on): the same apps in the same order, each a link to where its switcher entry goes, but for the
 * app drawing the page; nothing outside the chrome's frame.
 */
export const AppTiles = chromeWeb.component<Record<never, never>>("app-tiles");

/**
 * Controls of the page's top view for the top bar: shown in the phone's View sheet, "This tab", while it is open;
 * nothing on a desktop (a view shows them itself there).
 */
export const TopBarSlot = chromeWeb.component<{ readonly children: ReactNode }>("top-bar-slot");

/**
 * The chrome's statuses for an app's own bar (`frame: "own"`), at both widths: the connection while not connected and
 * the owner's Plugins chip (compact) while it has something to say. Nothing where the chrome draws its bar (an app
 * without `frame: "own"`, a page no app draws, the app's view failed).
 */
export const ChromeMenu = chromeWeb.component<Record<string, never>>("chrome-menu");

/**
 * The person signed in, for an app that places their account itself (`appView`'s `frame: "own"`; the coding app at
 * its rail's foot): their initial in a circle and their name, the whole its button. A press opens the account: on a
 * desktop its menu (their own page, Sign out), on a phone its sheet (also the connection and the owner's Plugins chip
 * when there is something to say; a history entry). Nothing while signed out. `variant` `"compact"`: the initial
 * alone, the same button named by the person's name, also in a tooltip (a collapsed sidebar's).
 */
export const Account = chromeWeb.component<{ readonly variant?: ChromeVariant }>("account");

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

/**
 * The frame's setter of what an app with `frame: "app"` said (`useChrome`): shown, hidden, or `undefined` once the app
 * that said it went; none outside the chrome's frame. The chrome's frame provides it; named, so every copy of this
 * contract reads the one the frame provides.
 */
export const ChromeChoice = namedContext<((visible: boolean | undefined) => void) | undefined>(
	chromeWeb.id("chrome-choice"),
	undefined,
);

/**
 * Says whether the chrome shows around the app drawing the page, while the calling component is mounted (an app
 * registered with `frame: "app"`; anywhere else it changes nothing). Called again with another value, the chrome
 * follows at once; unmounted, the frame forgets it (hidden again until the next app with the option says otherwise).
 */
export function useChrome(visible: boolean): void {
	const choose = useContext(ChromeChoice);
	useLayoutEffect(() => {
		choose?.(visible);
	}, [choose, visible]);
	useLayoutEffect(() => () => choose?.(undefined), [choose]);
}
