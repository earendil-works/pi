// The built-in `TitleBarView` (target §21 "The chrome") over the model `title-bar.tsx` gathers: the given items in
// tree order with ⋯ for those that don't fit (`title-bar-fold.ts`, `title-bar-more.tsx`), the page's title where it
// gives one (the latest mounted, taking only the room the items leave), then the chrome's end pieces (the statuses and
// the account, never folded; on a phone the statuses grouped, the account or the shared bar's menu after them), and at
// its start the Pi mark to Home where the model gives it. In
// the row's form (an app sharing the window's top row) the same bar lies over the app's top across the titlebar area's
// span, its slots alone at the row's right end: it places itself on the row (`SharedRow`) and its slots, the title's
// too, are the chrome's region there (`useTitleRowRegion`), so the app keeps out of them. In a phone bar shared with the
// host, the app's rail button (`usePhoneNavigation`), else ⋯, takes the host's left slot.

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
	const { host, left, span, setSpan, navigation, items: mounted, row, setRow } = useTitleBar();
	const sharedRow = useContext(BarRow);
	const shared = form === "phone" && left !== null;
	const standalone = form === "phone" && !shared && host === "browser";
	const [header, setHeader] = useState<HTMLElement | null>(null);
	const [holder, setHolder] = useState<HTMLElement | null>(null);
	const [itemsSlot, setItemsSlot] = useState<HTMLElement | null>(null);
	const [ending, setEnding] = useState<HTMLElement | null>(null);
	const [panel, setPanel] = useState<HTMLElement | null>(null);
	// The items the model gives, as the bar mounted them (an entry is the item the bar keeps: by identity).
	const kept = useMemo(() => {
		const given = new Set(items);
		return mounted.filter((item) => given.has(item));
	}, [items, mounted]);
	const folded = useFold({ elements: { header, row, holder, end: ending, panel, span }, items: kept });
	// Without a sidebar the host's left slot can take More, even when the statuses and menu fill the centre.
	const moreOnLeft = shared && navigation === undefined;
	const more = <MoreItems folded={folded} form={form === "phone" ? "phone" : "desktop"} onPanel={setPanel} />;
	useLayoutEffect(
		() => (sharedRow === null || header === null ? undefined : sharedRow.place(header)),
		[sharedRow, header],
	);
	// The chrome's region in the shared row: its items and its end items, each where it shows (the title's place marks
	// its own).
	useTitleRowRegion(itemsSlot);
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
			) : (
				home
			)}
			<div className={styles.slot} data-title-bar-slot="items" ref={setItemsSlot}>
				<div className={styles.row} ref={setRow} />
				{moreOnLeft ? null : more}
				<div hidden ref={setHolder} />
			</div>
			{title}
			<div
				className={form === "phone" ? styles.slot : `${styles.slot} ${styles.bounded}`}
				data-title-bar-slot="end"
				ref={setEnding}
			>
				{form === "phone" ? (
					<>
						<div className={top.statuses}>
							{plugins}
							{connection}
						</div>
						{left === null ? (
							account
						) : (
							<div className={top.span} ref={setSpan}>
								{account}
							</div>
						)}
					</>
				) : (
					<>
						{plugins}
						{connection}
						{account}
					</>
				)}
			</div>
		</Layout.Header>
	);
}
