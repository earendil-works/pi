import { Collapsible } from "@base-ui/react/collapsible";
import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import type { ReactNode } from "react";
import { mergeClassName } from "../utils/class-names.ts";
import styles from "./tool-call.module.css";

/** Where a call is: waiting for its arguments, running, done, failed, or cut off by a stop. */
export type ToolCallStatus = "pending" | "running" | "done" | "error" | "interrupted";

export interface ToolCallRootProps extends Collapsible.Root.Props {
	/** Shown as `data-status`, which colours the status mark. */
	readonly status: ToolCallStatus;
}

/** One tool call of the model: a row that opens to show its arguments and output. Collapsed by default. */
export function Root({ status, className, ...props }: ToolCallRootProps) {
	return (
		<Collapsible.Root
			{...props}
			data-status={status}
			className={mergeClassName<Collapsible.Root.State>(styles.root, className)}
		/>
	);
}

export interface ToolCallTriggerProps extends Collapsible.Trigger.Props {
	/** A short summary after the name, such as the command or the file. */
	readonly summary?: ReactNode;
}

/** The row: a status mark, the tool's name (`children`) and `summary`. Toggles the panel. */
export function Trigger({ summary, className, children, ...props }: ToolCallTriggerProps) {
	return (
		<Collapsible.Trigger {...props} className={mergeClassName<Collapsible.Trigger.State>(styles.trigger, className)}>
			<span className={styles.mark} aria-hidden />
			<span className={styles.name}>{children}</span>
			{summary === undefined ? null : <span className={styles.summary}>{summary}</span>}
		</Collapsible.Trigger>
	);
}

export interface ToolCallPanelProps extends Collapsible.Panel.Props {}

/** What opens below the row. Put `ToolCall.Output` blocks in it. */
export function Panel({ className, ...props }: ToolCallPanelProps) {
	return <Collapsible.Panel {...props} className={mergeClassName<Collapsible.Panel.State>(styles.panel, className)} />;
}

export interface ToolCallOutputProps extends useRender.ComponentProps<"pre"> {}

/** Preformatted text of a call: its arguments or its output. Scrolls when long. */
export function Output({ ref, render, ...props }: ToolCallOutputProps) {
	return useRender({
		defaultTagName: "pre",
		render,
		ref,
		props: mergeProps<"pre">({ className: styles.output }, props),
	});
}
