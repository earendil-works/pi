// The page's frame, the chrome's `PageRoot` (target §21 "The chrome"): what the page shows comes from the page host,
// asked once (`usePageView`), so the frame knows the view's area before the view renders; `PageView` renders it. Around
// it the top bar (the desktop's or the phone's, by the viewport), or for a whole-page view (`area: "page"`) only the
// corner button no view can hide. The view keeps one place in the tree whatever the frame shows around it, so it keeps
// its state. `/me` and an unknown path are the chrome's own; home without a home view says there is nothing yet. The
// page's holds (`pageHold`) render here, outside every view, for the page's life.

import { EmptyState, Layout } from "@earendil-works/elanor-react";
import {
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
import { useState } from "react";
import { useCrumbs } from "./breadcrumb.tsx";
import { DesktopCorner, PhoneCorner } from "./corner-button.tsx";
import styles from "./frame.module.css";
import { HoldBoundary } from "./hold-boundary.tsx";
import { MePage } from "./me-page.tsx";
import { messages } from "./messages.ts";
import { PhoneBar } from "./phone-bar.tsx";
import { usePluginsChip } from "./plugins-chip.tsx";
import { TopBar } from "./top-bar.tsx";
import { SlotProvider, useSlotFilled } from "./top-bar-slot.tsx";
import { ViewBoundary } from "./view-boundary.tsx";
import { useViewMenu } from "./view-menu.tsx";

/** The frame: the page's holds, the slot for the top view's controls, the chrome and the view. */
export function Frame() {
	const holds = useRegistry(PageHolds) ?? [];
	const [slot, setSlot] = useState<HTMLElement | null>(null);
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
	const page = usePageView();
	const narrow = useNarrowViewport();
	const crumbs = useCrumbs(page.kind === "target" ? page.owner : undefined);
	const menu = useViewMenu(page);
	const chip = usePluginsChip();
	const slot = useSlotFilled();
	const route = useRoute();
	const components = useRegistry(Components);
	const whole = page.kind === "target" && page.area === "page";
	const home = page.kind === "home";
	const bar = narrow ? (
		<PhoneBar
			chip={chip}
			crumbs={crumbs}
			home={home}
			menu={menu}
			onSlot={onSlot}
			slot={slot}
			view={shownView(page)}
		/>
	) : (
		<TopBar chip={chip} crumbs={crumbs} home={home} menu={menu} />
	);
	return (
		<Layout.Root className={styles.frame} data-area={whole ? "page" : "main"} data-frame={page.kind}>
			{whole ? null : bar}
			<Layout.Main className={styles.main}>
				<ViewBoundary code={[route, codeOf(page), components]} details={t("details")} title={t("stopped")}>
					<Shown page={page} />
				</ViewBoundary>
			</Layout.Main>
			{whole ? (
				narrow ? (
					<PhoneCorner crumbs={crumbs} menu={menu} />
				) : (
					<DesktopCorner crumbs={crumbs} menu={menu} />
				)
			) : null}
		</Layout.Root>
	);
}

/** What the main area shows for `page`: `/me`, a note, or the page host's rendering. */
function Shown({ page }: { readonly page: PageShown }) {
	switch (page.kind) {
		case "me":
			return <MePage />;
		case "unknown":
			return <Note text="notFound" />;
		case "home":
			return page.home.kind === "none" ? <Note text="nothingToShow" /> : <PageView page={page} />;
		default:
			return <PageView page={page} />;
	}
}

/** The view `page` shows by id; none while it shows none (a target's Settings face, loading, denied). */
function shownView(page: PageShown): string | undefined {
	switch (page.kind) {
		case "home":
			return page.home.kind === "shown" ? page.home.entry.view : undefined;
		case "target":
			return page.face.kind === "view" ? page.face.view : undefined;
		case "me":
		case "unknown":
		case "loading":
		case "denied":
			return undefined;
	}
}

/** What renders `page`'s view: a registry entry, new with an apply that changed it. */
function codeOf(page: PageShown): unknown {
	if (page.kind === "home") return page.home.kind === "shown" ? page.home.entry : undefined;
	if (page.kind !== "target") return undefined;
	const { content } = page;
	return content.of === "view" ? content.shown.entry : content.of === "app" ? content.entry : undefined;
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
