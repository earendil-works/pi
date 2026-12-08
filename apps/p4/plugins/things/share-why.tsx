// Share's "Why?" (target §11, §14, §18): the row that decides a party's role, the rung it was set to and who set it, in
// words: "Participant, set at Webshop by Badlogic", "Admin, set here by the system, as its maker", "Viewer, set here
// through an invite link from Ann"; where a thing from above caps that rung here, "Editor, set at Team by Ann, limited to
// Participant here". Who set it is named under the hidden-names rule (`ShareBy`): an agent the reader may not name is "an
// agent", someone since removed "someone removed". A disclosure: the line shows once asked.

import { Button, Text } from "@earendil-works/elanor-react";
import type { RoleValue, ShareRow, ShareSetter, WorkspaceId } from "@earendil-works/p4/v1";
import { useMessages, useMessageText, useNarrowViewport, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import { page, RUNG_WORD } from "./page-messages.ts";
import styles from "./page-parts.module.css";
import { roleText } from "./role-menu.tsx";
import { useThingHold } from "./thing-page.ts";
import { Workspace } from "./workspace.ts";

/** `row`'s Why? button and, once pressed, its line; `onThing`: the list is a thing's (a row here sits on it). */
export function Why({
	row,
	roles,
	onThing,
}: {
	readonly row: ShareRow;
	readonly roles: readonly RoleValue[];
	readonly onThing: boolean;
}) {
	const { t } = useMessages(page);
	const narrow = useNarrowViewport();
	const [shown, setShown] = useState(false);
	return (
		<>
			<Button
				aria-expanded={shown}
				className={narrow ? styles.touch : undefined}
				data-things-why={row.partyKey}
				density={narrow ? undefined : "compact"}
				hierarchy="tertiary"
				onClick={() => setShown(!shown)}
			>
				{t("why")}
			</Button>
			{shown ? <WhyLine onThing={onThing} roles={roles} row={row} /> : null}
		</>
	);
}

/** The words of `row`'s Why? (see the file's head). */
export function WhyLine({
	row,
	roles,
	onThing,
}: {
	readonly row: ShareRow;
	readonly roles: readonly RoleValue[];
	readonly onThing: boolean;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const where = useWhere(row.from, onThing);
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
 * Where a deciding row sits, in words: here, on this thing, at a workspace above (named through its hold; `undefined`
 * while that hold loads).
 */
function useWhere(from: WorkspaceId | null, onThing: boolean): string | undefined {
	const { t } = useMessages(page);
	const held = useThingHold(Workspace, from === null ? undefined : { workspace: from });
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	if (from === null) return onThing ? t("whereThing") : t("whereHere");
	return info === undefined ? undefined : t("whereAt", info.name);
}

/** Who set a row (or made a link), in words (see the file's head). */
export function useSetterText(): (by: ShareSetter) => string {
	const { t } = useMessages(page);
	const named = useMessages(messages).t;
	return (by) => {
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
	};
}

/** The words for each row the system writes. */
const SYSTEM_WORD = { owner: "bySystemOwner", maker: "bySystemMaker", "own-agents": "bySystemOwnAgents" } as const;
