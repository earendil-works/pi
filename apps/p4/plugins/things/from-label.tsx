// `FromLabel` (target §18): where something comes from: "set here" (`from` null), else "from Coding", the workspace
// above it comes from, on the reader's own path (they are present or inert there, so its name is theirs to see: its
// hold's `info.name`, the root's word for the root); "from above" while that hold loads.

import { Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useNames, useWatch } from "@earendil-works/p4/v1/web";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { useThingHold } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** Where something comes from, in words: `from` the workspace's id, `null` for here. */
export function FromLabel({ from }: { readonly from: WorkspaceId | null }) {
	return (
		<Text className={styles.from} data-things-from={from === null ? "here" : "above"} render={<span />}>
			{useFromText(from)}
		</Text>
	);
}

/** Where something comes from, in words (for a component that places the text itself). */
export function useFromText(from: WorkspaceId | null): string {
	const { t } = useMessages(page);
	const names = useNames();
	// Nothing held for here.
	const held = useThingHold(Workspace, from === null ? undefined : { workspace: from });
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (from === null) return t("setHere");
	return info === undefined ? t("fromAbove") : t("fromNamed", names.place(info.kind, info.name));
}
