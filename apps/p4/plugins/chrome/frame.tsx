// The page's frame, the chrome's `PageRoot` (target §21 "The chrome"): what the page shows comes from the page host,
// asked once (`usePageView`), so the frame knows the view's area before the view renders; `PageView` renders it. Above
// it the window's one title bar (`title-bar.tsx`), the same at both widths, which the page fills with items
// (`TitleBarItem`, `TitleBarTitle`); for a whole-page view (`area: "page"`) no bar, only the corner button no view can
// hide. The chrome puts its own items in the bar (the switcher; the statuses and the account, by the viewport's form),
// but for an app that places them itself (`frame: "own"`): it places the chrome's `AppSwitcher` (which draws the page
// the frame gives it, `ShownPage`), `ChromeMenu` (the statuses, `OwnBar`) and `Account`, drawn only while the app's
// items are, and its main area reaches the window's edges below the bar (no padding, `data-bar`); when its view fails
// (`ViewBoundary`), the chrome puts its own items back, the account among them, so the way Home stays with the app's
// own controls gone. An app that decides on the chrome (`frame: "app"`) gets the whole page without it until it says,
// with `useChrome`, that the chrome shows (`ChromeChoice`). A page no app draws gets its title row above its view
// (`TargetTitle`), the two in one `ThingTitleScope`, so a thing's Settings face's Rename row starts the title's edit.
// While the next address loads the frame draws what the page still draws (`useDrawnPage`, the base's rule: the page
// drawn last, an app only while its plugin registers it), its bar with it, and gives `PageView` (and its parts,
// `ShownPage`) that page. The view keeps one place in the tree whatever the frame shows around it, so it keeps its
// state. The document stays at the window's height and the main area below the bar scrolls (frame.module.css): its
// position is kept per history entry, and it takes the focus where the page arrives with nothing focused
// (`entry-scroll.ts`). `/me` and an unknown path are the chrome's own; home without an app says there is nothing yet.
// The page's holds (`pageHold`) render here, outside every view, for the page's life.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import {
	Components,
	PageView,
	useMessages,
	useNarrowViewport,
	usePageView,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { PageHolds, type PageShown, useDrawnPage, useRoute } from "@earendil-works/p4/v1/web/kit";
import { ThingTitleScope, useThingTitleScope } from "@earendil-works/p4/v1/web/things";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppSwitcherPart } from "./app-switcher.tsx";
import { ChromeChoice } from "./chrome-choice.ts";
import { DesktopCorner, PhoneCorner } from "./corner-button.tsx";
import { useEntryScroll } from "./entry-scroll.ts";
import styles from "./frame.module.css";
import { HoldBoundary } from "./hold-boundary.tsx";
import { MePage } from "./me-page.tsx";
import { messages } from "./messages.ts";
import { PhoneBarActions } from "./phone-bar.tsx";
import { usePluginsChip } from "./plugins-chip.tsx";
import { OwnBar, ShownPage } from "./shown-page.ts";
import { TargetTitle } from "./target-title.tsx";
import { TitleBar, TitleBarProvider } from "./title-bar.tsx";
import { TopBarActions } from "./top-bar.tsx";
import { SlotProvider, useSlotFilled } from "./top-bar-slot.tsx";
import { ViewBoundary } from "./view-boundary.tsx";

/** The frame: the page's holds, the slot for the top view's controls, the chrome and the view. */
export function Frame() {
	const holds = useRegistry(PageHolds) ?? [];
	const [slot, setSlot] = useState<HTMLElement | null>(null);
	// The document as wide as the window, however narrow (frame.module.css's `.document`). Kept when the frame goes: at
	// an apply of the chrome the main area's position is taken after this frame's effects end, and a wider document
	// would rewrap the content first (the frame mounted next puts its own on); with the chrome gone, so is its style
	// sheet.
	useLayoutEffect(() => document.documentElement.classList.add(styles.document), []);
	return (
		<SlotProvider target={slot}>
			{holds.map(({ key, plugin, component }) => (
				<HoldBoundary Hold={component} key={key} plugin={plugin} />
			))}
			<TitleBarProvider>
				<Chrome onSlot={setSlot} />
			</TitleBarProvider>
		</SlotProvider>
	);
}

/** The chrome around the page's view. */
function Chrome({ onSlot }: { readonly onSlot: (element: HTMLElement | null) => void }) {
	const { t } = useMessages(messages);
	const next = usePageView();
	const page = useDrawnPage(next);
	const narrow = useNarrowViewport();
	const chip = usePluginsChip();
	const slot = useSlotFilled();
	const route = useRoute();
	const components = useRegistry(Components);
	const main = useRef<HTMLElement>(null);
	// What an app deciding on the chrome said last: none until it says (hidden), forgotten when it goes. While the
	// first address loads, nothing is known of what draws it: no chrome yet either, so an app keeping a reader in never
	// shows it for a moment (a later address keeps the page drawn before it, chrome and all, until it is decided).
	const [said, setSaid] = useState<boolean | undefined>(undefined);
	// Whether a page was decided yet: only the first address's load draws no chrome. A later one keeps it, also once
	// nothing is left to draw meanwhile (the app drawn before was removed), so what the bar holds (an open account
	// sheet) stays.
	const [decided, setDecided] = useState(false);
	if (!decided && page.kind !== "loading") setDecided(true);
	const bare =
		(page.kind === "loading" && !decided) || (page.kind === "app" && page.app.frame === "app" && said !== true);
	const whole = (page.kind === "target" && page.area === "page") || bare;
	useEntryScroll(main, next.kind === "loading" ? "loading" : whole ? "page" : "main");
	// Whether the page's view failed (`ViewBoundary`): an app that places the chrome's items itself placed them in that
	// view, so the chrome puts its own into the bar while the failure shows.
	const [failed, setFailed] = useState(false);
	const own = !whole && !failed && page.kind === "app" && page.app.frame === "own";
	// What an app placing the chrome's items gets: one object while the chip's state is the same, so its menu renders
	// only for a change.
	const ownBar = useMemo(() => ({ chip }), [chip]);
	// The chrome's own items, but for an app that places them itself.
	const items = own
		? undefined
		: {
				leading: <AppSwitcherPart />,
				trailing: narrow ? (
					<PhoneBarActions chip={chip} onSlot={onSlot} shown={shownView(page)} slot={slot} />
				) : (
					<TopBarActions chip={chip} />
				),
			};
	return (
		<ShownPage.Provider value={page}>
			<Layout.Root
				className={styles.frame}
				data-area={whole ? "page" : "main"}
				data-bar={own ? "own" : undefined}
				data-frame={page.kind}
			>
				{whole ? null : <TitleBar chrome={items} form={narrow ? "phone" : "desktop"} />}
				<Layout.Main className={styles.main} ref={main}>
					<ChromeChoice.Provider value={setSaid}>
						<OwnBar.Provider value={own ? ownBar : undefined}>
							<TitleScope>
								{page.kind === "target" && !whole ? <TargetTitle page={page} /> : null}
								<ViewBoundary
									code={[route, codeOf(page), components]}
									details={t("details")}
									onFailed={setFailed}
									title={t("stopped")}
								>
									<Shown current={page === next} page={page} />
								</ViewBoundary>
							</TitleScope>
						</OwnBar.Provider>
					</ChromeChoice.Provider>
				</Layout.Main>
				{whole && !bare ? narrow ? <PhoneCorner page={page} /> : <DesktopCorner page={page} /> : null}
			</Layout.Root>
		</ShownPage.Provider>
	);
}

/**
 * The scope where a thing's title in the title row (`TargetTitle`) and the Rename row of the Settings face below it,
 * starting its edit, meet; a state of its own, so a title coming or going renders it alone.
 */
function TitleScope({ children }: { readonly children: ReactNode }) {
	return <ThingTitleScope.Provider value={useThingTitleScope()}>{children}</ThingTitleScope.Provider>;
}

/**
 * What the main area shows for `page`: `/me`, a note, or the page host's rendering (`current`: `page` is the page decided
 * for the address now, not one only still drawn).
 */
function Shown({ page, current }: { readonly page: PageShown; readonly current: boolean }) {
	switch (page.kind) {
		case "me":
			return <MePage />;
		case "unknown":
			return <Note text="notFound" />;
		case "nothing":
			return <Note text="nothingToShow" />;
		default:
			return <PageView current={current} page={page} />;
	}
}

/** The view or app `page` shows by id (an app's tagged apart); none while it shows none (Settings, loading, denied). */
function shownView(page: PageShown): string | undefined {
	switch (page.kind) {
		case "app":
			return `app:${page.app.id}`;
		case "target":
			return page.face.kind === "view" ? page.face.view : undefined;
		case "me":
		case "unknown":
		case "loading":
		case "unavailable":
		case "failed":
		case "nothing":
			return undefined;
	}
}

/** What renders `page`'s view: a registry entry, new with an apply that changed it. */
function codeOf(page: PageShown): unknown {
	if (page.kind === "app") return page.app;
	if (page.kind !== "target") return undefined;
	return page.content.kind === "view" ? page.content.shown.entry : undefined;
}

/** A sentence the chrome says in the main area. */
function Note({ text }: { readonly text: "notFound" | "nothingToShow" }) {
	const { t } = useMessages(messages);
	return (
		<EmptyState.Root data-note={text}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{t(text)}</EmptyState.Title>
				</EmptyState.Copy>
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
