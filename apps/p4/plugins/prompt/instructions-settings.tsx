// The instructions kind's Settings part: the text as one row (up to two lines, muted), opening its editor in a sheet
// for a caller with Edit (unless the host shows the part read-only); without Edit the row opens the whole text to
// read. The editor saves as the person types (800 ms after the last keystroke), and when the field loses the focus or
// the sheet closes: no Save. Saves go one at a time, in order, so the text last typed lands last. A quiet "Saving…" or
// "Saved" beside the field, a refusal under it with the text kept (the next keystroke or leaving tries again). The
// editor starts from the live text and keeps the person's draft while it is open; closed, the row shows the live text.
// Empty and editable (a thing just made: the add sheet makes it at once and opens this face), the editor opens by
// itself, its field focused, once per showing.

import { Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	type Held,
	RowList,
	SheetFrame,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useSheet,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { InstructionsKind } from "./contract.ts";
import styles from "./instructions.module.css";
import { messages } from "./messages.ts";

/** How long (ms) after the last keystroke the editor saves. */
const SAVE_AFTER = 800;

/** The editor's sheet. */
const EDITOR = "instructions";

/** The Settings part: the text's row, its editor (see the file's head). */
export function InstructionsSettings({ held, readOnly }: ThingSettingsProps<typeof InstructionsKind>) {
	// `undefined` without Read (Edit gives it).
	const text = useWatch(held.can.read?.text);
	const edit = readOnly ? undefined : held.can.edit;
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
					data={{ ...PANE_OPENS, "data-instructions-text": "" }}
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
						<Editor edit={edit} held={held} text={text} />
					)}
				</SheetFrame>
			) : null}
		</>
	);
}

/** The editor over the live `text`, saving the draft through `edit` (see the file's head). */
function Editor({
	text,
	held,
	edit,
}: {
	readonly text: string;
	readonly held: Held<typeof InstructionsKind.contract>;
	readonly edit: Access<typeof InstructionsKind.contract, "edit">;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [draft, setDraft] = useState(text);
	// Whether a save has landed since the editor opened ("Saved" while nothing is pending).
	const [saved, setSaved] = useState(false);
	// What the store holds as far as this editor knows: a draft equal to it has nothing to save.
	const stored = useRef(text);
	// The draft as last typed (set where it is typed): what the next save sends.
	const latest = useRef(text);
	// The save out now. Saves go one at a time, in order, so the text last typed lands last: one asked while another is
	// out waits for it, then compares the text typed by then with what that one stored.
	const out = useRef<Promise<void> | undefined>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const save = async () => {
		clearTimeout(timer.current);
		while (out.current !== undefined) await out.current;
		const next = latest.current;
		if (next === stored.current) return;
		const saving = action
			.run((ctx) => edit.set({ text: next }, ctx))
			.then((result) => {
				out.current = undefined;
				if (result.kind === "failed") return;
				stored.current = next;
				setSaved(true);
			});
		out.current = saving;
		await saving;
	};
	// Leaving (the sheet closed, the page moved on): what was typed since the last save is saved, after any save out.
	const leave = useEffectEvent(() => void save());
	useEffect(() => () => leave(), []);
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
						latest.current = value;
						clearTimeout(timer.current);
						timer.current = setTimeout(save, SAVE_AFTER);
					}}
					rows={10}
					value={draft}
				/>
			</Field.Root>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
