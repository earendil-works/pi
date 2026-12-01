// The pane layout (`PaneLayout`, the layout plugin's component; target §21): the host's panes by id and a tree
// (`tree.ts`) of splits and tab groups that says where each one is. Its form follows its own width, not the window's
// (a `ResizeObserver` on its root; 48rem of it): splits and tab groups (`pane-splits.tsx`) or, narrower, one pane at a
// time under a row of chips (`pane-chips.tsx`), so a grid nested in a narrow tab shows chips. Each layout has an id of
// its own (`data-pane-layout`), which scopes its drops to its own groups.

import { useEffect, useId, useRef, useState } from "react";
import type { PaneLayoutProps } from "./contract.web.ts";
import { PaneChips } from "./pane-chips.tsx";
import styles from "./pane-layout.module.css";
import { PaneSplits } from "./pane-splits.tsx";

/** The layout: split and draggable from 48rem of its own width, one pane at a time under its chips below. */
export function PaneLayout(props: PaneLayoutProps) {
	const id = useId();
	const root = useRef<HTMLDivElement>(null);
	const wide = useWide(root);
	return (
		<div className={styles.layout} data-pane-layout={id} data-form={wide ? "split" : "chips"} ref={root}>
			{wide ? <PaneSplits {...props} root={root} /> : <PaneChips {...props} root={root} />}
		</div>
	);
}

/** Whether `root` is at least 48rem wide (the root font size's), following its size. */
function useWide(root: { readonly current: HTMLElement | null }): boolean {
	const [wide, setWide] = useState(true);
	useEffect(() => {
		const element = root.current;
		if (element === null) return;
		const observer = new ResizeObserver(([entry]) => {
			const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
			if (entry !== undefined) setWide(entry.contentRect.width >= WIDE_REM * rem);
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [root]);
	return wide;
}

/** The width (rem) from which a layout splits. */
const WIDE_REM = 48;
