// The coding tools' switches (target §3, §18, §20 "Override here"): one switch per tool the kind knows (`CODING_TOOLS`;
// a name in `disabled` that no tool has any more doesn't show), on unless switched off. The kind's Settings part
// (`CodingToolsSettings`: shown to a Read holder, saved by an Edit holder unless shown read-only, as a thing from above
// is; the kind has no view, so opening one shows its Settings face with it) and its make step (`CodingToolsMake`: all
// on). The form keeps only what the person changed over the live value, so a save writes their changes over the
// switches as they are then (another editor's change to a switch they left alone stays). One column, desktop and phone
// alike.

import { Button, SelectionControlAndLabel, Stack, Switch, Text } from "@earendil-works/elanor-react";
import { withTicks } from "@earendil-works/p4/v1";
import {
	type MakeProps,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useMessageText,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useRef, useState } from "react";
import { CODING_TOOLS, type CodingToolsKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** Nothing switched off: every tool on. */
const ALL_ON: readonly string[] = [];

/** The make step: every tool on; its Next hands the switches on. */
export function CodingToolsMake({ onReady }: MakeProps<{ readonly disabled: string[] }>) {
	const { t } = useMessages(messages);
	return <SwitchesForm done={t("next")} onDone={(disabled) => onReady({ disabled })} value={ALL_ON} />;
}

/**
 * The Settings part: the switches, shown to a reader (Read) and saved by a caller with Edit, unless the screen showing
 * them writes elsewhere (`readOnly`: shown from above).
 */
export function CodingToolsSettings({ ref, readOnly }: ThingSettingsProps<typeof CodingToolsKind>) {
	const value = useWatch(withTicks(ref, "read")?.disabled);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const action = useAction();
	const { t } = useMessages(messages);
	if (value === undefined) return null;
	return (
		<Stack gap="xSmall">
			<SwitchesForm
				done={edit === undefined ? undefined : t("save")}
				// A form that turns read-only (Edit revoked, the thing now from above) drops the person's unsaved edits:
				// it shows the stored value. Keyed by the mode only, so edits survive the value's live updates.
				key={edit === undefined ? "read" : "edit"}
				onDone={(disabled, saved) =>
					action.run(async (ctx) => {
						// `done` is given only with Edit.
						await edit!.setDisabled(disabled, ctx);
						saved();
					})
				}
				value={value}
			/>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</Stack>
	);
}

/** One edit of a switch: on or off, and its number (each edit of the form gets the next one). */
type Edit = { readonly on: boolean; readonly n: number };

/**
 * The switches over the live `value` (the tools switched off): `onDone` with the person's changes over `value` as it
 * is then, and `saved` to call once they are stored (the switches that save carried follow the value again; edits
 * made since stay); read-only without `done`.
 */
function SwitchesForm({
	value,
	done,
	onDone,
}: {
	readonly value: readonly string[];
	readonly done: string | undefined;
	readonly onDone: (disabled: string[], saved: () => void) => void;
}) {
	const text = useMessageText();
	const [edits, setEdits] = useState<ReadonlyMap<string, Edit>>(new Map());
	/** The number of the form's last edit. */
	const counted = useRef(0);
	const readOnly = done === undefined;
	const on = (tool: string) => edits.get(tool)?.on ?? !value.includes(tool);
	return (
		<form
			data-tools-switches
			onSubmit={(event) => {
				event.preventDefault();
				if (readOnly) return;
				// The names switched off that no tool has any more stay as they are: only the shown switches change.
				const kept = value.filter((name) => !CODING_TOOLS.some((tool) => tool.name === name));
				const off = CODING_TOOLS.filter(({ name }) => !on(name)).map(({ name }) => name);
				const sent = edits;
				onDone([...kept, ...off], () =>
					// Edits made again since the save was sent stay.
					setEdits((now) => new Map([...now].filter(([tool, edit]) => sent.get(tool)?.n !== edit.n))),
				);
			}}
		>
			<Stack gap="small">
				{CODING_TOOLS.map(({ name, label }) => (
					<SelectionControlAndLabel
						control={
							<Switch.Root
								checked={on(name)}
								data-tools-switch={name}
								disabled={readOnly}
								onCheckedChange={(checked) =>
									setEdits((before) => new Map(before).set(name, { on: checked, n: ++counted.current }))
								}
							>
								<Switch.Thumb />
							</Switch.Root>
						}
						key={name}
					>
						{text(label)}
					</SelectionControlAndLabel>
				))}
				{readOnly ? null : (
					<Button data-tools-switches-done type="submit">
						{done}
					</Button>
				)}
			</Stack>
		</form>
	);
}
