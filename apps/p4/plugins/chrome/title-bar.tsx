// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, desktop and phone.
// No app or view draws a bar of its own: they fill this one with items and a title (`title-bar-items.tsx`). The row:
// the chrome's start items, the title, the page's items in tree order with ⋯ for those that don't fit
// (`title-bar-fold.ts`, `title-bar-more.tsx`), the chrome's end items. An app that places the chrome's own items itself
// (`frame: "own"`) gets none from the frame: its first item leads the bar instead, and its statuses (`ChromeMenu`) show
// at the end.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import styles from "./title-bar.module.css";
import { type BarItem, useFold } from "./title-bar-fold.ts";
import { MoreItems } from "./title-bar-more.tsx";

/** Where the bar takes what the page puts in it: the title, the items' row, the statuses an app places. */
type BarPlace = "title" | "row" | "end";

/** An element per place; `null` while it isn't drawn. */
type PlaceElements = { readonly [P in BarPlace]: HTMLElement | null };

/** The title bar as its items see it: where things go, the items mounted, and which title shows. */
type TitleBarState = {
	/** The bar's element for each place; `row` `null`: no bar now (a whole-page view, the chrome hidden). */
	readonly targets: PlaceElements;
	/** The items mounted, in mount order (the bar sorts them by tree order). */
	readonly items: readonly BarItem[];
	/** Mounts `item`; the answer unmounts it. */
	readonly mountItem: (item: BarItem) => () => void;
	/** The title mounted last, by its id: it alone shows. */
	readonly title: string | undefined;
	/** Mounts title `id` (the latest mounted wins); the answer unmounts it. */
	readonly mountTitle: (id: string) => () => void;
	/** The bar's element for `place`, told by the bar as it draws it, `null` as it goes. */
	readonly setPlace: (place: BarPlace, element: HTMLElement | null) => void;
};

const NO_ELEMENTS: PlaceElements = { title: null, row: null, end: null };

/** Outside the chrome's frame: every item renders nothing. */
const NO_BAR: TitleBarState = {
	targets: NO_ELEMENTS,
	items: [],
	mountItem: () => () => {},
	title: undefined,
	mountTitle: () => () => {},
	setPlace: () => {},
};

const TitleBarContext = createContext<TitleBarState>(NO_BAR);

/** The title bar's state around the frame: its places' elements, the items and the titles mounted. */
export function TitleBarProvider({ children }: { readonly children: ReactNode }) {
	const [targets, setTargets] = useState(NO_ELEMENTS);
	const [items, setItems] = useState<readonly BarItem[]>([]);
	const [titles, setTitles] = useState<readonly string[]>([]);
	const setPlace = useCallback(
		(place: BarPlace, element: HTMLElement | null) =>
			setTargets((now) => (now[place] === element ? now : { ...now, [place]: element })),
		[],
	);
	const mountItem = useCallback((item: BarItem) => {
		setItems((now) => [...now, item]);
		return () => setItems((now) => now.filter((mounted) => mounted !== item));
	}, []);
	const mountTitle = useCallback((id: string) => {
		setTitles((now) => [...now, id]);
		return () => setTitles((now) => now.filter((mounted) => mounted !== id));
	}, []);
	const state = useMemo<TitleBarState>(
		() => ({ targets, items, mountItem, title: titles.at(-1), mountTitle, setPlace }),
		[targets, items, mountItem, titles, mountTitle, setPlace],
	);
	return <TitleBarContext.Provider value={state}>{children}</TitleBarContext.Provider>;
}

/** The title bar as its items see it. */
export function useTitleBar(): TitleBarState {
	return useContext(TitleBarContext);
}

/** The chrome's own items: at the bar's start and at its end. */
export type ChromeItems = { readonly start: ReactNode; readonly end: ReactNode };

/**
 * The bar in the viewport's `form`, with the chrome's own items (`chrome`), none for an app that places them itself.
 * On a desktop the chrome's end items keep to half the bar, so the start keeps the other half (a phone's are few,
 * icons).
 */
export function TitleBar({
	form,
	chrome,
}: {
	readonly form: "desktop" | "phone";
	readonly chrome: ChromeItems | undefined;
}) {
	const { items, title, setPlace } = useTitleBar();
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [start, setStart] = useState<HTMLElement | null>(null);
	const [lead, setLead] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [end, setEnd] = useState<HTMLElement | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	const [row, setRow] = useState<HTMLElement | null>(null);
	const refs = useMemo(() => placeRefs(setPlace, setRow, setEnd), [setPlace]);
	const folded = useFold({
		elements: { header, start, lead, row, holder, end, panel },
		items,
		leads: chrome === undefined,
		titled: title !== undefined,
	});
	return (
		<Layout.Header
			data-title-bar=""
			data-top-bar={form}
			ref={setHeader}
			render={<TopNavigation.Root className={styles.bar} />}
		>
			<div className={styles.slot} data-title-bar-slot="start" ref={setStart}>
				{chrome?.start}
				<div className={styles.lead} ref={setLead} />
			</div>
			<div className={styles.title} data-title-bar-slot="title" ref={refs.title} />
			<div className={styles.slot} data-title-bar-slot="items">
				<div className={styles.row} ref={refs.row} />
				<MoreItems folded={folded} form={form} onPanel={setPanel} />
				<div hidden ref={setHolder} />
			</div>
			<div
				className={chrome === undefined || form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="end"
				ref={refs.end}
			>
				{chrome?.end}
			</div>
		</Layout.Header>
	);
}

/** One ref callback per place, telling the bar's state its element (and the bar itself, for the row and the end). */
function placeRefs(
	setPlace: TitleBarState["setPlace"],
	setRow: (element: HTMLElement | null) => void,
	setEnd: (element: HTMLElement | null) => void,
) {
	return {
		title: (element: HTMLElement | null) => setPlace("title", element),
		row: (element: HTMLElement | null) => {
			setRow(element);
			setPlace("row", element);
		},
		end: (element: HTMLElement | null) => {
			setEnd(element);
			setPlace("end", element);
		},
	};
}
