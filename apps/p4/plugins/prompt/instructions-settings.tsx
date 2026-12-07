// The instructions kind's Settings part: the text, shown to a reader (Read), changed and saved with Save by a caller
// with Edit unless the host shows the part read-only (no host does for instructions today: they stack `all`, and only
// a nearest-stacking kind's part shows read-only above its level). The form shows the live text until the person edits
// it, and follows it again once their edit is saved. One column, desktop and phone alike.

import { Button, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { type WithTicks, withTicks } from "@earendil-works/p4/v1";
import { type ThingSettingsProps, useAction, useMessages, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { InstructionsKind } from "./contract.ts";
import styles from "./instructions.module.css";
import { messages } from "./messages.ts";

/** The Settings part: the text, a form with Save for Edit where the part isn't read-only. */
export function InstructionsSettings({ thing, ref, readOnly }: ThingSettingsProps<typeof InstructionsKind>) {
	// `undefined` without Read (Edit gives it).
	const text = useWatch(withTicks(ref, "read")?.text);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const { t } = useMessages(messages);
	if (text === undefined) return null;
	if (edit === undefined)
		return (
			<Text className={styles.text} data-instructions-text>
				{text === "" ? t("empty") : text}
			</Text>
		);
	// Keyed by the thing: a host that shows another thing in the same place gets a new form, never this one's draft.
	return <InstructionsForm key={thing} set={edit.set} text={text} />;
}

/** The form over the live `text`; Save writes the person's edit with `set`. */
function InstructionsForm({
	text,
	set,
}: {
	readonly text: string;
	readonly set: WithTicks<typeof InstructionsKind.contract, ["edit"]>["set"];
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// The person's edit; `undefined` while untouched (the live text shows).
	const [edited, setEdited] = useState<string | undefined>(undefined);
	const shown = edited ?? text;
	const save = () => {
		action.run(async (ctx) => {
			await set({ text: shown }, ctx);
			// Saved: the form follows the live text again.
			setEdited(undefined);
		});
	};
	return (
		<Stack gap="xSmall">
			<Field.Root className={styles.field}>
				<Field.Label>{t("text")}</Field.Label>
				<TextArea
					data-instructions-text
					onValueChange={(value: string) => setEdited(value)}
					rows={8}
					value={shown}
				/>
			</Field.Root>
			<div>
				<Button data-instructions-save disabled={shown === text || action.pending} onClick={save}>
					{t("save")}
				</Button>
			</div>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}
