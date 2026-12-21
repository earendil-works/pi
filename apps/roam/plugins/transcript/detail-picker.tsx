// The person's detail level in their own modal route: how much of a turn the transcript shows, a choice among the
// levels.

import { useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	PreferenceChoice,
	type PreferenceControlProps,
	usePreference,
} from "@earendil-works/pi-roam/v1/web/preferences";
import { type Detail, DetailLevel } from "./detail.ts";
import { messages } from "./messages.ts";

const LEVELS: readonly Detail[] = [1, 2, 3, 4];

/** The detail level's control, for all of this person's pages; a level picked is saved at once, a refusal under it. */
export function DetailPicker(named: PreferenceControlProps) {
	const [detail, set] = usePreference(DetailLevel);
	const { t } = useMessages(messages);
	return (
		<PreferenceChoice
			data={{ "data-preference-choice": DetailLevel.name }}
			onPick={set}
			options={LEVELS.map((level) => ({ value: level, label: t("detailLevel", level) }))}
			value={detail}
			{...named}
		/>
	);
}
