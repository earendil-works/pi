// `FromLabel` (target §18): where something comes from: "set here" (`from` null), else "from Coding", the workspace
// above it comes from, on the reader's own path (they are present or inert there, so its name is theirs to see:
// `useTargetNames`, by `Workspace`'s admission; the root's word for the root); "inherited" while that name loads. A
// screen that has located the path already names the place from it, in the same words (`useFromWords`) and look
// (`FromLine`), asking for nothing more.

import { Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useNames, useTargetNames } from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback } from "react";
import { page } from "./page-messages.ts";
import styles from "./page-parts.module.css";

/** Where something comes from, in words: `from` the workspace's id, `null` for here. */
export function FromLabel({ from }: { readonly from: WorkspaceId | null }) {
	const { t } = useMessages(page);
	const names = useNames();
	const fromWords = useFromWords();
	// Nothing asked for here.
	const named = useTargetNames({ workspaces: from === null ? NONE : [from] });
	if (from === null) return <FromLine above={false}>{t("setHere")}</FromLine>;
	const row = named.workspaces.get(from);
	return <FromLine above>{fromWords(row === undefined ? undefined : names.place(row.kind, row.name))}</FromLine>;
}

const NONE: readonly WorkspaceId[] = [];

/** The words of a place above something comes from: "from Global" once `named`, "inherited" while it loads. */
export function useFromWords(): (named: string | undefined) => string {
	const { t } = useMessages(page);
	return useCallback(
		(named: string | undefined) => (named === undefined ? t("fromAbove") : t("fromNamed", named)),
		[t],
	);
}

/** Where something comes from, drawn (`above`: from a place above, else here). */
export function FromLine({ above, children }: { readonly above: boolean; readonly children: ReactNode }) {
	return (
		<Text className={styles.from} data-things-from={above ? "above" : "here"} render={<span />}>
			{children}
		</Text>
	);
}
