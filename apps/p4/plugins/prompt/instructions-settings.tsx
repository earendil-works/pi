// The instructions kind's Settings part: the text as one row (up to two lines, muted), opening its editor in a sheet
// for a caller with Edit (unless the host shows the part read-only); without Edit the row opens the whole text to
// read. The editor saves as the person types (800 ms after the last keystroke), and when the field loses the focus or
// the sheet closes: no Save; a quiet "Saving…" or "Saved" beside the field, a refusal under it with the text kept (the
// next keystroke or leaving tries again). The editor starts from the live text and keeps the person's draft while it
// is open; closed, the row shows the live text. Empty and editable (a thing just made: the add sheet makes it at once
// and opens this face), the editor opens by itself, its field focused, once per showing.

import { Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { type WithTicks, withTicks } from "@earendil-works/p4/v1";
import {
	RowList,
	SheetFrame,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useSheet,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useRef, useState } from "react";
import type { InstructionsKind } from "./contract.ts";
import styles from "./instructions.module.css";
import { messages } from "./messages.ts";

/** How long (ms) after the last keystroke the editor saves. */
const SAVE_AFTER = 800;

/** The editor's sheet. */
const EDITOR = "instructions";

/** The Settings part: the text's row, its editor (see the file's head). */
export function InstructionsSettings({ thing, ref, readOnly }: ThingSettingsProps<typeof InstructionsKind>) {
	// `undefined` without Read (Edit gives it).
	const text = useWatch(withTicks(ref, "read")?.text);
	const edit = readOnly ? undefined : withTicks(ref, "edit");
	const { t } = useMessages(messages);
	const sheet = useSheet();
	// Opened by itself once: closed again, it stays closed.
	const opened = useRef(false);
	const empty = text === "" && edit !== undefined;
	useEffect(() => {
		if (!empty || opened.current) return;
		opened.current = true;
		sheet.open(EDITOR);
	}, [empty, sheet]);
	if (text === undefined) return null;
	return (
		<>
			<RowList>
				<TextRow
					data={{ "data-instructions-text": "" }}
					empty={t("empty")}
					onChoose={() => sheet.open(EDITOR)}
					text={text}
				/>
			</RowList>
			{sheet.isOpen(EDITOR) ? (
				<SheetFrame onClose={sheet.close} title={t("text")}>
					{edit === undefined ? (
						<Text className={styles.text}>{text === "" ? t("empty") : text}</Text>
					) : (
						// Keyed by the thing: another thing shown in the same place gets a new editor, never this draft.
						<Editor key={thing} set={edit.set} text={text} />
					)}
				</SheetFrame>
			) : null}
		</>
	);
}

/** The editor over the live `text`, saving the draft with `set` (see the file's head). */
function Editor({
	text,
	set,
}: {
	readonly text: string;
	readonly set: WithTicks<typeof InstructionsKind.contract, ["edit"]>["set"];
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [draft, setDraft] = useState(text);
	// Whether a save has landed since the editor opened ("Saved" while nothing is pending).
	const [saved, setSaved] = useState(false);
	// What the store holds as far as this editor knows: a draft equal to it has nothing to save.
	const stored = useRef(text);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const latest = useRef(draft);
	latest.current = draft;
	const save = useCallback(() => {
		clearTimeout(timer.current);
		const next = latest.current;
		if (next === stored.current) return;
		action.run(async (ctx) => {
			await set({ text: next }, ctx);
			stored.current = next;
			setSaved(true);
		});
	}, [set, action]);
	// Leaving (the sheet closed, the page moved on): what was typed since the last save is saved.
	useEffect(() => save, [save]);
	return (
		<Stack gap="xSmall">
			<Field.Root className={styles.field}>
				<Field.Label>
					{t("text")}
					<span
						className={styles.saving}
						data-instructions-saving={action.pending ? "saving" : saved ? "saved" : ""}
					>
						{action.pending ? t("saving") : saved && action.error === undefined ? t("saved") : ""}
					</span>
				</Field.Label>
				<TextArea
					autoFocus
					data-instructions-editor=""
					onBlur={save}
					onValueChange={(value: string) => {
						setDraft(value);
						clearTimeout(timer.current);
						timer.current = setTimeout(save, SAVE_AFTER);
					}}
					rows={10}
					value={draft}
				/>
			</Field.Root>
			{action.error === undefined ? null : (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</Stack>
	);
}
