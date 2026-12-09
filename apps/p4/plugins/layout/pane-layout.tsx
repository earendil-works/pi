// The pane layout (`PaneLayout`, the layout plugin's component; target §21): the host's panes by id and a tree
// (`tree.ts`) of splits and tab groups that says where each one is. Its form is the viewport's, as the whole page's
// (`useNarrowViewport`, known before the first render): splits and tab groups (`pane-splits.tsx`) from 48rem, one pane
// at a time under a row of chips (`pane-chips.tsx`) on a phone, so a grid nested in a narrow tab on a desktop still
// splits. Each layout has an id of its own (`data-pane-layout`), which scopes its drops to its own groups.

import { useNarrowViewport } from "@earendil-works/p4/v1/web";
import { useId, useRef } from "react";
import type { PaneLayoutProps } from "./contract.web.ts";
import { PaneChips } from "./pane-chips.tsx";
import styles from "./pane-layout.module.css";
import { PaneSplits } from "./pane-splits.tsx";

/** The layout: split and draggable from 48rem of the viewport, one pane at a time under its chips on a phone. */
export function PaneLayout(props: PaneLayoutProps) {
	const id = useId();
	const root = useRef<HTMLDivElement>(null);
	const narrow = useNarrowViewport();
	return (
		<div className={styles.layout} data-pane-layout={id} data-form={narrow ? "chips" : "split"} ref={root}>
			{narrow ? <PaneChips {...props} root={root} /> : <PaneSplits {...props} root={root} />}
		</div>
	);
}
