import { Skeleton as ElanorSkeleton } from "@earendil-works/elanor-react";
import type { ComponentProps } from "react";

// elanor-react 0.1.1 does not export `SkeletonProps`; its props, from the component.
type ElanorSkeletonProps = ComponentProps<typeof ElanorSkeleton>;

import { classes } from "../utils/class-names.ts";
import styles from "./skeleton.module.css";
import { loadingDelay, useLoading } from "./use-loading.ts";

export type SkeletonFit = "box" | "text";

export interface SkeletonProps extends ElanorSkeletonProps {
	/**
	 * What the placeholder is as large as. `box` is Elanor's skeleton: it covers its content's box, so one for a line
	 * of text is as tall as the line. `text` stands for the letters themselves: as tall as the capitals of the text
	 * around it, on that text's baseline, and as long as its content (placeholder text of the expected length, or an
	 * `inline-size` in its `style`); for text that is loading inside a line of other things, such as a figure in a row.
	 */
	readonly fit?: SkeletonFit | undefined;
	/**
	 * How long (ms) the content has to be loading before the placeholder shows; it keeps its room meanwhile. What
	 * arrives sooner never shows one: a placeholder there for a few frames is a flash. 0 where something else has
	 * waited already (a whole view that shows its skeleton after a moment).
	 */
	readonly delay?: number | undefined;
}

/**
 * Elanor's `Skeleton` with a `fit` and a `delay`, both p2 Elanor's, to move into Elanor. Covers content that is still
 * loading with a placeholder, once it has been loading for a moment. Renders `data-fit`, and `data-unseen` until the
 * placeholder shows.
 */
export function Skeleton({ fit = "box", delay = loadingDelay(), loading = true, className, ...props }: SkeletonProps) {
	const { waiting } = useLoading(loading, delay);
	return (
		<ElanorSkeleton
			{...props}
			loading={loading}
			data-fit={fit}
			data-unseen={loading && !waiting ? "" : undefined}
			className={classes(styles.root, className)}
		/>
	);
}
