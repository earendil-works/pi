import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { type KeyboardEvent, type TransitionEvent, useEffect, useState } from "react";
import styles from "./side-panel.module.css";

/** A closed panel's content is gone at the latest this long (ms) after it closed: longer than its way out. */
const GONE_AFTER = 1000;

export interface SidePanelRootProps extends useRender.ComponentProps<"aside"> {
	/** Whether the panel is there. It comes in and goes by itself when this changes. */
	readonly open: boolean;
	/** Called when the person closes the panel from inside it (Escape). */
	readonly onClose?: (() => void) | undefined;
}

/**
 * A panel beside the main content, at its end, for more about something in it without leaving it: both stay in view
 * and in use. It comes in from the edge while the content beside it makes room, and goes the same way; its own
 * content keeps its width all along, so nothing in it moves while it does. Put it after the main content in a row
 * (a flex container); it is as tall as that row. Its content is only there while it is open or on its way out.
 * Contains a `SidePanel.Header` and a `SidePanel.Body`; needs an accessible name (`aria-label`, or
 * `aria-labelledby` its title). Renders `data-open`.
 */
export function Root({ ref, render, open, onClose, children, ...props }: SidePanelRootProps) {
	// Its content stays while it goes, and is gone once it has.
	const [present, setPresent] = useState(open);
	if (open && !present) setPresent(true);
	const gone = (event: TransitionEvent<HTMLElement>): void => {
		if (event.target === event.currentTarget && !open && /^(inline-size|width)$/.test(event.propertyName))
			setPresent(false);
	};
	// Where it goes at once (reduced motion), no transition ends: its content goes a moment after it closed.
	useEffect(() => {
		if (open) return;
		const timer = setTimeout(() => setPresent(false), GONE_AFTER);
		return () => clearTimeout(timer);
	}, [open]);
	const key = (event: KeyboardEvent<HTMLElement>): void => {
		if (event.key !== "Escape" || event.defaultPrevented) return;
		event.stopPropagation();
		onClose?.();
	};
	return useRender({
		defaultTagName: "aside",
		render,
		ref,
		state: { open },
		props: mergeProps<"aside">(
			{
				className: styles.root,
				// Closed, or closing: nothing in it takes the focus or a press.
				inert: !open,
				onTransitionEnd: gone,
				onTransitionCancel: gone,
				onKeyDown: key,
				children: present ? <div className={styles.panel}>{children}</div> : null,
			},
			props,
		),
	});
}

export interface SidePanelHeaderProps extends useRender.ComponentProps<"div"> {}

/** The top of the panel: a `SidePanel.Title` and, at the end, what closes it (an `IconButton`). */
export function Header({ ref, render, ...props }: SidePanelHeaderProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.header }, props),
	});
}

export interface SidePanelTitleProps extends useRender.ComponentProps<"h2"> {}

/** The panel's title. Renders an `h2`; give it an `id` to name the panel by (`aria-labelledby`). */
export function Title({ ref, render, ...props }: SidePanelTitleProps) {
	return useRender({
		defaultTagName: "h2",
		render,
		ref,
		props: mergeProps<"h2">({ className: styles.title }, props),
	});
}

export interface SidePanelBodyProps extends useRender.ComponentProps<"div"> {}

/** The panel's content, which scrolls when it is longer than the panel. */
export function Body({ ref, render, ...props }: SidePanelBodyProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.body }, props),
	});
}
