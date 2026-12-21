// The pane layout (`PaneLayout`, the layout plugin's component; target §21): the host's panes, placed by its tree.
// Its form is the viewport's, as the whole page's (known before the first render): splits from 48rem, chips on a
// phone, so a grid nested in a narrow tab on a desktop still splits. Each layout's own id (`data-pane-layout`) scopes
// its drops to its own groups.

import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useId, useLayoutEffect, useRef } from "react";
import type { PaneLayoutProps } from "./contract.web.ts";
import { PaneChips } from "./pane-chips.tsx";
import { bodyOf, usePaneCommands } from "./pane-commands.tsx";
import styles from "./pane-layout.module.css";
import { PaneSplits } from "./pane-splits.tsx";
import { groupOf, type PaneId, zoomedGroup } from "./tree.ts";

/** The layout: split and draggable from 48rem of the viewport, one pane at a time under its chips on a phone. */
export function PaneLayout(props: PaneLayoutProps) {
	const id = useId();
	const root = useRef<HTMLDivElement>(null);
	const narrow = useNarrowViewport();
	usePaneCommands(root, props);
	useFocusFollows(root, props.focused);
	const { tree, focused, onChange } = props;
	const zoomed = zoomedGroup(tree);
	// The focus moved to a pane of another group of this tree: the zoom ends.
	const leftZoom = zoomed !== undefined && focused !== undefined && !zoomed.tabs.includes(focused);
	const inTree = focused !== undefined && groupOf(tree, focused) !== undefined;
	useEffect(() => {
		if (leftZoom && inTree) onChange({ kind: "zoom", pane: null });
	}, [leftZoom, inTree, onChange]);
	return (
		<div className={styles.layout} data-pane-layout={id} data-form={narrow ? "chips" : "split"} ref={root}>
			{narrow ? <PaneChips {...props} root={root} /> : <PaneSplits {...props} root={root} />}
		</div>
	);
}

/**
 * Moves the DOM's focus to the body of `focused` once the host focuses another pane, where the DOM's focus is on nothing
 * or in another pane's body of the layout at `root` (see the file's head); the new pane's body may come in a later
 * render, so the move waits for it while that pane stays focused.
 */
function useFocusFollows(root: RefObject<HTMLDivElement | null>, focused: PaneId | undefined): void {
	const followed = useRef(focused);
	useLayoutEffect(() => {
		const element = root.current;
		if (focused === followed.current || focused === undefined || element === null) return;
		const body = bodyOf(element, focused);
		if (body === undefined) return;
		followed.current = focused;
		const at = document.activeElement;
		const pane = at === null ? null : at.closest("[data-pane-body]");
		const nothing = at === null || at === document.body;
		const another = pane !== null && pane !== body && pane.closest("[data-pane-layout]") === element;
		if (nothing || another) body.focus({ preventScroll: true });
	});
}
