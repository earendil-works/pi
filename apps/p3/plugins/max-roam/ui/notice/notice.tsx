import { Collapsible } from "@base-ui/react/collapsible";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { CloseIcon, ExpandMoreIcon } from "@earendil-works/p3/v1/web";
import { IconButton, type IconButtonProps } from "../icon-button/icon-button.tsx";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./notice.module.css";

export type NoticeSemantic = "neutral" | "warning" | "negative";

export type NoticeVariant = "callout" | "line";

export interface NoticeRootProps extends Collapsible.Root.Props {
	/** What kind of thing it tells: something to know (`neutral`), to mind (`warning`), or that went wrong. */
	readonly semantic?: NoticeSemantic | undefined;
	/**
	 * `callout`: a unit of its own, on a fill tinted by its `semantic`, for what the reader should not miss (an
	 * answer that did not come). `line`: no fill, as quiet as the text around it, for a remark (a run was stopped).
	 */
	readonly variant?: NoticeVariant | undefined;
	/** What it tells is still going on (a request being tried again): its title breathes until it is over. */
	readonly active?: boolean | undefined;
}

/**
 * Something the application tells about what is around it: that an answer did not come and why, that a request is
 * being tried again, that something could not start. An icon in the colour of its `semantic` (its first child, an
 * icon component), then a title that alone says what the reader needs to know, and optional `Notice.Actions` at its
 * end. The title is a `Notice.Title`, or, when there is more to read (how to get on, an error's own words), a
 * `Notice.Trigger` that opens a `Notice.Panel` with it: the notice is a collapsible, and `Root` takes one's props
 * (`defaultOpen`, `open`, `onOpenChange`). Renders `data-semantic`, `data-variant` and `data-active`.
 */
export function Root({
	semantic = "neutral",
	variant = "callout",
	active = false,
	className,
	...props
}: NoticeRootProps) {
	return (
		<Collapsible.Root
			{...props}
			data-semantic={semantic}
			data-variant={variant}
			data-active={active ? "" : undefined}
			className={mergeClassName(styles.root, className)}
		/>
	);
}

export interface NoticeTitleProps extends useRender.ComponentProps<"div"> {}

/** What happened, in a few plain words: enough to know what it is without reading further. */
export function Title({ ref, render, ...props }: NoticeTitleProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.title }, props),
	});
}

export type NoticeTriggerProps = Collapsible.Trigger.Props;

/**
 * The title as the button that opens and closes the notice's `Notice.Panel`: as `Notice.Title`, with an arrow after
 * the words that turns when the panel is open.
 */
export function Trigger({ className, children, ...props }: NoticeTriggerProps) {
	return (
		<Collapsible.Trigger {...props} className={mergeClassName(`${styles.title} ${styles.trigger}`, className)}>
			<span>{children}</span>
			<ExpandMoreIcon className={styles.arrow} />
		</Collapsible.Trigger>
	);
}

export type NoticePanelProps = Collapsible.Panel.Props;

/**
 * What there is to read beyond the title, below it and quieter, closed until asked for: how to get on, an error's
 * own words and codes. Its children are paragraphs (`p`) or other blocks, a little apart. Not kept in the page while
 * closed.
 */
export function Panel({ className, children, ...props }: NoticePanelProps) {
	return (
		<Collapsible.Panel {...props} className={mergeClassName(styles.panel, className)}>
			<div className={styles.more}>{children}</div>
		</Collapsible.Panel>
	);
}

export interface NoticeActionsProps extends useRender.ComponentProps<"div"> {}

/**
 * What can be done about it, at the notice's end: a `Button` or two, of the `tertiary` hierarchy and the notice's
 * `semantic`, so they are part of the notice and not a second framed thing inside it.
 */
export function Actions({ ref, render, ...props }: NoticeActionsProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.actions }, props),
	});
}

export interface NoticeCloseProps extends Omit<IconButtonProps, "children" | "aria-label"> {
	/** Its accessible name: "Dismiss" unless said otherwise. */
	readonly "aria-label"?: string | undefined;
}

/**
 * A button that closes the notice, inside `Notice.Actions`, last: for a notice about something that happened (files
 * left out, an upload that failed), which the reader may put away. A notice about a state that lasts (no model) has
 * none: it goes when the state does. A cross in the notice's text colour; under the pointer, the notice's own fill a
 * step deeper. The application removes the notice in `onClick`.
 */
export function Close({ className, "aria-label": label = "Dismiss", ...props }: NoticeCloseProps) {
	return (
		<IconButton {...props} aria-label={label} className={mergeClassName(styles.close, className)}>
			<CloseIcon />
		</IconButton>
	);
}
