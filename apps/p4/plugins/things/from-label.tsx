// `FromLabel` (target §18): where something comes from, as the reader may see it (the hidden-names rule): "set here",
// "from Coding" for a workspace above the reader is present in, "from above" otherwise.

import { Text } from "@earendil-works/elanor-react";
import type { Origin } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** `origin` in words. */
export function FromLabel({ origin }: { readonly origin: Origin }) {
	return (
		<Text className={styles.from} data-things-from={origin.kind} render={<span />}>
			{useFromText()(origin)}
		</Text>
	);
}

/** `origin` in words, as a function (for a component that places the text itself). */
export function useFromText(): (origin: Origin) => string {
	const { t } = useMessages(page);
	return (origin) => {
		switch (origin.kind) {
			case "here":
				return t("setHere");
			case "above":
				return t("fromNamed", origin.name);
			case "aboveUnnamed":
				return t("fromAbove");
		}
	};
}
