// Share's "Why?" (target §11, §14, §18): the row that decides a party's role, its rung and who set it, in words.
// Who set it is named under the hidden-names rule (`ShareBy`): an agent the reader may not name is "an agent", in the
// words after "by" (`byAgent`: languages that inflect take that case, not the base's `anAgent`).

import { Text } from "@earendil-works/elanor-react";
import type { MessagesOf, RoleValue, ShareRow, ShareSetter, Translator, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { NO_TIME } from "@earendil-works/pi-roam/v1";
import { useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { useCallback } from "react";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { roleParts } from "./share.ts";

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
	const setter = useSetterText();
	// Nothing until the place above is named: no "above" first, its name after.
	const place = row.from === null ? null : origins.get(row.from);
	if (place === undefined) return null;
	// The rung the deciding row was set to; where a thing from above caps it here, the rung it gives here after it.
	const set = t("roleList", roleParts(row, roles, t(RUNG_WORD[row.set]), text));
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
		elevated !== undefined && elevation?.decides === true
			? t("whyElevated", t(RUNG_WORD[row.set]), elevated)
			: row.by.kind === "link"
				? linkLine(set, place, onThing, setter(row.by.maker), t)
				: setLine(set, place, onThing, setter(row.by), t);
	const line = row.set === row.role ? said : t("whyLimited", said, t(RUNG_WORD[row.role]));
	const words = elevated === undefined || elevation?.decides === true ? line : t("whyAlsoElevated", line, elevated);
	return (
		<Text className={styles.hint} data-things-why-line={row.partyKey} render={<span />}>
			{words}
		</Text>
	);
}

/** The page's messages as `useMessages` gives them. */
type PageWords = Translator<(typeof page)["namespace"], MessagesOf<typeof page>>;

/** A row set by `by`, in words: on this thing or here (`place` `null`), or at the place above named `place`. */
function setLine(role: string, place: string | null, onThing: boolean, by: string, t: PageWords): string {
	if (place !== null) return t("whyAt", role, place, by);
	return onThing ? t("whyThing", role, by) : t("whyHere", role, by);
}

/** A row an invite link by `maker` set, in words, where `setLine` says it. */
function linkLine(role: string, place: string | null, onThing: boolean, maker: string, t: PageWords): string {
	if (place !== null) return t("whyLinkAt", role, place, maker);
	return onThing ? t("whyLinkThing", role, maker) : t("whyLinkHere", role, maker);
}

/** Who set a row (or made a link), in words (see the file's head). */
export function useSetterText(): (by: ShareSetter) => string {
	const { t } = useMessages(page);
	return useCallback(
		(by: ShareSetter) => {
			switch (by.kind) {
				case "person":
					return by.name;
				case "agent":
					return by.unnamed ? t("byAgent") : by.name;
				case "system":
					return t(SYSTEM_WORD[by.as]);
				case "plugin":
					return t("byPlugin", by.plugin);
				case "removed":
					return t("byRemoved");
			}
		},
		[t],
	);
}

/** The words for each row the system writes. */
const SYSTEM_WORD = { owner: "bySystemOwner", maker: "bySystemMaker", "own-agents": "bySystemOwnAgents" } as const;
