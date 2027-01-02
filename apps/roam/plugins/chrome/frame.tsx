// The page's frame, the chrome's `PageRoot` (target §21 "The chrome"): the bar and the chrome's items around the view.
// The page host is asked once (`usePageView`), so the frame knows the view's area before the view renders. The view
// keeps one place in the tree whatever the frame shows around it, so it keeps its state. The bar holds the chrome's
// statuses and the account at its end, the same for every app, and the items the page puts in it (`TitleBarItem`).
// An app draws the main area to its edges and insets what it draws itself; a view and an app whose view failed are
// inset by the main area's padding. On desktop web and in the Radius shell an app can share the window's top row
// (`extendIntoTitleBar: true`): the bar overlays the row's end, and the frame gives the app the
// row's free space (`TitleRow`, `useTitleRow`). Native windows keep a separate bar even in full screen. The page's
// holds (`pageHold`) render here, outside every view, for the page's life, inside the title bar's state and after the
// chrome: a hold's `TitleBarItem` shows in the bar on every page, after the app's and the screen's items in tree order,
// so it folds into ⋯ before them. The modal route the address names (`ModalRouteHost`) is drawn over whatever the frame
// shows, from the page's start; the frame reads only the page's part of the address and keeps the main area's history
// entries apart (`EntryScroll`), so a modal route opened, changed or closed renders nothing of the frame or the page.

import { ButtonLink, EmptyState, Layout } from "@earendil-works/elanor-react";
import {
	Components,
	currentAddress,
	PageView,
	useLinkHref,
	useMessages,
	useNarrowViewport,
	usePageCommands,
	usePageView,
	useRegistry,
	useScreenId,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	PageHolds,
	type PageShown,
	pageOf,
	useDrawnPage,
	useMainCommandScope,
	useRoute,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type RefObject, useCallback, useLayoutEffect, useRef, useState } from "react";
import { ChromeChoice } from "./chrome-choice.ts";
import { PageCommands } from "./commands.tsx";
import { HostNeedsSeparateBar } from "./contract.web.ts";
import { DesktopCorner, PhoneCorner } from "./corner-button.tsx";
import { type FramePage, type MainShows, useEntryScroll } from "./entry-scroll.ts";
import styles from "./frame.module.css";
import { HoldBoundary } from "./hold-boundary.tsx";
import { messages } from "./messages.ts";
import { ModalRouteHost } from "./modal-route-host.tsx";
import { PLUGINS_PAGE, useOwner, usePluginsChip } from "./plugins-chip.tsx";
import { useSharedRow } from "./shared-row.ts";
import { ShownPage } from "./shown-page.ts";
import { type BarForm, TitleBar, TitleBarProvider } from "./title-bar.tsx";
import { TitleRowContext } from "./title-row.ts";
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
	const screen = useScreenId();
	const components = useRegistry(Components);
	const separateBar = useRegistry(HostNeedsSeparateBar);
	const main = useRef<HTMLElement>(null);
	// The entry scroll's leave (`useEntryScroll`), run as the main area's element goes: before the views in it are taken
	// apart, a portal's too.
	const leaving = useRef<(() => void) | undefined>(undefined);
	// What an app deciding on the chrome said last: none until it says (hidden), forgotten when it goes. While the
	// first address loads, nothing is known of what draws it: no chrome yet either, so an app keeping a reader in never
	// shows it for a moment (a later address keeps the page drawn before it, chrome and all, until it is decided).
	const [said, setSaid] = useState<boolean | undefined>(undefined);
	// Whether a page was decided yet: only the first address's load draws no chrome. A later one keeps it, also once
	// nothing is left to draw meanwhile (the app drawn before was removed), so what the bar holds (⋯'s open sheet)
	// stays.
	const [decided, setDecided] = useState(false);
	if (!decided && page.kind !== "loading") setDecided(true);
	const keptIn = page.kind === "app" && page.app.chrome === "app" && said !== true;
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
				leaving.current?.();
				if (main.current === element) main.current = null;
				unmark?.();
			};
		},
		[mainScope],
	);
	const whole = (page.kind === "target" && page.area === "page") || bare;
	// Whether the page's view failed (`ViewBoundary`): the failure is said in the main area's padding, an app's too, under
	// a row of the bar's own (an app that shared the row draws none of it now).
	const [failed, setFailed] = useState(false);
	const inset = failed || page.kind !== "app";
	const bar: BarForm = narrow
		? "phone"
		: page.kind === "app" && page.app.extendIntoTitleBar && !failed && !separateBar
			? "row"
			: "desktop";
	const row = useSharedRow(bar === "row");
	return (
		<ShownPage.Provider value={page}>
			{/* Outside the main area: the page-level commands that read the shown page (Switch app). */}
			<PageCommands page={page} />
			<TitleRowContext.Provider value={row}>
				<Layout.Root
					className={styles.frame}
					data-area={whole ? "page" : "main"}
					data-bar={bar === "row" ? "row" : undefined}
					data-frame={page.kind}
					data-inset={inset ? "" : undefined}
				>
					{whole ? null : (
						<TitleBar
							chip={chip}
							form={bar}
							ownWay={page.kind === "app" && page.app.extendIntoTitleBar === true}
							row={row}
						/>
					)}
					<Layout.Main className={styles.main} ref={mainRef}>
						<CommandScopeProvider scope={mainScope}>
							<ChromeChoice.Provider value={setSaid}>
								<ViewBoundary
									code={[route, codeOf(page), components]}
									details={t("details")}
									onFailed={setFailed}
									title={t("stopped")}
									what="the page's view"
								>
									<Shown current={page === next} page={page} />
								</ViewBoundary>
							</ChromeChoice.Provider>
						</CommandScopeProvider>
					</Layout.Main>
					{whole && !bare ? narrow ? <PhoneCorner page={page} /> : <DesktopCorner page={page} /> : null}
					<EntryScroll
						address={pageOf(currentAddress())}
						main={main}
						screen={screen}
						shows={next.kind === "loading" ? "loading" : whole ? "page" : "main"}
						leaving={leaving}
					/>
				</Layout.Root>
			</TitleRowContext.Provider>
			<ModalRouteHost main={main} />
		</ShownPage.Provider>
	);
}

/**
 * The main area's position and focus per history entry (`useEntryScroll`), apart from the frame: a step between
 * entries renders it alone. After the main area in the tree, so its effects find the main area there.
 */
function EntryScroll({
	address,
	main,
	screen,
	shows,
	leaving,
}: FramePage & {
	readonly main: RefObject<HTMLElement | null>;
	readonly shows: MainShows;
	readonly leaving: RefObject<(() => void) | undefined>;
}) {
	useEntryScroll(main, { address, screen }, shows, leaving);
	return null;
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

/**
 * A sentence the chrome says in the main area; with nothing to show, an owner's way to the Plugins page too (no app is
 * there to reach it from).
 */
function Note({ text }: { readonly text: "notFound" | "nothingToShow" }) {
	const { t } = useMessages(messages);
	const owner = useOwner();
	const linkHref = useLinkHref();
	return (
		<EmptyState.Root data-note={text}>
			<EmptyState.Body>
				<EmptyState.Copy>
					<EmptyState.Title level={2}>{t(text)}</EmptyState.Title>
				</EmptyState.Copy>
				{owner && text === "nothingToShow" ? (
					<EmptyState.Actions>
						<ButtonLink data-open-plugins="" hierarchy="secondary" href={linkHref(PLUGINS_PAGE)}>
							{t("openPlugins")}
						</ButtonLink>
					</EmptyState.Actions>
				) : null}
			</EmptyState.Body>
		</EmptyState.Root>
	);
}
