// The chrome's web contract (`@earendil-works/p4/v1/web/chrome`, target §18): the components it offers others.
// They are tokens; their implementations come with the chrome's web facet (`Components`).

import { plugin } from "@earendil-works/p4/v1/web";
import { type ReactNode, useContext, useLayoutEffect } from "react";
import { ChromeChoice } from "./chrome-choice.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";
export { Theme } from "./preferences.ts";
export { rememberedTheme } from "./remembered-theme.ts";

/** The plugin's names on the page: its component tokens. */
const chromeWeb = plugin("pi.chrome");

/**
 * One control for the window's title bar, rendered where it is declared (it keeps its context), shown in the bar after
 * the title. The bar shows its items in tree order; when they don't fit, it folds them into ⋯ from the end, the
 * deepest and last declared first, its content shown in ⋯'s popover (a sheet on a phone). One control per item: the
 * item is what folds; several controls share one only when they must stay together, and fold as one. An app that
 * places the chrome's items itself (`frame: "own"`): its first item leads the bar where the chrome's start items go,
 * never folded. Only the page's top view fills the bar: inside a hosted view (a pane's view) it renders nothing; with
 * no bar (a whole-page view, the chrome hidden) neither.
 */
export const TitleBarItem = chromeWeb.component<{ readonly children: ReactNode }>("title-bar-item");

/**
 * What the page shows, named in the title bar after the chrome's start items: its `icon`, its `title` (a heading) and a
 * `subtitle` beside it (under it on a phone), any content (a link to another place, `SettingsPath`, a control). The
 * latest mounted shows. Not inside a hosted view, as `TitleBarItem`.
 */
export const TitleBarTitle = chromeWeb.component<{
	readonly title: ReactNode;
	readonly subtitle?: ReactNode;
	readonly icon?: ReactNode;
}>("title-bar-title");

/**
 * How an app draws the account it places: whole (`"default"`), or its compact form in a collapsed sidebar
 * (`"compact"`), the same control with less in it, so the focus and the tab order stay (Elanor's Sidebar).
 */
export type ChromeVariant = "default" | "compact";

/**
 * The app switcher of the page the chrome draws: π, a link Home, and the app drawing the page by its title with ▾
 * ("Coding ▾"; "Home ▾" at home), its menu Home and every listed app, in plugin order, each with its icon, the drawing
 * one ✓; a pick sets the app keeping the path. The chrome puts it at its title bar's start; an app that places the
 * chrome's items itself (`frame: "own"`) places it (the coding app: in its first `TitleBarItem`, on a phone the
 * drawer's head), where it draws only while the app's own items are drawn: nothing while the app hides the chrome,
 * after its view failed, nor outside the frame.
 */
export const AppSwitcher = chromeWeb.component<Record<never, never>>("app-switcher");

/**
 * The apps of the switcher of the page the chrome's frame draws as a list (the home app's main area, `AppCannotShow`'s
 * ways on): the same apps in the switcher's order, each row a link to where its switcher entry goes with Launch at its
 * end, but for the app drawing the page; a search above it past six apps; nothing outside the chrome's frame.
 */
export const AppTiles = chromeWeb.component<Record<never, never>>("app-tiles");

/**
 * The chrome's statuses for an app that places the chrome's items itself (`frame: "own"`), at both widths, wherever it
 * is declared: shown at the title bar's end, where the chrome's own go, never folded; the connection while not
 * connected and the owner's Plugins chip (compact) while it has something to say. Nothing where the chrome puts its own
 * items in the bar (an app without `frame: "own"`, a page no app draws, the app's view failed).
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
 * session); `size` `"large"` a bigger circle (home's welcome). Decorative: it carries no name for assistive technology,
 * so whoever places it names the people.
 */
export const PersonInitial = chromeWeb.component<{ readonly name: string; readonly size?: "medium" | "large" }>(
	"person-initial",
);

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
