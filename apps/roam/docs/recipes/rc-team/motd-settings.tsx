// The message of the day's Settings part: its text, shown to a reader, set by a person with Edit (on a place's Settings
// face, where the kind's thing shows). What the person typed is written when the field loses the focus and stays shown
// until the server took it; a refusal says why below it.
import { Input, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { MotdKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const MOTD_READ = ["text"] as const;

/** The text: a field for Edit (unless shown read-only), a line for a reader. */
export function MotdSettings({ held, readOnly }: ThingSettingsProps<typeof MotdKind, typeof MOTD_READ>) {
	const { text } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet; none: the field shows the text as it is now.
	const [draft, setDraft] = useState<string>();
	const save = async () => {
		if (edit === undefined || draft === undefined) return;
		// Typed back to the text: nothing to write, and the field follows the text again; unless a write is out (a
		// revert of it is a write of its own).
		if (draft === text && !action.pending) return setDraft(undefined);
		const sent = draft;
		// A save while the last one is out goes too (`overlap`): each text typed counts.
		const result = await action.overlap((ctx) => edit.setText({ text: sent }, ctx));
		if (result.kind === "done") setDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Stack gap="xSmall">
			{edit === undefined ? (
				<Text>{text === "" ? t("noMotd") : text}</Text>
			) : (
				<Input
					data-team-motd
					aria-label={t("motd")}
					value={draft ?? text}
					onChange={(event) => setDraft(event.currentTarget.value)}
					onBlur={save}
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
