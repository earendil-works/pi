// The title bar's items (the tokens are the chrome's contract's, `/v1/web/chrome`): `TitleBarItem`, content for a slot;
// `TitleBarTitle`, what the page shows named (its icon, title, subtitle; the latest mounted shows). An item renders
// where it is declared and portals into its slot in the bar (`title-bar.tsx`), so it keeps its context (a Settings
// route, a sidebar's collapse); between items of one slot, mount order. Only the page's top view fills the bar: an item
// or a title inside a hosted view (a pane's view, `useHostedView`) renders nothing and counts nowhere, so a pane never
// puts anything into the window's bar. With no bar (a whole-page view, the chrome hidden) nothing renders.

import { Heading } from "@earendil-works/elanor-react";
import { createPortal } from "@earendil-works/p4/v1/web";
import { useHostedView } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useId, useLayoutEffect } from "react";
import type { TitleBarSlotName } from "./contract.web.ts";
import styles from "./title-bar.module.css";
import { useTitleBar } from "./title-bar.tsx";

/** `children` in the title bar's `slot` (see the file's head). */
export function TitleBarItemPart({
	slot,
	children,
}: {
	readonly slot: TitleBarSlotName;
	readonly children: ReactNode;
}) {
	const target = useTitleBar().targets[slot];
	const hosted = useHostedView();
	// One wrapper per item, made as the item mounts: its children come and go inside it, so an item's content keeps its
	// place among the slot's items (a portal's new child goes to its container's end, after the items mounted since).
	return hosted || target === null
		? null
		: createPortal(
				<div className={styles.item} data-title-bar-item="">
					{children}
				</div>,
				target,
			);
}

/** The page's title in the title bar: `icon`, `title`, `subtitle` beside it (under it on a phone); the latest shows. */
export function TitleBarTitlePart({
	title,
	subtitle,
	icon,
}: {
	readonly title: ReactNode;
	readonly subtitle?: ReactNode;
	readonly icon?: ReactNode;
}) {
	const bar = useTitleBar();
	const hosted = useHostedView();
	const id = useId();
	const { mountTitle } = bar;
	// Mounted before paint, so a screen's title replaces the last one in the frame it comes in.
	useLayoutEffect(() => (hosted ? undefined : mountTitle(id)), [hosted, mountTitle, id]);
	const target = bar.targets.title;
	if (hosted || target === null || bar.title !== id) return null;
	return createPortal(
		<div className={styles.titleBlock} data-title-bar-title="">
			<span className={styles.titleLine}>
				{icon === undefined || icon === null ? null : <span className={styles.icon}>{icon}</span>}
				<Heading className={styles.heading} level={1} size={6}>
					{title}
				</Heading>
			</span>
			{subtitle === undefined || subtitle === null ? null : <span className={styles.subtitle}>{subtitle}</span>}
		</div>,
		target,
	);
}
