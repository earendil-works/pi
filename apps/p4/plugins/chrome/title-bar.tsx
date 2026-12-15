// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, desktop and phone.
// No app or view draws a bar of its own: they may put items in this one (`title-bar-items.tsx`). The row: the page's
// items in tree order with ⋯ for those that don't fit (`title-bar-fold.ts`, `title-bar-more.tsx`), then the chrome's
// end items (the statuses and the account, never folded). It names nothing: no title, no app.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from "react";
import styles from "./title-bar.module.css";
import { type BarItem, useFold } from "./title-bar-fold.ts";
import { MoreItems } from "./title-bar-more.tsx";

/** The title bar as its items see it: where they go and the items mounted. */
type TitleBarState = {
	/** The bar's row for the items; `null`: no bar now (a whole-page view, the chrome hidden). */
	readonly row: HTMLElement | null;
	/** The items mounted, in mount order (the bar sorts them by tree order). */
	readonly items: readonly BarItem[];
	/** Mounts `item`; the answer unmounts it. */
	readonly mountItem: (item: BarItem) => () => void;
	/** The bar's row, told by the bar as it draws it, `null` as it goes. */
	readonly setRow: (element: HTMLElement | null) => void;
};

/** Outside the chrome's frame: every item renders nothing. */
const NO_BAR: TitleBarState = { row: null, items: [], mountItem: () => () => {}, setRow: () => {} };

const TitleBarContext = createContext<TitleBarState>(NO_BAR);

/** The title bar's state around the frame: its row and the items mounted. */
export function TitleBarProvider({ children }: { readonly children: ReactNode }) {
	const [row, setRow] = useState<HTMLElement | null>(null);
	const [items, setItems] = useState<readonly BarItem[]>([]);
	const mountItem = useCallback((item: BarItem) => {
		setItems((now) => [...now, item]);
		return () => setItems((now) => now.filter((mounted) => mounted !== item));
	}, []);
	const state = useMemo<TitleBarState>(() => ({ row, items, mountItem, setRow }), [row, items, mountItem]);
	return <TitleBarContext.Provider value={state}>{children}</TitleBarContext.Provider>;
}

/** The title bar as its items see it. */
export function useTitleBar(): TitleBarState {
	return useContext(TitleBarContext);
}

/**
 * The bar in the viewport's `form`, with the chrome's own items at its `end`. On a desktop the end keeps to half the
 * bar (a phone's are few, icons).
 */
export function TitleBar({ form, end }: { readonly form: "desktop" | "phone"; readonly end: ReactNode }) {
	const { items, setRow } = useTitleBar();
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [ending, setEnding] = useState<HTMLElement | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	const [row, setOwnRow] = useState<HTMLElement | null>(null);
	// The row told to the items' state and kept for the fold.
	const rowRef = useCallback(
		(element: HTMLElement | null) => {
			setOwnRow(element);
			setRow(element);
		},
		[setRow],
	);
	const folded = useFold({ elements: { header, row, holder, end: ending, panel }, items });
	return (
		<Layout.Header
			data-title-bar=""
			data-top-bar={form}
			ref={setHeader}
			render={<TopNavigation.Root className={styles.bar} />}
		>
			<div className={styles.slot} data-title-bar-slot="items">
				<div className={styles.row} ref={rowRef} />
				<MoreItems folded={folded} form={form} onPanel={setPanel} />
				<div hidden ref={setHolder} />
			</div>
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
