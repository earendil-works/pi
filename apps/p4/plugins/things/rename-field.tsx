// The name with Rename (the Settings view's General, a person's own details): a field holding the name and a Rename
// button that saves it trimmed; a blank or unchanged name saves nothing. The field stays editable while a save is on
// its way: its answer clears the draft only while the draft is still the one saved, so text typed after Save is kept.
// The save's refusal shows under the field.

import { Button, Field, Input, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { useAction, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { ActionError } from "./action-error.tsx";
import { page } from "./page-messages.ts";

/** `name` in a field with Rename; `onRename` saves the trimmed draft. */
export function RenameField({
	name,
	onRename,
}: {
	readonly name: string;
	readonly onRename: (name: string, ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	const [draft, setDraft] = useState<string | undefined>(undefined);
	const next = draft?.trim();
	return (
		<Stack gap="xSmall">
			<Stack align="end" direction="row" gap="small" wrap="wrap">
				<Field.Root>
					<Field.Label>{t("name")}</Field.Label>
					<Input
						data-things-rename-input=""
						onValueChange={(value: string) => setDraft(value)}
						value={draft ?? name}
					/>
				</Field.Root>
				<Button
					data-things-rename=""
					disabled={next === undefined || next === "" || next === name || action.pending}
					hierarchy="secondary"
					onClick={() => {
						const saved = draft;
						// Narrows only: the button is enabled with a draft alone.
						if (next === undefined) return;
						action.run(async (ctx) => {
							await onRename(next, ctx);
							// Text typed while the save was on its way stays (Astra, ERNDL-1273 round 1).
							setDraft((current) => (current === saved ? undefined : current));
						});
					}}
				>
					{t("rename")}
				</Button>
			</Stack>
			<ActionError text={action.error} />
		</Stack>
	);
}
