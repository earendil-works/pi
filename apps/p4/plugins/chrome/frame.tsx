// The page's frame, the chrome's `PageRoot` (target §21 "The chrome"): the bar and the chrome's items around the view.
// The page host is asked once (`usePageView`), so the frame knows the view's area before the view renders. The view
// keeps one place in the tree whatever the frame shows around it, so it keeps its state. When an app's own view fails,
// the chrome puts its own items back, the account among them, so the way Home stays with the app's controls gone. The
// command menu's button is among the chrome's end items on a desktop (`TopBarActions`); on a phone, where those leave
// the title only its least room, it is the frame's first item in the bar, folding into ⋯ after every screen's. A page
// no app draws gets its title (`TargetTitle`, shown in the bar) and view in one `ThingTitleScope`, so a thing's
// Settings face's Rename row starts the title's edit. The page's holds (`pageHold`) render here, outside every view,
// for the page's life, inside the title bar's state and after the chrome: a hold's `TitleBarItem` shows in the bar on
// every page, after the app's and the screen's items in tree order, so it folds into ⋯ before them. The modal route the
// address names (`ModalRouteHost`) is drawn over whatever the frame shows, from the page's start; the frame reads only
// the page's part of the address and keeps the main area's history entries apart (`EntryScroll`), so a modal route
// opened, changed or closed renders nothing of the frame or the page.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import {
	Components,
	PageView,
	useMessages,
	useNarrowViewport,
	usePageCommands,
	usePageView,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import {
	CommandScopeProvider,
	PageHolds,
	type PageShown,
	useDrawnPage,
	useMainCommandScope,
	useRoute,
} from "@earendil-works/p4/v1/web/kit";
import { ThingTitleScope, useThingTitleScope } from "@earendil-works/p4/v1/web/things";
import { type ReactNode, type RefObject, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AppSwitcherPart } from "./app-switcher.tsx";
import { ChromeChoice } from "./chrome-choice.ts";
import { PageCommands } from "./commands.tsx";
import { DesktopCorner, PhoneCorner } from "./corner-button.tsx";
import { type MainShows, useEntryScroll } from "./entry-scroll.ts";
import styles from "./frame.module.css";
import { HoldBoundary } from "./hold-boundary.tsx";
import { messages } from "./messages.ts";
import { ModalRouteHost } from "./modal-route-host.tsx";
import { PhoneBarActions } from "./phone-bar.tsx";
import { usePluginsChip } from "./plugins-chip.tsx";
import { OwnBar, ShownPage } from "./shown-page.ts";
import { TargetTitle } from "./target-title.tsx";
import { TitleBar, TitleBarProvider } from "./title-bar.tsx";
import { TitleBarItemPart } from "./title-bar-items.tsx";
import { TopBarActions } from "./top-bar.tsx";
import { ViewBoundary } from "./view-boundary.tsx";

/** The frame: the page's holds, the chrome and the view. */
export function Frame() {
	const holds = useRegistry(PageHolds) ?? [];
	// The document as wide as the window, however narrow (frame.module.css's `.document`). Kept when the frame goes: at
	// an apply of the chrome the main area's position is taken after this frame's effects end, and a wider document
	// would rewrap the content first (the frame mounted next puts its own on); with the chrome gone, so is its style
	// sheet.
	useLayoutEffect(() => document.documentElement.classList.add(styles.document), []);
	return (
		<TitleBarProvider>
			<Chrome />
			{holds.map(({ key, plugin, component }) => (
				<HoldBoundary Hold={component} key={key} plugin={plugin} />
			))}
		</TitleBarProvider>
	);
}

/** The chrome around the page's view. */
function Chrome() {
	const { t } = useMessages(messages);
	const next = usePageView();
	const page = useDrawnPage(next);
	const narrow = useNarrowViewport();
	const chip = usePluginsChip();
	const route = useRoute();
	const components = useRegistry(Components);
	const main = useRef<HTMLElement>(null);
	// What an app deciding on the chrome said last: none until it says (hidden), forgotten when it goes. While the
	// first address loads, nothing is known of what draws it: no chrome yet either, so an app keeping a reader in never
	// shows it for a moment (a later address keeps the page drawn before it, chrome and all, until it is decided).
	const [said, setSaid] = useState<boolean | undefined>(undefined);
	// Whether a page was decided yet: only the first address's load draws no chrome. A later one keeps it, also once
	// nothing is left to draw meanwhile (the app drawn before was removed), so what the bar holds (⋯'s open sheet)
	// stays.
	const [decided, setDecided] = useState(false);
	if (!decided && page.kind !== "loading") setDecided(true);
	const keptIn = page.kind === "app" && page.app.frame === "app" && said !== true;
	const bare = (page.kind === "loading" && !decided) || keptIn;
	// An app keeping the reader in (no chrome) gets no page-level commands either: no Cmd+K, no text size.
	usePageCommands(!keptIn);
	// The main area is the main command scope, on its own element: where a press starts with nothing focused (or with
	// the focus on the main area, which takes it where the page arrives with none), whatever it shows.
	const mainScope = useMainCommandScope();
	// A ref callback answering a cleanup is never called with `null`: the cleanup lets the element go.
	const mainRef = useCallback(
		(element: HTMLElement | null) => {
			main.current = element;
			const unmark = mainScope.ref(element);
			return () => {
				if (main.current === element) main.current = null;
				unmark?.();
			};
		},
		[mainScope],
	);
	const whole = (page.kind === "target" && page.area === "page") || bare;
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
				start: <AppSwitcherPart />,
				end: narrow ? <PhoneBarActions chip={chip} /> : <TopBarActions chip={chip} />,
			};
	return (
		<ShownPage.Provider value={page}>
			{/* Outside the main area: the page-level commands that read the shown page (Switch app). */}
			<PageCommands page={page} />
			<Layout.Root
				className={styles.frame}
				data-area={whole ? "page" : "main"}
				data-bar={own ? "own" : undefined}
				data-frame={page.kind}
			>
				{whole ? null : <TitleBar chrome={items} form={narrow ? "phone" : "desktop"} />}
				<Layout.Main className={styles.main} ref={mainRef}>
					<CommandScopeProvider scope={mainScope}>
						<ChromeChoice.Provider value={setSaid}>
							<OwnBar.Provider value={own ? ownBar : undefined}>
								{/* A phone's end items have no room left beside the title: there the command menu's button is the
								frame's first item, before the screen's, so it folds into ⋯ last. */}
								{narrow && !own ? (
									<TitleBarItemPart>
										<CommandMenuButton />
									</TitleBarItemPart>
								) : null}
								<TitleScope>
									{page.kind === "target" && !whole ? <TargetTitle page={page} /> : null}
									<ViewBoundary
										code={[route, codeOf(page), components]}
										details={t("details")}
										onFailed={setFailed}
										title={t("stopped")}
										what="the page's view"
									>
										<Shown current={page === next} page={page} />
									</ViewBoundary>
								</TitleScope>
							</OwnBar.Provider>
						</ChromeChoice.Provider>
					</CommandScopeProvider>
				</Layout.Main>
				{whole && !bare ? narrow ? <PhoneCorner page={page} /> : <DesktopCorner page={page} /> : null}
				<EntryScroll main={main} shows={next.kind === "loading" ? "loading" : whole ? "page" : "main"} />
			</Layout.Root>
			<ModalRouteHost main={main} />
		</ShownPage.Provider>
	);
}

/**
 * The main area's position and focus per history entry (`useEntryScroll`), apart from the frame: a step between
 * entries renders it alone. After the main area in the tree, so its effects find the main area there.
 */
function EntryScroll({ main, shows }: { readonly main: RefObject<HTMLElement | null>; readonly shows: MainShows }) {
	useEntryScroll(main, shows);
	return null;
}

/**
 * The scope where a thing's title in the title bar (`TargetTitle`) and the Rename row of the Settings face below it,
 * starting its edit, meet; a state of its own, so a title coming or going renders it alone.
 */
function TitleScope({ children }: { readonly children: ReactNode }) {
	return <ThingTitleScope.Provider value={useThingTitleScope()}>{children}</ThingTitleScope.Provider>;
}

/**
 * What the main area shows for `page`: a note, or the page host's rendering (`current`: `page` is the page decided for
 * the address now, not one only still drawn).
 */
function Shown({ page, current }: { readonly page: PageShown; readonly current: boolean }) {
	switch (page.kind) {
		case "unknown":
			return <Note text="notFound" />;
		case "nothing":
			return <Note text="nothingToShow" />;
		default:
			return <PageView current={current} page={page} />;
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
