// The keys' row in the person's settings, their Preferences under Keyboard (target §21, "Commands and keys"): one row,
// Keyboard shortcuts, its value a short summary of the person's entries (how many commands they changed, how many of
// their changes are skipped), opening the editor in its own wide sheet (`openKeysEditor`).

import { RowList, useHost, useMessages, useRegistry, ValueRow } from "@earendil-works/p4/v1/web";
import { appleDevice, bindingsOf, KeyRules } from "@earendil-works/p4/v1/web/kit";
import { type PreferenceRowProps, usePreference } from "@earendil-works/p4/v1/web/preferences";
import { useState } from "react";
import { useDeclaredCommands, useRules } from "./key-layers.ts";
import { openKeysEditor } from "./keys-editor-hold.tsx";
import { messages } from "./messages.ts";
import { Keys } from "./own.ts";

/** The `pi.commands.keys` preference's row in the person's settings, titled and described by its registration. */
export function KeysPreference({ label, description }: PreferenceRowProps) {
	const { t } = useMessages(messages);
	const host = useHost();
	const [entries] = usePreference(Keys);
	const commands = useDeclaredCommands();
	const rules = useRegistry(KeyRules);
	const [apple] = useState(appleDevice);
	const skipped = bindingsOf(commands, useRules(rules, entries), apple).problems.filter(
		(problem) => problem.layer === "person",
	).length;
	const changed = Object.keys(entries).length;
	const summary = [
		changed === 0 ? t("editorSummaryNone") : t("editorSummary", changed),
		skipped === 0 ? undefined : t("editorSkipped", skipped),
	]
		.filter((part) => part !== undefined)
		.join(" · ");
	return (
		<RowList>
			<ValueRow
				data={{ "data-keys-open": "" }}
				description={description}
				label={label}
				onChoose={() => openKeysEditor(host)}
				value={summary}
			/>
		</RowList>
	);
}
