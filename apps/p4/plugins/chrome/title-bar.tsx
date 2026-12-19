// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, desktop and phone.
// No app or view draws a bar of its own: they may put items and a title in this one (`title-bar-items.tsx`). The row:
// the page's items in tree order with ⋯ for those that don't fit (`title-bar-fold.ts`, `title-bar-more.tsx`), the
// page's title where it gives one (the latest mounted, taking only the room the items leave), then the chrome's end
// items (the statuses and the account, never folded). The chrome names nothing itself: no app, no title of its own. In
// the row's form (an app sharing the window's top row) the same bar lies over the app's top across the titlebar area's
// span, its slots alone at the row's right end: it places itself on the row (`SharedRow`) and its slots, the title's
// too, are the chrome's region there (`useTitleRowRegion`), so the app keeps out of them.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { LinkBase, useRegistry } from "@earendil-works/p4/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react";
import { SharedPhoneBar } from "./chrome-choice.ts";
import { HostKeepsSignIn, HostPhoneRail, type PhoneNavigation } from "./contract.web.ts";
import type { SharedRow } from "./shared-row.ts";
import styles from "./title-bar.module.css";
import { type BarItem, useFold } from "./title-bar-fold.ts";
import { MoreItems } from "./title-bar-more.tsx";
import { useTitleRowRegion } from "./title-row.ts";

/** The title bar as its items and titles see it: where they go, the items mounted, and which title shows. */
type TitleBarState = {
	readonly host: "browser" | "framed" | "native";
	/** The host's left slot on a phone, and the drawing app's controls, if any. */
	readonly left: number | null;
	readonly span: HTMLElement | null;
	readonly setSpan: (element: HTMLElement | null) => void;
	readonly navigation: PhoneNavigation | undefined;
	/** The bar's row for the items; `null`: no bar now (a whole-page view, the chrome hidden). */
	readonly row: HTMLElement | null;
	/** The bar's place for the title; `null` while it isn't drawn. */
	readonly titlePlace: HTMLElement | null;
	/** The items mounted, in mount order (the bar sorts them by tree order). */
	readonly items: readonly BarItem[];
	/** Mounts `item`; the answer unmounts it. */
	readonly mountItem: (item: BarItem) => () => void;
	/** The title mounted last, by its id: it alone shows. */
	readonly title: string | undefined;
	/** Mounts title `id` (the latest mounted wins); the answer unmounts it. */
	readonly mountTitle: (id: string) => () => void;
	/** The bar's row, told by the bar as it draws it, `null` as it goes. */
	readonly setRow: (element: HTMLElement | null) => void;
	/** The bar's place for the title, told as it draws it, `null` as it goes. */
	readonly setTitlePlace: (element: HTMLElement | null) => void;
};

/** Outside the chrome's frame: every item and title renders nothing. */
const NO_BAR: TitleBarState = {
	host: "browser",
	left: null,
	span: null,
	setSpan: () => {},
	navigation: undefined,
	row: null,
	titlePlace: null,
	items: [],
	mountItem: () => () => {},
	title: undefined,
	mountTitle: () => () => {},
	setRow: () => {},
	setTitlePlace: () => {},
};

const TitleBarContext = createContext<TitleBarState>(NO_BAR);

/** The title bar's state around the frame: its row and title place, the items and the titles mounted. */
export function TitleBarProvider({ children }: { readonly children: ReactNode }) {
	const left = useRegistry(HostPhoneRail) ?? null;
	const framed = useRegistry(LinkBase) != null;
	// Native windows can be phone-width without a link base. Every host keeps the page's sign-in.
	const hosted = useRegistry(HostKeepsSignIn);
	const host = framed ? "framed" : hosted ? "native" : "browser";
	const [span, setSpan] = useState<HTMLElement | null>(null);
	const [navigation, setNavigation] = useState<PhoneNavigation>();
	const [row, setRow] = useState<HTMLElement | null>(null);
	const [titlePlace, setTitlePlace] = useState<HTMLElement | null>(null);
	const [items, setItems] = useState<readonly BarItem[]>([]);
	const [titles, setTitles] = useState<readonly string[]>([]);
	const mountItem = useCallback((item: BarItem) => {
		setItems((now) => [...now, item]);
		return () => setItems((now) => now.filter((mounted) => mounted !== item));
	}, []);
	const mountTitle = useCallback((id: string) => {
		setTitles((now) => [...now, id]);
		return () => setTitles((now) => now.filter((mounted) => mounted !== id));
	}, []);
	const title = titles.at(-1);
	const state = useMemo<TitleBarState>(
		() => ({
			host,
			left,
			span,
			setSpan,
			navigation,
			row,
			titlePlace,
			items,
			mountItem,
			title,
			mountTitle,
			setRow,
			setTitlePlace,
		}),
		[host, left, span, navigation, row, titlePlace, items, mountItem, title, mountTitle],
	);
	// The app sees only the stable setter, and only while a bar can actually take its controls.
	return (
		<TitleBarContext.Provider value={state}>
			<SharedPhoneBar value={span !== null ? setNavigation : undefined}>{children}</SharedPhoneBar>
		</TitleBarContext.Provider>
	);
}

/** The title bar as its items see it. */
export function useTitleBar(): TitleBarState {
	return useContext(TitleBarContext);
}

/**
 * The bar's form: a phone's; a desktop's own row; or `"row"`, a desktop's bar sharing the window's top row with an app
 * (`extendIntoTitleBar: true`), its slots over the app's top.
 */
export type BarForm = "desktop" | "phone" | "row";

/**
 * The bar in the viewport's `form`, with the chrome's own items at its `end`. On a desktop the end normally keeps to half
 * the bar; the Plugins and connection statuses get more room at large text sizes.
 */
export function TitleBar({
	form,
	end,
	row: sharedRow,
}: {
	readonly form: BarForm;
	readonly end: ReactNode;
	readonly row: SharedRow | null;
}) {
	const { host, left, span, navigation, items, row, setRow, titlePlace, setTitlePlace } = useTitleBar();
	const shared = form === "phone" && left !== null;
	const standalone = form === "phone" && !shared && host === "browser";
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [itemsSlot, setItemsSlot] = useState<HTMLElement | null>(null);
	const [ending, setEnding] = useState<HTMLElement | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	const folded = useFold({ elements: { header, row, holder, end: ending, panel, span }, items });
	// Without a sidebar the host's left slot can take More, even when the statuses and menu fill the centre.
	const moreOnLeft = shared && navigation === undefined;
	const more = <MoreItems folded={folded} form={form === "phone" ? "phone" : "desktop"} onPanel={setPanel} />;
	useLayoutEffect(
		() => (sharedRow === null || header === null ? undefined : sharedRow.place(header)),
		[sharedRow, header],
	);
	// The chrome's region in the shared row: its items, the page's title and its end items, each where it shows.
	useTitleRowRegion(itemsSlot);
	useTitleRowRegion(titlePlace);
	useTitleRowRegion(ending);
	return (
		<Layout.Header
			data-title-bar=""
			data-framed-bar={host === "framed" ? "" : undefined}
			data-shared-phone-bar={shared ? "" : undefined}
			data-standalone-phone-bar={standalone ? "" : undefined}
			data-top-bar={form}
			ref={setHeader}
			render={<TopNavigation.Root className={styles.bar} />}
		>
			{shared ? (
				<div className={styles.rail} style={{ left }}>
					{navigation ? navigation.rail : more}
				</div>
			) : null}
			<div className={styles.slot} data-title-bar-slot="items" ref={setItemsSlot}>
				<div className={styles.row} ref={setRow} />
				{moreOnLeft ? null : more}
				<div hidden ref={setHolder} />
			</div>
			<div className={styles.title} data-title-bar-slot="title" ref={setTitlePlace} />
			<div
				className={form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="end"
				ref={setEnding}
			>
				{end}
			</div>
		</Layout.Header>
	);
}
