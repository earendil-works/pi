// Model providers, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens"): the things
// implementing `ModelProviderV1` at or above the level (a login: the models new sessions here are offered), by name,
// each with where it comes from; Add opens the add dialog over the interface (the provider kinds, then the chosen
// kind's sign-in, its make step; or Link of one the reader may link), offered where the reader may make such a kind
// here or holds Link.

import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ModelProviderV1, withTicks } from "@earendil-works/p4/v1";
import { AddIcon, AddThing, compareNames, FromLabel, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The model providers reaching the level, with Add. */
export function ModelProviders({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	const names = useNames();
	const [adding, setAdding] = useState(false);
	if (rows === undefined || kinds === undefined) return null;
	const providers = rows.filter((row) => row.implements === ModelProviderV1.name).sort(compareNames);
	const mayAdd =
		makes?.some((name) => kinds[name]?.implements === ModelProviderV1.name) ||
		(ws !== undefined && withTicks(ws, "link") !== undefined);
	return (
		<>
			{providers.length === 0 ? <Text>{t("noProviders")}</Text> : null}
			{providers.map((row) => (
				<Stack align="center" data-coding-provider={row.id} direction="row" gap="small" key={row.id} wrap="wrap">
					<Text>{names.thing(row.kind, row.name)}</Text>
					<FromLabel from={row.from} />
				</Stack>
			))}
			{mayAdd ? (
				<div>
					<Button
						data-coding-add-provider=""
						hierarchy="secondary"
						iconStart={<AddIcon />}
						onClick={() => setAdding(true)}
					>
						{t("addProvider")}
					</Button>
				</div>
			) : null}
			{adding ? (
				<AddThing
					of={ModelProviderV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={level}
				/>
			) : null}
		</>
	);
}
