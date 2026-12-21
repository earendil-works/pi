// The tally's Settings part: its goal, shown to a reader, set by a person with Edit. The field shows the goal live
// until the person types; what they typed is written when the field loses the focus (nothing typed: nothing written)
// and stays shown until the server took it, so a refusal keeps it to correct, and a goal another person set meanwhile
// shows once the field holds nothing unsent.
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["goal"] as const;

/** The goal: a field for Edit (unless shown read-only), a line for a reader; the part draws nothing without Read. */
export function TallySettings({ held, readOnly }: ThingSettingsProps<typeof TallyKind, typeof SETTINGS_READ>) {
	const { goal } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet; none: the field shows the goal as it is now.
	const [draft, setDraft] = useState<string>();
	const save = async () => {
		if (edit === undefined || draft === undefined) return;
		// Typed back to the goal: nothing to write, and the field follows the goal again; unless a write is out (a
		// revert of it is a write of its own).
		if (draft === String(goal) && !action.pending) return setDraft(undefined);
		const sent = draft;
		// A save while the last one is out goes too (`overlap`): each text typed counts.
		const result = await action.overlap((ctx) => edit.setGoal({ goal: Number(sent) }, ctx));
		// Taken: the field follows the goal again, unless the person typed on since.
		if (result.kind === "done") setDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Stack gap="xSmall">
			{edit === undefined ? (
				<Text>{goal === 0 ? t("noGoal") : t("goalOf", goal)}</Text>
			) : (
				<Input
					data-tally-goal
					aria-label={t("goal")}
					value={draft ?? String(goal)}
					inputMode="numeric"
					onChange={(event) => setDraft(event.currentTarget.value)}
					onBlur={save}
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
