import { Accordion } from "@base-ui/react/accordion";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { ExpandMoreIcon } from "@earendil-works/p3/v1/web";
import type { ReactNode } from "react";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./timeline.module.css";

export type TimelineRootProps = Omit<Accordion.Root.Props, "multiple">;

/**
 * Steps in order, one under the other, each with its icon on the left; a line joins the icons from one step to the
 * next. A step is a line of title and a line of detail; pressed, it opens to show more (an accordion: several may be
 * open). Contains `Timeline.Item`s.
 */
export function Root({ className, ...props }: TimelineRootProps) {
	return <Accordion.Root {...props} multiple className={mergeClassName(styles.root, className)} />;
}

export type TimelineStatus = "done" | "running" | "failed";

export interface TimelineItemProps extends Accordion.Item.Props {
	/** `running`: the step is under way (its icon breathes); `failed`: it went wrong (its icon in the negative colour). */
	readonly status?: TimelineStatus | undefined;
}

/** One step: a `Timeline.Trigger`, and a `Timeline.Panel` with what it opens to. Renders `data-status`. */
export function Item({ status = "done", className, ...props }: TimelineItemProps) {
	return <Accordion.Item {...props} data-status={status} className={mergeClassName(styles.item, className)} />;
}

export interface TimelineTriggerProps extends Accordion.Trigger.Props {
	/** The step's icon, on the left, on the line that joins the steps: outside the button, which is the step's words. */
	readonly icon: ReactNode;
}

/**
 * The step's line: its icon, and the button that opens and closes the step, which holds a `Timeline.Title` on the
 * icon's line, a `Timeline.Description` below it, and a chevron at its end that turns as the step opens.
 */
export function Trigger({ icon, className, children, ...props }: TimelineTriggerProps) {
	return (
		<Accordion.Header className={styles.header}>
			<span className={styles.icon} aria-hidden="true">
				{icon}
			</span>
			<Accordion.Trigger {...props} className={mergeClassName(styles.trigger, className)}>
				<span className={styles.words}>{children}</span>
				<ExpandMoreIcon className={styles.chevron} aria-hidden="true" />
			</Accordion.Trigger>
		</Accordion.Header>
	);
}

export interface TimelineTitleProps extends useRender.ComponentProps<"span"> {}

/** The step's title: one line, cut short with an ellipsis when it is longer. */
export function Title({ ref, render, ...props }: TimelineTitleProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.title }, props),
	});
}

export interface TimelineDescriptionProps extends useRender.ComponentProps<"span"> {}

/** A quieter second line: what the step was given or made (its input, its content). One line too. */
export function Description({ ref, render, ...props }: TimelineDescriptionProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.description }, props),
	});
}

export interface TimelinePanelProps extends Accordion.Panel.Props {}

/** What an open step shows, lined up with its title. */
export function Panel({ className, children, ...props }: TimelinePanelProps) {
	return (
		<Accordion.Panel {...props} className={mergeClassName(styles.panel, className)}>
			<div className={styles.content}>{children}</div>
		</Accordion.Panel>
	);
}

export interface TimelineSectionProps extends useRender.ComponentProps<"section"> {
	/** What the section is ("Input", "Output"). */
	readonly label: ReactNode;
}

/** A labelled part of an open step, such as its input or its output. */
export function Section({ ref, render, label, children, ...props }: TimelineSectionProps) {
	return useRender({
		defaultTagName: "section",
		render,
		ref,
		props: mergeProps<"section">(
			{
				className: styles.section,
				children: (
					<>
						<span className={styles.label}>{label}</span>
						{children}
					</>
				),
			},
			props,
		),
	});
}
