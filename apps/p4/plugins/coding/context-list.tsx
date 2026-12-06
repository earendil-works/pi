// From above, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens", rule 4; §14, the
// management listing): every thing coming down to the level, by name, bare rows too (a Hide, Link or Manage ticks
// holder sees what they can't open; anyone else what they may use), each with where it comes from and a Hide switch,
// on while shown here: `hideThing` on the level, which hides it at the level only. Without Hide the switches show the
// state and can't be turned.

import { SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { compareNames, FromLabel, useAction, useManagedThings, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The things coming down to `level`, each with its Hide switch. */
export function ContextList({ level, ws }: Pick<LevelThings, "level" | "ws">) {
	const { t } = useMessages(messages);
	const names = useNames();
	const action = useAction();
	const above = useManagedThings(level, { from: "above" });
	const hide = ws === undefined ? undefined : withTicks(ws, "hide");
	// Sorted again only when the rows (a new array per change) change: the hold's answer is a new object each render.
	const listed = above.kind === "ready" ? above.rows : undefined;
	const rows = useMemo(() => (listed === undefined ? undefined : [...listed].sort(compareNames)), [listed]);
	if (rows === undefined) return null;
	return (
		<>
			{rows.length === 0 ? <Text>{t("nothingAbove")}</Text> : null}
			{rows.map((row) => (
				<Stack
					align="center"
					data-coding-context={row.thing}
					data-coding-bare={row.letIn ? undefined : ""}
					direction="row"
					gap="small"
					key={row.thing}
					wrap="wrap"
				>
					<SelectionControlAndLabel
						control={
							<Switch.Root
								checked={!row.hidden}
								data-coding-hide={row.thing}
								disabled={hide === undefined}
								onCheckedChange={(shown) =>
									hide === undefined
										? undefined
										: action.run((ctx) => hide.hideThing({ thing: row.thing, shown }, ctx))
								}
							>
								<Switch.Thumb />
							</Switch.Root>
						}
					>
						{names.thing(row.kind, row.name)}
					</SelectionControlAndLabel>
					<FromLabel from={row.from} />
					{row.letIn ? null : <Text>{t("notLetIn")}</Text>}
				</Stack>
			))}
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</>
	);
}
