// Here, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens": "the things at its level with
// their Settings parts embedded"): the things linked at the level, by name, each its name and its kind's Settings part
// (written here, with the thing's own ticks), but those of nearest-stacking kinds (Applies here shows them); Add opens
// the add dialog where the reader may make or link anything here.

import { Heading, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { compareNames, ThingPart, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { AddButton } from "./add-button.tsx";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The things linked at the level (not those that stack `nearest`), with Add. */
export function HereThings({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	const names = useNames();
	// Filtered and sorted again only when the rows (a new array per change) or the kinds change.
	const here = useMemo(
		() =>
			rows === undefined || kinds === undefined
				? undefined
				: rows.filter((row) => row.from === null && kinds[row.kind]?.stacking !== "nearest").sort(compareNames),
		[rows, kinds],
	);
	if (here === undefined) return null;
	const mayAdd =
		(makes !== undefined && makes.length > 0) || (ws !== undefined && withTicks(ws, "link") !== undefined);
	return (
		<>
			{here.length === 0 ? <Text>{t("nothingHere")}</Text> : null}
			{here.map((row) => (
				<Stack data-coding-here={row.thing} gap="xSmall" key={row.thing}>
					<Heading level={4}>{names.thing(row.kind, row.name)}</Heading>
					<ThingPart part="Settings" thing={row.thing} workspace={level} />
				</Stack>
			))}
			{mayAdd ? <AddButton label={t("add")} level={level} marker="here" /> : null}
		</>
	);
}
