// The title bar's items (`TitleBarItem`, the chrome's contract's token, `/v1/web/chrome`).
// An item renders where it is declared, so it keeps its context: an inert marker there tells the bar its place in tree
// order, and its content renders into a container of its own, which the bar shows in its row or in ⋯
// (`title-bar-fold.ts`). Only the page's top view fills the bar: inside a hosted view an item renders nothing, so a
// pane never puts anything into the bar.

import { createPortal } from "@earendil-works/p4/v1/web";
import { useCommandScopeMark, useHostedView } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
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
