// Model providers, on a level's settings screen (ERNDL-1279; target §20, "Flat settings screens"): the things
// implementing `ModelProviderV1` that reach the level (at or above it, not hidden there: a login whose models new
// sessions here are offered), by name, each with where it comes from (one hidden here shows, with its switch, in From
// above); Add opens the add dialog over the interface (the provider kinds, then the chosen kind's sign-in, its make
// step; or Link of one the reader may link), offered where the reader may make such a kind here or holds Link.

import { Stack, Text } from "@earendil-works/elanor-react";
import { ModelProviderV1, withTicks } from "@earendil-works/p4/v1";
import { compareNames, FromLabel, useMessages, useNames } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { AddButton } from "./add-button.tsx";
import { messages } from "./messages.ts";
import type { LevelThings } from "./settings-screen.tsx";

/** The model providers reaching the level, with Add. */
export function ModelProviders({ level, rows, kinds, makes, ws }: LevelThings) {
	const { t } = useMessages(messages);
	const names = useNames();
	// Filtered and sorted again only when the rows (a new array per change) change.
	const providers = useMemo(
		() => rows?.filter((row) => !row.hidden && row.implements === ModelProviderV1.name).sort(compareNames),
		[rows],
	);
	if (providers === undefined || kinds === undefined) return null;
	const mayAdd =
		makes?.some((name) => kinds[name]?.implements === ModelProviderV1.name) ||
		(ws !== undefined && withTicks(ws, "link") !== undefined);
	return (
		<>
			{providers.length === 0 ? <Text>{t("noProviders")}</Text> : null}
			{providers.map((row) => (
				<Stack
					align="center"
					data-coding-provider={row.thing}
					direction="row"
					gap="small"
					key={row.thing}
					wrap="wrap"
				>
					<Text>{names.thing(row.kind, row.name)}</Text>
					<FromLabel from={row.from} />
				</Stack>
			))}
			{mayAdd ? <AddButton label={t("addProvider")} level={level} kind={ModelProviderV1} marker="provider" /> : null}
		</>
	);
}
