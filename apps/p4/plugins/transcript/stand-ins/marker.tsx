// STAND-IN for Elanor's Marker (Max's Marker spec; replaced by Elanor's component once it has one). A few quiet words
// with an icon where something happened to the conversation: with rules across the column where the model's context
// changed ("Context compacted", "Context handed off", "New context", and "Compacting context…" breathing while it
// runs), alone at the start where a run was stopped ("Stopped"). Built from Elanor's `Separator` and tertiary text.

import { Separator } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import styles from "./stand-ins.module.css";

/** A marker: its words and icon, with rules (the context changed) or without (a run's course), breathing while live. */
export function Marker(props: {
	readonly icon: ReactNode;
	readonly children: ReactNode;
	readonly rules: boolean;
	readonly live?: boolean;
}) {
	return (
		<div className={styles.marker} data-transcript-marker="" data-rules={props.rules ? "" : undefined}>
			{props.rules ? <Separator className={styles.rule} /> : null}
			<span className={styles.markerLabel} data-live={props.live === true ? "" : undefined}>
				<span className={styles.markerIcon} aria-hidden="true">
					{props.icon}
				</span>
				<span className={styles.markerWords}>{props.children}</span>
			</span>
			{props.rules ? <Separator className={styles.rule} /> : null}
		</div>
	);
}
