// The tally's Settings part: its goal, shown to a reader, set by a person with Edit.
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { type ThingSettingsProps, useAction, useMessages } from "@earendil-works/p4/v1/web";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `settingsRead` (`web.tsx`). */
export const SETTINGS_READ = ["goal"] as const;

/** The goal: a field for Edit (unless shown read-only), a line for a reader; the part draws nothing without Read. */
export function TallySettings({ held, readOnly }: ThingSettingsProps<typeof TallyKind, typeof SETTINGS_READ>) {
	const { goal } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	return (
		<Stack gap="xSmall">
			{edit === undefined ? (
				<Text>{goal === 0 ? t("noGoal") : t("goalOf", goal)}</Text>
			) : (
				<Input
					data-tally-goal
					aria-label={t("goal")}
					defaultValue={String(goal)}
					inputMode="numeric"
					onBlur={(event) => {
						const next = Number(event.currentTarget.value);
						action.run((ctx) => edit.setGoal({ goal: next }, ctx));
					}}
				/>
			)}
			{action.error && <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
