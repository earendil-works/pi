// Share's "Why?" (target §11, §14, §18): the row that decides a party's role, its rung and who set it, in words.
// Who set it is named under the hidden-names rule (`ShareBy`): an agent the reader may not name is "an agent".

import { Text } from "@earendil-works/elanor-react";
import type { RoleValue, ShareRow, ShareSetter, WorkspaceId } from "@earendil-works/p4/v1";
import { thingsMessages as messages, NO_TIME } from "@earendil-works/p4/v1";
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
	const { elevation } = row;
	// Its elevation: here, by whom and until when; above, where and by whom (target §11, "Elevations").
	const elevated =
		elevation === null
			? undefined
			: elevation.from === null
				? t("elevatedHere", setter(elevation.by), elevation.until === NO_TIME ? null : elevation.until)
				: t("elevatedAbove", origins.get(elevation.from) ?? t("placeAbove"), setter(elevation.by));
	// One that gives the role says it in place of the row's line (`set` is then its Admin); beside an Admin row nearer,
	// it follows the row's line.
	const said =
		elevation?.decides === true
			? `${t(RUNG_WORD[row.set])}, ${elevated}`
			: row.by.kind === "link"
				? t("whyLinkLine", set, where, setter(row.by.maker))
				: t("whyLine", set, where, setter(row.by));
	const line = row.set === row.role ? said : t("whyLimited", said, t(RUNG_WORD[row.role]));
	const words = elevated === undefined || elevation?.decides === true ? line : `${line}; ${elevated}`;
	return (
		<Text className={styles.hint} data-things-why-line={row.partyKey} render={<span />}>
			{words}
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
