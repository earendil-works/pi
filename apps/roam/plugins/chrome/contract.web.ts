// The chrome's web contract (`@earendil-works/pi-roam/v1/web/chrome`, target §18): the components it offers others, its
// Plugins app (its id, so another plugin links to it), the person's own modal route (its id and its piece's shape, so
// another plugin links to one of its sections), the host's sign-in and title bar policies, and the window's top row
// an app shares (`useTitleRow`: its free space, the regions taken in it). The components are tokens; their
// implementations come with the chrome's web facet (`Components`), as the modal route's does (`modalRouteView`).

import { plugin, type RouteShape } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, type ReactNode, useContext, useLayoutEffect } from "react";
import { ChromeChoice, SharedPhoneBar } from "./chrome-choice.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";
export { Theme } from "./preferences.ts";
export { rememberedTheme } from "./remembered-theme.ts";
export { type DeviceWay, isPhoneWay, useDeviceWay } from "./this-device.ts";
export { freeWithin, type RowSpan, type TitleRow, useTitleRow, useTitleRowRegion, widestFree } from "./title-row.ts";

/** The plugin's names on the page: its component tokens, its modal route. */
const chromeWeb = plugin("pi.chrome");

/**
 * The person's own modal route (target §10, §21 "Modal routes"): their profile, their preferences, their sign-ins and
 * Sign out, over whatever page shows (`?modal=pi.chrome.me[/<section>]`); the account opens it.
 */
export const MeModalRoute = chromeWeb.modalRoute("me");

/**
 * Whether the page's host keeps its sign-in (the macOS and Windows apps, the Radius shell: the host bridge contributes
 * `true`): it signs the page in again whenever it shows signed out, so signing out would only sign in anew, and the
 * chrome offers no Sign out of this page. True once any contribution is; none: a browser tab, Sign out offered.
 */
export const HostKeepsSignIn = chromeWeb.registry<boolean, boolean>("host-keeps-sign-in", { version: 1 });

/** The physical left edge in CSS pixels of the host's separate phone rail slot, or null without one. */
export const HostPhoneRail = chromeWeb.registry<number | null, number | null>("host-phone-rail", { version: 1 });

/** An app's controls in the shared phone bar: its rail button and an optional row in the menu on the right. */
export type PhoneNavigation = {
	readonly rail: ReactNode;
	readonly row: ReactNode;
	/** The menu announces this label and shows a dot while the row needs attention. */
	readonly notice: string | undefined;
};

/** Whether the shared phone bar can show the app's navigation in place of its usual controls. */
export function useSharedPhoneBar(): boolean {
	return useContext(SharedPhoneBar) !== undefined;
}

/** Give the shared phone bar the drawing app's controls until unmount. No effect outside a shared bar. */
export function usePhoneNavigation({ rail, row, notice }: PhoneNavigation): void {
	const show = useContext(SharedPhoneBar);
	useLayoutEffect(() => {
		show?.({ rail, row, notice });
	}, [show, rail, row, notice]);
	useLayoutEffect(() => () => show?.(undefined), [show]);
}

/**
 * Whether the host requires the desktop title bar above the app even when the app asks to share its row. The host
 * bridge contributes `true` for macOS and Windows, not the Radius shell. True once any contribution is.
 */
export const HostNeedsSeparateBar = chromeWeb.registry<boolean, boolean>("host-needs-separate-bar", { version: 1 });

/**
 * A section of the person's own modal route: their profile (their name, role and groups), their preferences (every
 * `preferenceView`'s control, by group), signing in another device (a one-time link), their sign-ins, or a section a
 * plugin adds under "Your preferences" (`preferenceSection`), by its name.
 */
export type MeSection =
	| { readonly kind: "profile" }
	| { readonly kind: "preferences" }
	| { readonly kind: "another-device" }
	| { readonly kind: "sign-ins" }
	| { readonly kind: "section"; readonly name: string };

/**
 * Where the person's own modal route is: its start (a phone's list of sections, a desktop's first section) or a
 * section.
 */
export type MeRoute = { readonly kind: "start" } | MeSection;

/**
 * The section that puts Pi on the device the person holds, on its home screen or as an app (`useDeviceWay`: whether
 * there is one). Named as a plugin's section is, so `MeSection` has no new kind, and by a name no plugin's would have by
 * accident: one that has it all the same keeps its section.
 */
export const ThisDeviceSection = { kind: "section", name: "pi-this-device" } as const satisfies MeSection;

/** The modal route's own sections by their one segment, in the order it lists them. */
const OWN: readonly Exclude<MeSection["kind"], "section">[] = ["profile", "preferences", "another-device", "sign-ins"];

/** A plugin's section's name: kebab case, as every short name. */
const SECTION_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/**
 * The piece of the person's own modal route: none at its start, else its section's segment: one of its own sections'
 * alone, or a plugin's section's name followed by that section's own segments (`inner`).
 */
export const meRoute: RouteShape<MeRoute> = {
	parse: (segments) => {
		const [segment, ...rest] = segments;
		if (segment === undefined) return { value: { kind: "start" }, inner: [] };
		// A segment read back from the address (a trust boundary): one of the own sections', alone, or a section's
		// name.
		const kind = OWN.find((each) => each === segment);
		if (kind !== undefined) return rest.length > 0 ? undefined : { value: { kind }, inner: [] };
		return SECTION_NAME.test(segment) ? { value: { kind: "section", name: segment }, inner: rest } : undefined;
	},
	format: (value) => (value.kind === "start" ? [] : value.kind === "section" ? [value.name] : [value.kind]),
};

/**
 * One control for the window's title bar, rendered where it is declared (it keeps its context), shown at the bar's
 * start, before the title and the chrome's statuses and account. The bar shows its items in tree order; when they
 * don't fit, it folds them into ⋯ from the end, the deepest and last declared first, its content shown in ⋯'s popover
 * (a sheet on a phone). One control per item: the item is what folds; several controls share one only when they must
 * stay together, and fold as one. `id` names it for a `TitleBarView` replacement, which may place it elsewhere or leave
 * it out (`<plugin>.<name>`: the coding app's ☰ is `pi.coding.rail-open`). Only the page's top view fills the bar:
 * inside a hosted view (a pane's view) it renders nothing; with no bar (a whole-page view, the chrome hidden) neither.
 */
export const TitleBarItem = chromeWeb.component<{ readonly id?: string; readonly children: ReactNode }>(
	"title-bar-item",
);

/**
 * One `TitleBarItem` as the bar's view gets it: its `id` (`undefined`: none given) and `node`, which shows the item's
 * content where it is rendered (the item keeps its own context, rendered where it is declared). Each entry shows in
 * one place: in the built-in row (`TitleBarViewProps.items`) or wherever a replacement renders its `node`.
 */
export type TitleBarEntry = { readonly id: string | undefined; readonly node: ReactNode };

/**
 * What the window's title bar shows, its view's model: its `form` (a phone's; a desktop's own row; `"row"`, a desktop's
 * bar over the top row an app shares), the page's `items` in the order they mounted (the built-in row shows them in
 * tree order, folding into ⋯ what doesn't fit), `title` (the place the page's `TitleBarTitle` shows in: placed, or left
 * out for no title), and the chrome's own end pieces: `plugins` (the owner's Plugins chip, `null` for no status or no
 * owner), `connection` (the page's connection, empty while connected) and `account` (the person's account; in a phone
 * bar shared with the host, the menu of Home, Profile and the app's row); and at its start `home`, the Pi mark, a link to
 * Home (`null` where the app draws its own way there: an app sharing the top row or the phone bar, the coding app's
 * rail; and in a host, the Radius shell or the macOS and Windows apps, which draws its own Home button). `BuiltIn` is
 * the built-in view: a replacement may render it with a model of its own (items left out or placed elsewhere, a piece
 * dropped).
 */
export type TitleBarViewProps = {
	readonly form: "desktop" | "phone" | "row";
	readonly items: readonly TitleBarEntry[];
	readonly title: ReactNode;
	readonly plugins: ReactNode;
	readonly connection: ReactNode;
	readonly account: ReactNode;
	readonly home: ReactNode;
	readonly BuiltIn: ComponentType<TitleBarViewProps>;
};

/**
 * The window's title bar over its model, desktop and phone: the built-in draws the items with ⋯ at its start, the title
 * after them and the end pieces at its end (in the row form it places itself over the app's top and marks its slots as
 * the chrome's region, `useTitleRowRegion`). A replacement draws what it wants of the model, or renders `BuiltIn` with
 * a changed model.
 */
export const TitleBarView = chromeWeb.component<TitleBarViewProps>("title-bar-view");

/**
 * What the page shows, named in the title bar after its items: its `icon` and its `title` (a heading) centred on the
 * bar; any content (a link to another place, a control). The title never makes an item fold. Only a standalone phone
 * shows the `subtitle`: `subtitle / title` on one line, omitting the subtitle and slash at 11rem or less of room and
 * the heading below 4rem. Other separate bars drop the icon below 8rem and hide the whole title below 4rem. A shared
 * desktop row takes its content's width up to eight large control heights (20rem)
 * and truncates without either width cutoff. The shared phone bar omits the title. The latest mounted shows; with none mounted
 * the bar has no title. Not inside a hosted view, as `TitleBarItem`.
 */
export const TitleBarTitle = chromeWeb.component<{
	readonly title: ReactNode;
	readonly subtitle?: ReactNode;
	readonly icon?: ReactNode;
}>("title-bar-title");

/**
 * Every listed app of the page the chrome's frame draws, as a list (the home app's main area, `AppCannotShow`'s ways
 * on): in plugin order, each row a link to the shown place in that app with Launch at its end, but for the app drawing
 * the page; a search above it past six apps; nothing outside the chrome's frame.
 */
export const AppTiles = chromeWeb.component<Record<never, never>>("app-tiles");

/**
 * The first character of `name`, upper-cased, in a soft circle. Small for the phone bar, medium by default
 * (who is in a session), large for home's welcome. Decorative: whoever places it names the person.
 */
export const PersonInitial = chromeWeb.component<{
	readonly name: string;
	readonly size?: "small" | "medium" | "large";
}>("person-initial");

/**
 * The owner's Plugins app (target §21, "Plugins"): the chrome's own, unlisted (no Switch app, tile or Opens with
 * offers it), reached by the Plugins chip, Pi's Settings, the command menu and the corner button; its page the status,
 * Apply, Restart needed and one row per plugin. Nothing for anyone but an owner.
 */
export const PluginsApp = chromeWeb.app("plugins");

/**
 * Says whether the chrome shows around the app drawing the page, while the calling component is mounted (an app
 * registered with `chrome: "app"`; anywhere else it changes nothing). Called again with another value, the chrome
 * follows at once; unmounted, the frame forgets it (hidden again until the next app with the option says otherwise).
 */
export function useChrome(visible: boolean): void {
	const choose = useContext(ChromeChoice);
	useLayoutEffect(() => {
		choose?.(visible);
	}, [choose, visible]);
	useLayoutEffect(() => () => choose?.(undefined), [choose]);
}
