// The window's title bar (target §21 "The chrome"): the chrome's one row at the window's top, desktop and phone, its
// state (the items and titles the page mounts, `title-bar-items.tsx`) and its model (`TitleBarViewProps`: the items,
// the title's place, the chrome's end pieces), drawn by the `TitleBarView` token (the built-in `title-bar-view.tsx`, or
// a plugin's replacement). No app or view draws a bar of its own: they may put items and a title in this one. The chrome
// names nothing itself: no app, no title of its own.

import type { PluginsStatus } from "@earendil-works/pi-roam/v1/control";
import { homePath, LinkBase, PiMark, useLinkHref, useMessages, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { createContext, type ReactNode, useCallback, useContext, useLayoutEffect, useMemo, useState } from "react";
import { BarAccount, PhoneBarAccount } from "./account.tsx";
import { SharedPhoneBar } from "./chrome-choice.ts";
import { ConnectionStatus } from "./connection.tsx";
import {
	HostKeepsSignIn,
	HostPhoneRail,
	type PhoneNavigation,
	TitleBarView,
	type TitleBarViewProps,
} from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PhoneMenu } from "./phone-bar.tsx";
import { PluginsChip } from "./plugins-chip.tsx";
import type { SharedRow } from "./shared-row.ts";
import styles from "./title-bar.module.css";
import type { BarItem } from "./title-bar-fold.ts";
import { TitlePlace } from "./title-bar-items.tsx";
import { TitleBarViewImpl } from "./title-bar-view.tsx";

/** The title bar as its items and titles see it: where they go, the items mounted, and which title shows. */
type TitleBarState = {
	readonly host: "browser" | "framed" | "native";
	/** The host's left slot on a phone, and the drawing app's controls, if any. */
	readonly left: number | null;
	readonly span: HTMLElement | null;
	readonly setSpan: (element: HTMLElement | null) => void;
	readonly navigation: PhoneNavigation | undefined;
	/** Whether a bar is drawn: none for a whole-page view or with the chrome hidden, and no item or title renders. */
	readonly shown: boolean;
	/** Says whether a bar is drawn: the bar, as it mounts and goes. */
	readonly setShown: (shown: boolean) => void;
	/** The built-in bar's row for the items; `null` while it isn't drawn. */
	readonly row: HTMLElement | null;
	/** The bar's place for the title; `null` while it isn't drawn. */
	readonly titlePlace: HTMLElement | null;
	/** The items mounted, in mount order (the built-in bar sorts them by tree order). */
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
	shown: false,
	setShown: () => {},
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
	const [shown, setShown] = useState(false);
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
			shown,
			setShown,
			row,
			titlePlace,
			items,
			mountItem,
			title,
			mountTitle,
			setRow,
			setTitlePlace,
		}),
		[host, left, span, navigation, shown, row, titlePlace, items, mountItem, title, mountTitle],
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
export type BarForm = TitleBarViewProps["form"];

/** The top row the bar shares with an app (`"row"` form), which the built-in view places itself on; `null`: none. */
export const BarRow = createContext<SharedRow | null>(null);

/**
 * The bar in the viewport's `form`: its model (the items mounted, the title's place, the chrome's end pieces, with the
 * owner's Plugins status `chip`, and the Pi mark to Home at its start unless the app or the host draws its own way
 * there: `ownWay`, an app sharing the top row, whose rail has it; a host's own Home button), drawn by `TitleBarView`. While it is mounted the page's
 * items and title render.
 */
export function TitleBar({
	form,
	chip,
	row,
	ownWay,
}: {
	readonly form: BarForm;
	readonly chip: PluginsStatus;
	readonly row: SharedRow | null;
	readonly ownWay: boolean;
}) {
	const { host, items, left, navigation, setShown } = useTitleBar();
	// Every host (the Radius shell, the macOS and Windows apps) draws its own Home button beside the page, so a second
	// way Home here would be a duplicate. Pi's own Home mark is only for a browser tab, where nothing else leads Home
	// from an app without a rail. The coding app's rail keeps its own mark in a host too: it is not this one.
	const ownHome = ownWay || form === "row" || left !== null || host !== "browser";
	useLayoutEffect(() => {
		setShown(true);
		return () => setShown(false);
	}, [setShown]);
	const plugins = chip.kind === "none" ? null : <PluginsChip compact={form === "phone"} state={chip} />;
	const account =
		form !== "phone" ? (
			<BarAccount />
		) : left === null ? (
			<PhoneBarAccount mark={host === "browser" ? "initial" : "icon"} />
		) : (
			<PhoneMenu navigation={navigation} />
		);
	return (
		<BarRow.Provider value={row}>
			<TitleBarView
				account={account}
				BuiltIn={TitleBarViewImpl}
				connection={CONNECTION}
				form={form}
				home={ownHome ? null : <HomeMark />}
				items={items}
				plugins={plugins}
				title={TITLE}
			/>
		</BarRow.Provider>
	);
}

const CONNECTION = <ConnectionStatus />;

/** The Pi mark at the bar's start, a link to Home, named so. */
function HomeMark() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<a aria-label={t("home")} className={styles.home} data-title-bar-home="" href={href(homePath([]))}>
			<PiMark size={20} />
		</a>
	);
}

const TITLE = <TitlePlace />;
