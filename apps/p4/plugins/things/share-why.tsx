// Share's "Why?" (target §11, §14, §18): the row that decides a party's role, the rung it was set to and who set it, in
// words: "Participant, set at Webshop by Badlogic", "Admin, set here by the system, as its maker", "Viewer, set here
// through an invite link from Ann"; where a thing from above caps that rung here, "Editor, set at Team by Ann, limited to
// Participant here". Who set it is named under the hidden-names rule (`ShareBy`): an agent the reader may not name is "an
// agent", someone since removed "someone removed". The party's sheet shows the line (`share-rows.tsx`).

import { Text } from "@earendil-works/elanor-react";
import type { RoleValue, ShareRow, ShareSetter, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsMessages as messages } from "@earendil-works/p4/v1";
import { useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { roleText } from "./share.ts";

/**
 * The words of `row`'s Why? (see the file's head); `origins` names the places on Share's located path, where a role
 * set above sits.
 */
export function WhyLine({
	row,
	roles,
	onThing,
	origins,
}: {
	readonly row: ShareRow;
	readonly roles: readonly RoleValue[];
	readonly onThing: boolean;
	readonly origins: ReadonlyMap<WorkspaceId, string>;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const where = useWhere(row.from, onThing, origins);
	const setter = useSetterText();
	// Nothing until the place above is named: no "above" first, its name after.
	if (where === undefined) return null;
	// The rung the deciding row was set to; where a thing from above caps it here, the rung it gives here after it.
	const set = roleText(row, roles, t(RUNG_WORD[row.set]), text);
	const said =
		row.by.kind === "link"
			? t("whyLinkLine", set, where, setter(row.by.maker))
			: t("whyLine", set, where, setter(row.by));
	const line = row.set === row.role ? said : t("whyLimited", said, t(RUNG_WORD[row.role]));
	return (
		<Text className={styles.hint} data-things-why-line={row.partyKey} render={<span />}>
			{line}
		</Text>
	);
}

/**
 * Where a deciding row sits, in words: here, on this thing, at a workspace above (named by `origins`, Share's path;
 * `undefined` while the path loads).
 */
function useWhere(
	from: WorkspaceId | null,
	onThing: boolean,
	origins: ReadonlyMap<WorkspaceId, string>,
): string | undefined {
	const { t } = useMessages(page);
	if (from === null) return onThing ? t("whereThing") : t("whereHere");
	const named = origins.get(from);
	return named === undefined ? undefined : t("whereAt", named);
}

/** Who set a row (or made a link), in words (see the file's head). */
export function useSetterText(): (by: ShareSetter) => string {
	const { t } = useMessages(page);
	const named = useMessages(messages).t;
	return useCallback(
		(by: ShareSetter) => {
			switch (by.kind) {
				case "person":
					return by.name;
				case "agent":
					return by.unnamed ? named("anAgent") : by.name;
				case "system":
					return t(SYSTEM_WORD[by.as]);
				case "plugin":
					return t("byPlugin", by.plugin);
				case "removed":
					return t("byRemoved");
			}
		},
		[t, named],
	);
}

/** The words for each row the system writes. */
const SYSTEM_WORD = { owner: "bySystemOwner", maker: "bySystemMaker", "own-agents": "bySystemOwnAgents" } as const;
