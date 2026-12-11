// The page's frame, the chrome's `PageRoot` (target §21 "The chrome"): what the page shows comes from the page host,
// asked once (`usePageView`), so the frame knows the view's area before the view renders; `PageView` renders it. Around
// it the top bar (the desktop's or the phone's, by the viewport), or for a whole-page view (`area: "page"`) only the
// corner button no view can hide; an app drawing its own bar (`bar: "own"`) gets none at either width, only an empty
// strip as tall as a host window's titlebar area (none in a browser), so the window's controls cover nothing of the app
// and the window still drags, and the main area to the window's edges (no bar to inset it as, `data-bar`): it places
// the chrome's `AppSwitcher` (which draws the page the frame gives it, `ShownPage`) and `ChromeMenu` (the statuses and
// the account, `OwnBar`) itself, drawn only while that bar is (not while the chrome is hidden); when its view fails
// (`ViewBoundary`), the frame draws its own bar with the account (`OwnAccount` off), so the way Home stays with the
// app's own controls gone; an app that decides on the chrome (`chrome: "app"`) gets the whole page without it until it
// says, with `useChrome`, that the chrome shows (`ChromeChoice`). A page no app draws gets its title row above its view
// (`TargetTitle`). The view keeps one place in the tree whatever the frame shows around it, so it keeps its state. The
// document stays at the window's height and the main area below the bar scrolls (frame.module.css): its position is
// kept per history entry, and it takes the focus where the page arrives with nothing focused (`entry-scroll.ts`). `/me`
// and an unknown path are the chrome's own; home without an app says there is nothing yet. The page's holds
// (`pageHold`) render here, outside every view, for the page's life.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import {
	ChromeChoice,
	Components,
	PageHolds,
	type PageShown,
	PageView,
	useMessages,
	useNarrowViewport,
	usePageView,
	useRegistry,
	useRoute,
} from "@earendil-works/p4/v1/web";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { DesktopCorner, PhoneCorner } from "./corner-button.tsx";
import { useEntryScroll } from "./entry-scroll.ts";
import styles from "./frame.module.css";
import { HoldBoundary } from "./hold-boundary.tsx";
import { MePage } from "./me-page.tsx";
import { messages } from "./messages.ts";
import { PhoneBar } from "./phone-bar.tsx";
import { usePluginsChip } from "./plugins-chip.tsx";
import { OwnAccount, OwnBar, ShownPage } from "./shown-page.ts";
import { TargetTitle } from "./target-title.tsx";
import { TopBar } from "./top-bar.tsx";
import { SlotProvider, useSlotFilled } from "./top-bar-slot.tsx";
import { ViewBoundary } from "./view-boundary.tsx";

/** The frame: the page's holds, the slot for the top view's controls, the chrome and the view. */
export function Frame() {
	const holds = useRegistry(PageHolds) ?? [];
	const [slot, setSlot] = useState<HTMLElement | null>(null);
	// The document as wide as the window, however narrow (frame.module.css's `.document`). Kept when the frame goes: at an
	// apply of the chrome the main area's position is taken after this frame's effects end, and a wider document would
	// rewrap the content first (the frame mounted next puts its own on); with the chrome gone, so is its style sheet.
	useLayoutEffect(() => document.documentElement.classList.add(styles.document), []);
	return (
		<SlotProvider target={slot}>
			{holds.map(({ key, plugin, Hold }) => (
				<HoldBoundary Hold={Hold} key={key} plugin={plugin} />
			))}
			<Chrome onSlot={setSlot} />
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
	const bare = page.kind === "loading" || (page.kind === "app" && page.app.chrome === "app" && said !== true);
	const whole = (page.kind === "target" && page.area === "page") || bare;
	useEntryScroll(main, next.kind === "loading" ? "loading" : whole ? "page" : "main");
	// Whether the page's view failed (`ViewBoundary`): an app that draws its own bar and places the account itself drew
	// them in that view, so the frame draws its bar with the account while the failure shows.
	const [failed, setFailed] = useState(false);
	const own = !whole && !failed && page.kind === "app" && page.app.bar === "own";
	const ownAccount = !failed && page.kind === "app" && page.app.account === "own";
	// What an app's own bar gets: one object while the chip's state is the same, so its menu renders only for a change.
	const ownBar = useMemo(() => ({ chip }), [chip]);
	const bar = narrow ? (
		<PhoneBar chip={chip} onSlot={onSlot} slot={slot} shown={shownView(page)} />
	) : (
		<TopBar chip={chip} />
	);
	return (
		<ShownPage.Provider value={page}>
			<OwnAccount.Provider value={ownAccount}>
				<Layout.Root
					className={styles.frame}
					data-area={whole ? "page" : "main"}
					data-bar={own ? "own" : undefined}
					data-frame={page.kind}
				>
					{whole ? null : own ? <div className={styles.titlebarStrip} data-titlebar-strip="" /> : bar}
					<Layout.Main className={styles.main} ref={main}>
						<ChromeChoice.Provider value={setSaid}>
							<OwnBar.Provider value={own ? ownBar : undefined}>
								{page.kind === "target" && !whole ? <TargetTitle page={page} /> : null}
								<ViewBoundary
									code={[route, codeOf(page), components]}
									details={t("details")}
									onFailed={setFailed}
									title={t("stopped")}
								>
									<Shown page={page} />
								</ViewBoundary>
							</OwnBar.Provider>
						</ChromeChoice.Provider>
					</Layout.Main>
					{whole && !bare ? narrow ? <PhoneCorner page={page} /> : <DesktopCorner page={page} /> : null}
				</Layout.Root>
			</OwnAccount.Provider>
		</ShownPage.Provider>
	);
}

/**
 * The page the frame draws: `page`, or while the next address loads the one it drew last, so an app's bar and view
 * stay up until the next page is decided (no frame of the bar an app hides, no empty main area between two screens).
 * Loading at the first address: nothing drawn yet.
 */
function useDrawnPage(page: PageShown): PageShown {
	const drawn = useRef(page);
	useLayoutEffect(() => {
		if (page.kind !== "loading") drawn.current = page;
	});
	return page.kind === "loading" ? drawn.current : page;
}

/** What the main area shows for `page`: `/me`, a note, or the page host's rendering. */
function Shown({ page }: { readonly page: PageShown }) {
	switch (page.kind) {
		case "me":
			return <MePage />;
		case "unknown":
			return <Note text="notFound" />;
		case "nothing":
			return <Note text="nothingToShow" />;
		default:
			return <PageView page={page} />;
	}
}

/** The view or app `page` shows by id (an app's tagged apart); none while it shows none (Settings, loading, denied). */
function shownView(page: PageShown): string | undefined {
	switch (page.kind) {
		case "app":
			return `app:${page.app.app}`;
		case "target":
			return page.face.kind === "view" ? page.face.view : undefined;
		case "me":
		case "unknown":
		case "loading":
		case "denied":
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
