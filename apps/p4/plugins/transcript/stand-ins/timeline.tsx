// STAND-IN for Elanor's Timeline (the steps view of Max's Ticker spec; replaced by Elanor's component once it has one):
// steps in order, each with its icon on the left on a line joining the icons; a step is its title on the icon's line
// (with what stays at its end, never cut) and a quieter description below it, each one line cut short with an ellipsis;
// pressed, the step opens (several may be open) to labelled sections lined up with its title. The button is the step's
// words, not its icon. On Base UI's accordion, as p3's `src/ui/timeline` builds it.

import { Accordion } from "@base-ui/react/accordion";
import { ExpandMoreIcon } from "@earendil-works/p4/v1/web";
import type { ComponentProps, ReactNode } from "react";
import styles from "./timeline.module.css";

/** The steps, one under the other (an accordion: several open at once); holds `Item`s. */
export function Root({ className, ...props }: Omit<Accordion.Root.Props, "multiple">) {
	return <Accordion.Root {...props} multiple className={join(styles.root, className)} />;
}

/** How a step stands: `running` (its icon breathes), `failed` (its icon in the negative colour) or `done`. */
export type TimelineStatus = "done" | "running" | "failed";

/** One step: a `Trigger`, then a `Panel` with what it opens to. Renders `data-status`. */
export function Item({ status, className, ...props }: Accordion.Item.Props & { readonly status: TimelineStatus }) {
	return <Accordion.Item {...props} data-status={status} className={join(styles.item, className)} />;
}

/**
 * The step's line: its `icon` outside the button, on the line joining the steps; the button opens and closes the step
 * and holds a `Title`, a `Description`, what stays at the end of the title's line, never cut (`end`: how it ended, the
 * time it took), and a chevron at its end that turns as the step opens.
 */
export function Trigger({
	icon,
	end,
	className,
	children,
	...props
}: Accordion.Trigger.Props & { readonly icon: ReactNode; readonly end?: ReactNode }) {
	return (
		<Accordion.Header className={styles.header}>
			<span className={styles.icon} aria-hidden="true">
				{icon}
			</span>
			<Accordion.Trigger {...props} className={join(styles.trigger, className)}>
				<span className={styles.words}>{children}</span>
				{end === undefined ? null : <span className={styles.end}>{end}</span>}
				<ExpandMoreIcon className={styles.chevron} aria-hidden="true" />
			</Accordion.Trigger>
		</Accordion.Header>
	);
}

/** The step's title: one line, cut short with an ellipsis. */
export function Title({ className, ...props }: ComponentProps<"span">) {
	return <span {...props} className={[styles.title, className].filter(Boolean).join(" ")} />;
}

/** The step's quieter second line: what it was given or made. One line too. */
export function Description({ className, ...props }: ComponentProps<"span">) {
	return <span {...props} className={[styles.description, className].filter(Boolean).join(" ")} />;
}

/** What an open step shows, lined up with its title. */
export function Panel({ className, children, ...props }: Accordion.Panel.Props) {
	return (
		<Accordion.Panel {...props} className={join(styles.panel, className)}>
			<div className={styles.content}>{children}</div>
		</Accordion.Panel>
	);
}

/** A labelled part of an open step, such as its input or its output. */
export function Section({ label, children, ...props }: ComponentProps<"section"> & { readonly label: ReactNode }) {
	return (
		<section {...props} className={styles.section}>
			<span className={styles.label}>{label}</span>
			{children}
		</section>
	);
}

/** A Base UI part's class and the caller's (a class, or a function of the part's state). */
function join<S>(
	own: string | undefined,
	theirs: string | ((state: S) => string | undefined) | undefined,
): string | ((state: S) => string) {
	if (typeof theirs === "function") return (state) => [own, theirs(state)].filter(Boolean).join(" ");
	return [own, theirs].filter(Boolean).join(" ");
}
