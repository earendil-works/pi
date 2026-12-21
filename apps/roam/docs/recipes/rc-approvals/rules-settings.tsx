// The rules thing's Settings part: the rules text in a field and Save for Edit, the text for a reader. What was typed
// stays until the server took it (a refusal leaves it to correct); a change someone else saved shows once nothing
// typed is unsaved. Lines that are no rule are named under the field, as the gate skips them.
import { Button, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { ErrorLine, type ThingSettingsProps, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { RulesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { parseRules } from "./rules.ts";

/** What the part reads: its registration's `read` (`web.tsx`). */
export const SETTINGS_READ = ["rules"] as const;

/** The rules: a field and Save for Edit (unless shown read-only), the text for a reader. */
export function RulesSettings({ held, readOnly }: ThingSettingsProps<typeof RulesKind, typeof SETTINGS_READ>) {
	const { rules } = held.data;
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const { t } = useMessages(messages);
	// What the person typed and the server hasn't taken yet; none: the field shows the rules as they are now.
	const [draft, setDraft] = useState<string>();
	const shown = draft ?? rules;
	const problems = parseRules(shown).problems;
	if (edit === undefined)
		return (
			<Text data-approvals-rules style={{ whiteSpace: "pre-wrap", fontFamily: "monospace" }}>
				{rules}
			</Text>
		);
	const save = async () => {
		if (draft === undefined) return;
		const sent = draft;
		const result = await action.run((ctx) => edit.setRules({ rules: sent }, ctx));
		// Taken: the field follows the rules again, unless the person typed on since.
		if (result.kind === "done") setDraft((now) => (now === sent ? undefined : now));
	};
	return (
		<Stack gap="xSmall">
			<Text>{t("rulesHelp")}</Text>
			<TextArea
				data-approvals-rules
				aria-label={t("rules")}
				value={shown}
				rows={12}
				style={{ fontFamily: "monospace" }}
				onChange={(event) => setDraft(event.currentTarget.value)}
			/>
			{problems.length === 0 ? null : <Text>{t("problems", problems.map(({ line }) => line).join(", "))}</Text>}
			<Button data-approvals-save disabled={draft === undefined} pending={action.pending} onClick={save}>
				{t("save")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
