import { mergeProps } from "@base-ui/react/merge-props";
import { useRender } from "@base-ui/react/use-render";
import styles from "./step-label.module.css";

export interface StepLabelRootProps extends useRender.ComponentProps<"span"> {}

/**
 * The words for one step of some work, on one line: a `StepLabel.Verb` ("Running"), what it acts on
 * (`StepLabel.Target`: "npm test") and a quiet `StepLabel.Extra` ("3 calls"), each optional. Longer than its place, it
 * ends in an ellipsis. For a `Ticker.Item`, a list of steps, a summary.
 */
export function Root({ ref, render, ...props }: StepLabelRootProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.root }, props),
	});
}

export interface StepLabelVerbProps extends useRender.ComponentProps<"span"> {}

/** What the step does: the label's leading word or words, stressed. */
export function Verb({ ref, render, ...props }: StepLabelVerbProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.verb }, props),
	});
}

/** What a step acts on: a file's name, a line of code such as a command, or words. */
export type StepLabelTargetKind = "file" | "code" | "words";

export type StepLabelTargetState = { readonly kind: StepLabelTargetKind };

export interface StepLabelTargetProps extends useRender.ComponentProps<"span", StepLabelTargetState> {
	/** `code` sets it in the code typeface. Renders `data-kind`. */
	readonly kind?: StepLabelTargetKind | undefined;
}

/** What the step acts on, after the verb. */
export function Target({ ref, render, kind = "words", ...props }: StepLabelTargetProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		state: { kind },
		props: mergeProps<"span">({ className: styles.target }, props),
	});
}

export interface StepLabelExtraProps extends useRender.ComponentProps<"span"> {}

/** A quiet addition at the end, set off by a middle dot: a count, a duration. */
export function Extra({ ref, render, ...props }: StepLabelExtraProps) {
	return useRender({
		defaultTagName: "span",
		render,
		ref,
		props: mergeProps<"span">({ className: styles.extra }, props),
	});
}
