// The title bar's items and title (`TitleBarItem`, `TitleBarTitle`, the chrome's contract's tokens, `/v1/web/chrome`).
// An item renders where it is declared, so it keeps its context: an inert marker there tells the bar its place in tree
// order, and its content renders into a container of its own, which the bar shows in its row or in ⋯
// (`title-bar-fold.ts`). A title renders into the bar's title place, the latest mounted alone. Only the page's top
// view fills the bar: inside a hosted view an item or a title renders nothing, so a pane never puts anything into the
// bar.

import { Heading } from "@earendil-works/elanor-react";
import { createPortal } from "@earendil-works/p4/v1/web";
import { useCommandScopeMark, useHostedView } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import styles from "./title-bar.module.css";
import { useTitleBar } from "./title-bar.tsx";

/** `children` in the title bar (see the file's head). */
export function TitleBarItemPart({ children }: { readonly children: ReactNode }) {
	const { row, mountItem } = useTitleBar();
	const hosted = useHostedView();
	const mark = useCommandScopeMark();
	const drawn = !hosted && row !== null;
	// One container for the item's life: the bar moves it between its row and ⋯, its content staying mounted.
	const [container] = useState(itemContainer);
	const marker = useRef<HTMLTemplateElement>(null);
	useLayoutEffect(() => {
		const at = marker.current;
		if (!drawn || at === null) return;
		const unmount = mountItem({ marker: at, container });
		// The container is drawn in the bar, apart from its screen: a key pressed in it walks from the screen's scope.
		const unmark = mark(container);
		return () => {
			unmark?.();
			unmount();
			container.remove();
		};
	}, [drawn, mountItem, container, mark]);
	if (!drawn) return null;
	return (
		<>
			<template data-title-bar-marker="" ref={marker} />
			{createPortal(children, container)}
		</>
	);
}

/** A new item's container. */
function itemContainer(): HTMLElement {
	const container = document.createElement("div");
	container.className = styles.item ?? "";
	container.dataset.titleBarItem = "";
	return container;
}

/**
 * The page's title in the title bar: `icon`, `title` on the bar's text baseline, `subtitle` under it in a smaller type;
 * the latest shows.
 */
export function TitleBarTitlePart({
	title,
	subtitle,
	icon,
}: {
	readonly title: ReactNode;
	readonly subtitle?: ReactNode;
	readonly icon?: ReactNode;
}) {
	const { titlePlace, title: shown, mountTitle } = useTitleBar();
	const hosted = useHostedView();
	const id = useId();
	// Mounted before paint, so a screen's title replaces the last one in the frame it comes in.
	useLayoutEffect(() => (hosted ? undefined : mountTitle(id)), [hosted, mountTitle, id]);
	if (hosted || titlePlace === null || shown !== id) return null;
	return createPortal(
		<div className={styles.titleBlock} data-title-bar-title="">
			{icon === undefined || icon === null ? null : <span className={styles.icon}>{icon}</span>}
			<span className={styles.titleLine}>
				<Heading className={styles.heading} level={1} size={6}>
					{title}
				</Heading>
			</span>
			{subtitle === undefined || subtitle === null ? null : <span className={styles.subtitle}>{subtitle}</span>}
		</div>,
		titlePlace,
	);
}
