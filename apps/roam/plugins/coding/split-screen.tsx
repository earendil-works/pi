// The overview stays mounted while a detail opens on the right. A phone detail can render in a portal.

import { useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps, ReactNode } from "react";
import styles from "./coding.module.css";

/** Settings and Inbox share the same two scroll areas and fallback when the rail leaves too little room. */
export function SplitScreen({ children, detail, ...props }: ComponentProps<"div"> & { readonly detail?: ReactNode }) {
	const narrow = useNarrowViewport();
	return (
		<div
			{...props}
			className={`${styles.screen} ${styles.splitScreen}`}
			data-coding-split={detail && !narrow ? "" : undefined}
		>
			{children}
			{detail}
		</div>
	);
}
