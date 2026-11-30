import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import { Prose, Text } from "@earendil-works/elanor-react";
import type { CSSProperties } from "react";
import { Skeleton as TextSkeleton } from "../skeleton/skeleton.tsx";
import { classes } from "../utils/class-names.ts";
import styles from "./message.module.css";

/**
 * Who a message is from: the reader (`user`), another person (`other`), another agent writing to the model as a person
 * would (`agent`: a subagent, the agent of another conversation), the model, or the app itself (failures, markers).
 */
export type MessageFrom = "user" | "other" | "agent" | "assistant" | "system";

export type MessageRootState = { readonly from: MessageFrom };

export interface MessageRootProps extends useRender.ComponentProps<"article", MessageRootState> {
	/**
	 * Sets the message's look: what is said to the model is a bubble, the reader's own at the end side and anyone
	 * else's (another person's, another agent's) at the start side, named in a `Message.Meta`; the model's own
	 * messages read as page text.
	 */
	readonly from?: MessageFrom;
	/**
	 * When the message was sent, as shown (`label`, "14:32") and as a machine reads it (`dateTime`, ISO). In a bubble
	 * it stands in the bubble's lower end corner, on the line of the text's end where that has room, else on a line
	 * of its own below it, as chat apps do.
	 */
	readonly time?: { readonly label: string; readonly dateTime: string } | undefined;
}

/**
 * One message of a conversation. Contains an optional `Message.Meta` and its content: `Message.Body` parts for plain
 * text, `Markdown` for formatted text, tool calls. Renders `data-from` with its sender, and `data-time` with a
 * `time`.
 */
export function Root({ ref, render, from = "assistant", time, children, style, ...props }: MessageRootProps) {
	return useRender({
		defaultTagName: "article",
		render,
		ref,
		state: { from },
		props: mergeProps<"article">(
			{
				className: styles.root,
				// The room the time takes at the end of the text: the same words, unseen (message.module.css).
				style: time ? ({ "--message-time": JSON.stringify(time.label) } as CSSProperties) : undefined,
				children: (
					<>
						{children}
						{time && <Time dateTime={time.dateTime}>{time.label}</Time>}
					</>
				),
			},
			{ ...props, ...(style ? { style } : {}) },
		),
	});
}

export interface MessageMetaProps extends useRender.ComponentProps<"header"> {}

/** A secondary line above the body: the author, the time, the model. */
export function Meta({ ref, render, ...props }: MessageMetaProps) {
	return useRender({
		defaultTagName: "header",
		render,
		ref,
		props: mergeProps<"header">({ className: styles.meta }, props),
	});
}

export interface MessageBodyProps extends useRender.ComponentProps<"div"> {
	/** `thinking` shows the model's reasoning, quieter than its answer. */
	readonly variant?: "text" | "thinking";
}

/** Plain text of the message, with its line breaks kept. For formatted text, put `Markdown` in the message instead. */
export function Body({ ref, render, variant = "text", ...props }: MessageBodyProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: classes(styles.body, variant === "thinking" && styles.thinking) }, props),
	});
}

export interface MessageFootProps extends useRender.ComponentProps<"div"> {}

/**
 * A line below a message, about all of it: `Message.Actions` at its start and a `Message.Time` at its end. It stands
 * apart from the message (16px to its icons; less on a touch screen, whose targets hang over the room), so it reads
 * as the message's foot and not as its last line. Put it right after the `Message.Root`, not in it.
 */
export function Foot({ ref, render, ...props }: MessageFootProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.foot }, props),
	});
}

export interface MessageActionsProps extends useRender.ComponentProps<"div"> {}

/**
 * What can be done with a message, in its `Message.Foot`: `IconButton`s of hierarchy `quiet` (Elanor's `CopyButton`
 * rendered as one). On a touch screen their targets overlap and hang over the line's ends, so the icons stand as
 * close as with a mouse, the first at the line's start.
 */
export function Actions({ ref, render, ...props }: MessageActionsProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		props: mergeProps<"div">({ className: styles.actions }, props),
	});
}

export interface MessageTimeProps extends useRender.ComponentProps<"time"> {}

/**
 * When a message was sent, quiet (tertiary text, secondary colour): the time as shown (the children, "14:32") and as
 * a machine reads it (`dateTime`, ISO). A bubble shows its own (`Message.Root`'s `time`); this is for a
 * `Message.Foot`.
 */
export function Time({ ref, render, ...props }: MessageTimeProps) {
	return useRender({
		defaultTagName: "time",
		render,
		ref,
		props: mergeProps<"time">({ className: styles.time }, props),
	});
}

export interface MessageSkeletonProps extends Omit<useRender.ComponentProps<"div", MessageRootState>, "children"> {
	/** Whose message it stands for: a bubble at its side, or the model's text across the conversation. */
	readonly from?: MessageFrom;
	/**
	 * The message's paragraphs, each a list of its lines' lengths as CSS lengths: `["100%", "96%", "58%"]` for three
	 * lines of the model's text. In a bubble, which is as wide as its content, give them in characters (`"34ch"`).
	 */
	readonly paragraphs: readonly (readonly string[])[];
}

/**
 * A message that is still loading: the same bubble or text block as `Message.Root`, with lines of placeholder in the
 * place of its text, each as tall as the text's capitals and where its line will be. Hidden from assistive
 * technology: say that the conversation is loading on what contains the skeletons.
 */
export function Skeleton({ ref, render, from = "assistant", paragraphs, ...props }: MessageSkeletonProps) {
	return useRender({
		defaultTagName: "div",
		render,
		ref,
		state: { from },
		props: mergeProps<"div">(
			{
				className: styles.root,
				"aria-hidden": true,
				children: (
					<Prose>
						{paragraphs.map((lines, paragraph) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: the lines of a placeholder have no identity but their place.
							<Text key={paragraph}>
								{lines.map((length, line) => (
									// biome-ignore lint/suspicious/noArrayIndexKey: as above.
									<span key={line} className={styles.line}>
										<TextSkeleton fit="text" delay={0} style={{ inlineSize: length }}>
											{"\u00a0"}
										</TextSkeleton>
									</span>
								))}
							</Text>
						))}
					</Prose>
				),
			},
			props,
		),
	});
}
