// The instructions kind's Settings part: the text as one row (up to two lines, muted), opening its editor in a sheet
// for a caller with Edit (unless the host shows the part read-only); without Edit the row opens the whole text to
// read. The editor saves as the person types (800 ms after the last keystroke), and when the field loses the focus or
// the sheet closes: no Save. Saves go one at a time, in order, in one queue per thing on the page that outlives the
// editor (`instructions-saves.ts`), so the text last typed lands last, also across a close and a reopen (which starts
// from the text still being saved). A quiet "Saving…" or "Saved" beside the field ("Saved" only once the store holds
// the text the field shows), a refusal under it with the text kept (the next keystroke or leaving tries again); a
// refusal of the save made at the close shows under the row, and the editor opened again starts from the text it
// refused. The editor starts from the live text (or the text still unsaved) and keeps the person's draft while it is
// open; closed, the row shows the live text. Empty and editable (a thing just made: the add sheet makes it
// at once and opens this face), the editor opens by itself, its field focused, once per showing.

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
import type { InstructionsId, InstructionsKind } from "./contract.ts";
import styles from "./instructions.module.css";
import { askSave, useSaves } from "./instructions-saves.ts";
import { messages } from "./messages.ts";

/** How long (ms) after the last keystroke the editor saves. */
const SAVE_AFTER = 800;

/** The editor's sheet. */
const EDITOR = "instructions";

/** The Settings part: the text's row, its editor (see the file's head). */
export function InstructionsSettings({ thing, held, readOnly }: ThingSettingsProps<typeof InstructionsKind>) {
	// `undefined` without Read (Edit gives it).
	const text = useWatch(held.can.read?.text);
	const edit = readOnly ? undefined : held.can.edit;
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const [saves] = useSaves(thing);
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
			{sheet.isOpen(EDITOR) ? null : <ErrorLine text={saves?.error} />}
			{sheet.isOpen(EDITOR) ? (
				<SheetFrame onClose={sheet.close} title={t("text")}>
					{edit === undefined ? (
						<Text className={styles.text}>{text === "" ? t("empty") : text}</Text>
					) : (
						<Editor edit={edit} held={held} text={text} thing={thing} />
					)}
				</SheetFrame>
			) : null}
		</>
	);
}

/** The editor over the live `text`, saving the draft through `edit` in thing `thing`'s queue (see the file's head). */
function Editor({
	thing,
	text,
	held,
	edit,
}: {
	readonly thing: InstructionsId;
	readonly text: string;
	readonly held: Held<typeof InstructionsKind.contract>;
	readonly edit: Access<typeof InstructionsKind.contract, "edit">;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const [saves, queue] = useSaves(thing);
	// While an earlier opening's text isn't stored (a save out, or refused), that text: the person's last, not the
	// store's.
	const [draft, setDraft] = useState(() =>
		saves !== undefined && (saves.out || saves.error !== undefined) ? saves.want : text,
	);
	// The saves landed before this opening: "Saved" once one more has.
	const [landedBefore] = useState(() => saves?.landed ?? 0);
	// The draft as last typed (set where it is typed): what the next save asks for.
	const latest = useRef(draft);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const save = () => {
		clearTimeout(timer.current);
		askSave(queue, latest.current, text, (next) => action.run((ctx) => edit.set({ text: next }, ctx)));
	};
	// Leaving (the sheet closed, the page moved on): what was typed since the last save joins the queue.
	const leave = useEffectEvent(save);
	useEffect(() => () => leave(), []);
	const saving = saves?.out === true;
	// Saved: the store holds what the field shows, by a save of this opening.
	const saved =
		!saving &&
		saves !== undefined &&
		saves.landed > landedBefore &&
		saves.error === undefined &&
		saves.stored === draft;
	return (
		<Stack gap="xSmall">
			<Field.Root className={styles.field}>
				<Field.Label>
					{t("text")}
					<span className={styles.saving} data-instructions-saving={saving ? "saving" : saved ? "saved" : ""}>
						{saving ? t("saving") : saved ? t("saved") : ""}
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
			<ErrorLine text={saves?.error} />
		</Stack>
	);
}
