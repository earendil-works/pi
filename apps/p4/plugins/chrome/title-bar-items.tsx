// The title bar's items and title (`TitleBarItem`, `TitleBarTitle`, the chrome's contract's tokens, `/v1/web/chrome`).
// An item renders where it is declared, so it keeps its context: an inert marker there tells the bar its place in tree
// order, and its content renders into a container of its own, which the bar shows at its start or end or holds hidden
// while folded into ⋯ (`title-bar-fold.ts`, its menu entry the latest `menu` given), or wherever a replaced bar view
// renders the item's `node` (`ItemPlace`). A title renders into
// the bar's title place (`TitlePlace`, where the bar's view puts it), the latest mounted alone. Only the page's top
// view fills the bar, and only while a bar is drawn: inside a hosted view an item or a title renders nothing, so a pane
// never puts anything into the bar.

import { Heading } from "@earendil-works/elanor-react";
import { createPortal } from "@earendil-works/p4/v1/web";
import { useCommandScopeMark, useHostedView } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import type { TitleBarMenuEntry, TitleBarPlace } from "./contract.web.ts";
import styles from "./title-bar.module.css";
import { useTitleBar } from "./title-bar.tsx";
import { useTitleRowRegion } from "./title-row.ts";

/** `children` in the title bar at `place`, `menu` its entry in ⋯ while folded (see the file's head). */
export function TitleBarItemPart({
	id,
	place = "start",
	menu,
	children,
}: {
	readonly id?: string;
	readonly place?: TitleBarPlace;
	readonly menu?: TitleBarMenuEntry;
	readonly children: ReactNode;
}) {
	const { shown, mountItem } = useTitleBar();
	const hosted = useHostedView();
	const mark = useCommandScopeMark();
	const drawn = !hosted && shown;
	// One container for the item's life: the bar moves it between its row and ⋯, its content staying mounted; a view
	// placing the item elsewhere renders its `node`, which takes the container there.
	const [container] = useState(itemContainer);
	const [node] = useState(() => <ItemPlace container={container} />);
	const marker = useRef<HTMLTemplateElement>(null);
	// The latest entry, read as ⋯ draws its menu: a new one each render mounts the item anew in no bar.
	const entry = useRef(menu);
	entry.current = menu;
	const [readEntry] = useState(() => () => entry.current);
	const key = useId();
	useLayoutEffect(() => {
		const at = marker.current;
		if (!drawn || at === null) return;
		const unmount = mountItem({ id, key, place, node, marker: at, container, menu: readEntry });
		// The container is drawn in the bar, apart from its screen: a key pressed in it walks from the screen's scope.
		const unmark = mark(container);
		return () => {
			unmark?.();
			unmount();
			container.remove();
		};
	}, [drawn, mountItem, id, key, place, node, container, mark, readEntry]);
	if (!drawn) return null;
	return (
		<>
			<template data-title-bar-marker="" ref={marker} />
			{createPortal(children, container)}
		</>
	);
}

/** Where a view places an item outside the built-in row: the item's container, moved in while this is mounted. */
function ItemPlace({ container }: { readonly container: HTMLElement }) {
	const [place, setPlace] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => {
		if (place === null) return;
		place.append(container);
		return () => {
			if (container.parentElement === place) container.remove();
		};
	}, [place, container]);
	return <span className={styles.place} data-title-bar-place="" ref={setPlace} />;
}

/** The place the page's title shows in (`TitleBarViewProps.title`), the chrome's region in a shared row. */
export function TitlePlace() {
	const { titlePlace, setTitlePlace } = useTitleBar();
	useTitleRowRegion(titlePlace);
	return <div className={styles.title} data-title-bar-slot="title" ref={setTitlePlace} />;
}

/** A new item's container. */
function itemContainer(): HTMLElement {
	const container = document.createElement("div");
	container.className = styles.item ?? "";
	container.dataset.titleBarItem = "";
	return container;
}

/**
 * The page's title in the title bar: `icon`, `title`, `subtitle`; the latest shows.
 */
export function TitleBarTitlePart({
	title,
	render,
	subtitle,
	icon,
}: {
	readonly title: ReactNode;
	readonly render?: (heading: ReactNode) => ReactNode;
	readonly subtitle?: ReactNode;
	readonly icon?: ReactNode;
}) {
	const { titlePlace, title: shown, mountTitle } = useTitleBar();
	const hosted = useHostedView();
	const id = useId();
	// Mounted before paint, so a screen's title replaces the last one in the frame it comes in.
	useLayoutEffect(() => (hosted ? undefined : mountTitle(id)), [hosted, mountTitle, id]);
	if (hosted || titlePlace === null || shown !== id) return null;
	const heading = (
		<div className={styles.titleBlock} data-title-bar-title="">
			{icon === undefined || icon === null ? null : <span className={styles.icon}>{icon}</span>}
			<span className={styles.titleLine}>
				<Heading className={styles.heading} level={1} size={6}>
					{title}
				</Heading>
			</span>
			{subtitle === undefined || subtitle === null ? null : (
				<span className={styles.subtitle} data-title-bar-subtitle="">
					{subtitle}
				</span>
			)}
		</div>
	);
	return createPortal(render === undefined ? heading : render(heading), titlePlace);
}
