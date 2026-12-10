// The tally's Settings part: its goal, shown to a reader, set by a person with Edit.
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import { type ThingSettingsProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The goal: a field for Edit (unless shown read-only), a line for a reader, nothing without Read. */
export function TallySettings({ ref, readOnly }: ThingSettingsProps<typeof TallyKind>) {
	const goal = useWatch(withTicks(ref, "read")?.goal);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const action = useAction();
	const { t } = useMessages(messages);
	if (goal === undefined) return null;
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
