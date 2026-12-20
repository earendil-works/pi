// The built-in `TitleBarView` (target §21 "The chrome") over the model `title-bar.tsx` gathers: the given start items
// in tree order, the page's title where it gives one (the latest mounted, taking only the room the items leave), then
// the end items in tree order, the chrome's statuses, ⋯ and the account (on a phone the statuses grouped, the account
// last). The Pi mark links Home at the start when provided. What doesn't fit folds into ⋯ from the trailing end, the first start item and the
// chrome's own pieces never (`title-bar-fold.ts`, `title-bar-more.tsx`). In the row's form (an app sharing the window's
// top row) the same bar lies over the app's top across the titlebar area's span, its slots alone at the row's ends: it
// places itself on the row (`SharedRow`) and its slots, the title's too, are the chrome's region there
// (`useTitleRowRegion`), so the app keeps out of them. A host's controls over the bar (`HostRegions`) are kept clear
// of by the fold, which moves the pieces past them.

import { Layout, TopNavigation } from "@earendil-works/elanor-react";
import { useContext, useLayoutEffect, useMemo, useState } from "react";
import type { TitleBarViewProps } from "./contract.web.ts";
import styles from "./title-bar.module.css";
import { BarRow, useTitleBar } from "./title-bar.tsx";
import { useFold } from "./title-bar-fold.ts";
import { MoreItems } from "./title-bar-more.tsx";
import { useTitleRowRegion } from "./title-row.ts";
import top from "./top-bar.module.css";

/** The built-in bar over its model (see the file's head). */
export function TitleBarViewImpl({ form, items, title, plugins, connection, account, home }: TitleBarViewProps) {
	const { host, regions, items: mounted, row, setRow, titlePlace } = useTitleBar();
	const sharedRow = useContext(BarRow);
	const standalone = form === "phone" && host === "browser";
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [itemsSlot, setItemsSlot] = useState<HTMLElement | null>(null);
	const [ending, setEnding] = useState<HTMLElement | null>(null);
	const [endRow, setEndRow] = useState<HTMLElement | null>(null);
	// The items the model gives, as the bar mounted them (an entry is the item the bar keeps: by identity).
	const kept = useMemo(() => {
		const given = new Set(items);
		return mounted.filter((item) => given.has(item));
	}, [items, mounted]);
	const folded = useFold({
		elements: { header, title: titlePlace, starting: itemsSlot, start: row, end: endRow, holder, ending },
		items: kept,
		regions,
	});
	const more = <MoreItems folded={folded} form={form === "phone" ? "phone" : "desktop"} />;
	useLayoutEffect(
		() => (sharedRow === null || header === null ? undefined : sharedRow.place(header, regions)),
		[sharedRow, header, regions],
	);
	// The chrome's region in the shared row: its items and its end items, each where it shows (the title's place marks
	// its own).
	useTitleRowRegion(itemsSlot);
	useTitleRowRegion(ending);
	return (
		<Layout.Header
			data-title-bar=""
			data-framed-bar={host === "framed" ? "" : undefined}
			data-standalone-phone-bar={standalone ? "" : undefined}
			data-top-bar={form}
			ref={setHeader}
			render={<TopNavigation.Root className={styles.bar} />}
		>
			<div className={styles.slot} data-title-bar-slot="items" ref={setItemsSlot}>
				{home}
				<div className={styles.row} data-title-bar-row="" ref={setRow} />
				<div hidden ref={setHolder} />
			</div>
			{title}
			<div
				className={form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="end"
				ref={setEnding}
			>
				<div className={styles.row} data-title-bar-row="" ref={setEndRow} />
				{form === "phone" ? (
					<>
						<div className={top.statuses}>
							{plugins}
							{connection}
						</div>
						{more}
						{account}
					</>
				) : (
					<>
						{plugins}
						{connection}
						{more}
						{account}
					</>
				)}
			</div>
		</Layout.Header>
	);
}
