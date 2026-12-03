// Here, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens": "the things at its level with
// their Settings parts embedded"): the things linked at the level, by name, each its name and its kind's Settings part
// (written here, with the thing's own ticks), but those of nearest-stacking kinds (Applies here shows them); Add opens
// the add dialog where the reader may make or link anything here.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { AddIcon, AddThing, compareNames, ThingPart, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The things linked at the level (not those that stack `nearest`), with Add. */
export function HereThings({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	const names = useNames();
	const [adding, setAdding] = useState(false);
	if (rows === undefined || kinds === undefined) return null;
	const here = rows.filter((row) => row.from === null && kinds[row.kind]?.stacking !== "nearest").sort(compareNames);
	const mayAdd =
		(makes !== undefined && makes.length > 0) || (ws !== undefined && withTicks(ws, "link") !== undefined);
	return (
		<>
			{here.length === 0 ? <Text>{t("nothingHere")}</Text> : null}
			{here.map((row) => (
				<Stack data-coding-here={row.id} gap="xSmall" key={row.id}>
					<Heading level={4}>{names.thing(row.kind, row.name)}</Heading>
					<ThingPart part="Settings" thing={row.id} workspace={level} />
				</Stack>
			))}
			{mayAdd ? (
				<div>
					<Button data-coding-add="" hierarchy="secondary" iconStart={<AddIcon />} onClick={() => setAdding(true)}>
						{t("add")}
					</Button>
				</div>
			) : null}
			{adding ? (
				<AddThing onAdded={() => setAdding(false)} onClose={() => setAdding(false)} workspace={level} />
			) : null}
		</>
	);
}
