import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import styles from "./marker.module.css";

export type MarkerState = { readonly active: boolean };

export interface MarkerProps extends useRender.ComponentProps<"div", MarkerState> {
	/** What the marker says is happening now (a summary being written): its words breathe until it is over. */
	readonly active?: boolean | undefined;
}

/**
 * A point in a conversation from which something is different: its context was summarized, a new context began. A
 * line across the conversation with a few words in its middle (the children: text, with an icon before it if
 * wanted), which says "what is above is another chapter". It only marks the point; it is not a control. Renders
 * `data-active`.
 */
export function Marker({ ref, render, active = false, children, ...props }: MarkerProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		state: { active },
		props: mergeProps<"div">(
			{ className: styles.root, children: <span className={styles.label}>{children}</span> },
			props,
		),
	});
}
