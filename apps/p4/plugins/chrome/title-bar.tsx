// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, the same on a desktop
// and a phone, in an app's window laid into its titlebar area beside the window's controls (frame.module.css). No app
// or view draws a bar of its own; they fill this one with items (`title-bar-items.tsx`: `TitleBarItem`,
// `TitleBarTitle`), which render where they are declared, so they keep their context, and portal into the bar's slot
// they ask for. In order: "leading", the title (the page's icon, title and subtitle; it takes the room left, and its
// empty space drags the window), "trailing". The chrome's own items come first in "leading" (the switcher) and last in
// "trailing" (the statuses, the account), given by the frame; an app that places them itself (`frame: "own"`) gets
// none.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { createContext, type ReactNode, type RefCallback, useCallback, useContext, useMemo, useState } from "react";
import type { TitleBarSlotName } from "./contract.web.ts";
import styles from "./title-bar.module.css";

/** A slot of the bar: one an item asks for, or the title's. */
type BarSlot = TitleBarSlotName | "title";

/** An element per slot; `null` while it isn't drawn. */
type SlotElements = { readonly [S in BarSlot]: HTMLElement | null };

/** The title bar as its items see it: where each slot's items go, and which title shows. */
type TitleBarState = {
	/** The bar's element for each slot; `null`: no bar now (a whole-page view, the chrome hidden). */
	readonly targets: SlotElements;
	/** The title mounted last, by its id: it alone shows. */
	readonly title: string | undefined;
	/** Mounts title `id` (the latest mounted wins); the answer unmounts it. */
	readonly mountTitle: (id: string) => () => void;
	/** The bar's element for `slot`, told by the bar as it draws it, `null` as it goes. */
	readonly setBarSlot: (slot: BarSlot, element: HTMLElement | null) => void;
};

const NO_ELEMENTS: SlotElements = { leading: null, trailing: null, title: null };

/** Outside the chrome's frame: every item renders nothing. */
const NO_BAR: TitleBarState = {
	targets: NO_ELEMENTS,
	title: undefined,
	mountTitle: () => () => {},
	setBarSlot: () => {},
};

const TitleBarContext = createContext<TitleBarState>(NO_BAR);

/** The title bar's state around the frame: its slots' elements and the titles mounted. */
export function TitleBarProvider({ children }: { readonly children: ReactNode }) {
	const [targets, setTargets] = useState(NO_ELEMENTS);
	const [titles, setTitles] = useState<readonly string[]>([]);
	const setBarSlot = useCallback(
		(slot: BarSlot, element: HTMLElement | null) =>
			setTargets((now) => (now[slot] === element ? now : { ...now, [slot]: element })),
		[],
	);
	const mountTitle = useCallback((id: string) => {
		setTitles((now) => [...now, id]);
		return () => setTitles((now) => now.filter((mounted) => mounted !== id));
	}, []);
	const state = useMemo<TitleBarState>(
		() => ({ targets, title: titles.at(-1), mountTitle, setBarSlot }),
		[targets, titles, mountTitle, setBarSlot],
	);
	return <TitleBarContext.Provider value={state}>{children}</TitleBarContext.Provider>;
}

/** The title bar as its items see it. */
export function useTitleBar(): TitleBarState {
	return useContext(TitleBarContext);
}

/** The chrome's own items: first in "leading", last in "trailing". */
export type ChromeItems = { readonly leading: ReactNode; readonly trailing: ReactNode };

/**
 * The bar in the viewport's `form`, with the chrome's own items (`chrome`), none for an app that places them itself.
 * On a desktop the chrome's own trailing items keep to half the bar, so the switcher keeps the other half (a phone's
 * are few, icons).
 */
export function TitleBar({
	form,
	chrome,
}: {
	readonly form: "desktop" | "phone";
	readonly chrome: ChromeItems | undefined;
}) {
	const { setBarSlot } = useTitleBar();
	const refs = useMemo(() => slotRefs(setBarSlot), [setBarSlot]);
	return (
		<Layout.Header data-title-bar="" data-top-bar={form} render={<TopNavigation.Root className={styles.bar} />}>
			<div className={styles.slot} data-title-bar-slot="leading">
				{chrome?.leading}
				<div className={styles.items} ref={refs.leading} />
			</div>
			<div className={styles.title} data-title-bar-slot="title" ref={refs.title} />
			<div
				className={chrome === undefined || form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="trailing"
			>
				<div className={styles.items} ref={refs.trailing} />
				{chrome?.trailing}
			</div>
		</Layout.Header>
	);
}

/** One ref callback per slot, telling the bar's state its element. */
function slotRefs(setBarSlot: TitleBarState["setBarSlot"]): { readonly [S in BarSlot]: RefCallback<HTMLElement> } {
	const ref =
		(slot: BarSlot): RefCallback<HTMLElement> =>
		(element) => {
			setBarSlot(slot, element);
		};
	return { leading: ref("leading"), trailing: ref("trailing"), title: ref("title") };
}
