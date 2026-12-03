// Applies here, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens", rules 1, 2, 3 and 5):
// for each kind that stacks `nearest` (session defaults, coding tools, subagents...), the thing that applies at the
// level: the last row of its kind not hidden there (nearest last, target §14), with where it comes from and its kind's
// Settings part, read-only when it comes from above (it is edited on its own level's screen). "Override here" (none
// here, the kind in `makes`) opens the add dialog narrowed to the kind: its own make step, which for session defaults
// starts from the values above, so the made thing carries all of them; the store keeps one per workspace, so two pages
// racing make one. "Use inherited" (one here, not fixed, Link here) unlinks it.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { mayMake, type ThingListRow, withTicks } from "@earendil-works/p4/v1";
import {
	AddThing,
	compareNames,
	FromLabel,
	ThingPart,
	useAction,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The effective thing of each nearest-stacking kind at the level, by name. */
export function AppliesHere({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	if (rows === undefined || kinds === undefined) return null;
	const applied = effectiveRows(rows, kinds);
	if (applied.length === 0) return <Text>{t("nothingApplies")}</Text>;
	return applied.map((row) => (
		<Applied
			key={row.kind}
			level={level}
			mayOverride={makes !== undefined && mayMake(makes, { name: row.kind })}
			row={row}
			ws={ws}
		/>
	));
}

/** The last row not hidden of each nearest-stacking kind among `rows` (nearest last), sorted by name. */
function effectiveRows(
	rows: readonly ThingListRow[],
	kinds: NonNullable<LevelThings["kinds"]>,
): readonly ThingListRow[] {
	const nearest = new Map<string, ThingListRow>();
	for (const row of rows) if (!row.hidden && kinds[row.kind]?.stacking === "nearest") nearest.set(row.kind, row);
	return [...nearest.values()].sort(compareNames);
}

/** One kind's effective thing, `row`, with Override here or Use inherited. */
function Applied({
	level,
	row,
	mayOverride,
	ws,
}: {
	readonly level: string;
	readonly row: ThingListRow;
	readonly mayOverride: boolean;
	readonly ws: LevelThings["ws"];
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const action = useAction();
	const [overriding, setOverriding] = useState(false);
	const here = row.from === null;
	const link = here && !row.fixed && ws !== undefined ? withTicks(ws, "link") : undefined;
	return (
		<Stack
			data-coding-applies={row.kind}
			data-coding-applies-from={here ? "here" : "above"}
			data-coding-applies-thing={row.id}
			gap="xSmall"
		>
			<Heading level={4}>{names.kind(row.kind)}</Heading>
			<Stack align="center" direction="row" gap="small" wrap="wrap">
				<Text>{names.thing(row.kind, row.name)}</Text>
				<FromLabel from={row.from} />
			</Stack>
			<ThingPart part="Settings" readOnly={!here} thing={row.id} workspace={level} />
			<Stack direction="row" gap="small" wrap="wrap">
				{!here && mayOverride ? (
					<Button data-coding-override={row.kind} hierarchy="secondary" onClick={() => setOverriding(true)}>
						{t("overrideHere")}
					</Button>
				) : null}
				{link === undefined ? null : (
					<Button
						data-coding-use-inherited={row.kind}
						disabled={action.pending}
						hierarchy="secondary"
						onClick={() => action.run((ctx) => link.unlinkThing({ thing: row.id }, ctx))}
					>
						{t("useInherited")}
					</Button>
				)}
			</Stack>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
			{overriding ? (
				<AddThing
					of={{ of: "thing", name: row.kind }}
					onAdded={() => setOverriding(false)}
					onClose={() => setOverriding(false)}
					workspace={level}
				/>
			) : null}
		</Stack>
	);
}
