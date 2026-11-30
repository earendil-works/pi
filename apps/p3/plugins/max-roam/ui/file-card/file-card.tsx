import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import styles from "./file-card.module.css";

export interface FileCardRootProps extends useRender.ComponentProps<"article"> {}

/**
 * Something made for the reader as a file (a document, a drawing, a download), shown as one unit in a conversation:
 * one low line of a `FileCard.Icon` (or a small picture of it), its `FileCard.Title` with `FileCard.Meta` (its kind,
 * its size) beside it, and `FileCard.Actions` (download) at the end; a `FileCard.Preview` below shows the thing itself,
 * inside the same frame. The title is what the reader clicks to open it: give it a link (`render={<a href=… />}`).
 */
export function Root({ ref, render, ...props }: FileCardRootProps) {
	return useRender({
		defaultTagName: "article",
		render,
		ref,
		props: mergeProps<"article">({ className: styles.root }, props),
	});
}

export interface FileCardIconProps extends useRender.ComponentProps<"span"> {}

/** What kind of thing it is, as an icon (the child), or a small picture of it (an `img`). Decorative. */
export function Icon({ ref, render, ...props }: FileCardIconProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.icon, "aria-hidden": true }, props),
	});
}

export interface FileCardTitleProps extends useRender.ComponentProps<"span"> {}

/** Its name, on one line (cut off with an ellipsis). Render a link to open it: the link fills the whole card. */
export function Title({ ref, render, ...props }: FileCardTitleProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.title }, props),
	});
}

export interface FileCardMetaProps extends useRender.ComponentProps<"span"> {}

/** What it is, beside its name, quieter: "HTML · version 2", "PNG · 1.2 MB". */
export function Meta({ ref, render, ...props }: FileCardMetaProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.meta }, props),
	});
}

export interface FileCardActionsProps extends useRender.ComponentProps<"div"> {}

/** Buttons at the card's end (icon buttons: open in a tab, download), above the title's link. */
export function Actions({ ref, render, ...props }: FileCardActionsProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.actions }, props),
	});
}

export interface FileCardPreviewProps extends useRender.ComponentProps<"div"> {}

/** The thing itself, below the card's line and as wide as the card (a drawing, a document): part of the same unit. */
export function Preview({ ref, render, ...props }: FileCardPreviewProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.preview }, props),
	});
}
