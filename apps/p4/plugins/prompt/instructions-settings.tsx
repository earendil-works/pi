// The instructions kind's Settings part: the text as one row, opening its editor in a sheet for a caller with Edit.
// The editor saves as the person types, on blur and on close: no Save. Saves go one at a time in one queue per thing
// that outlives the editor (`instructions-saves.ts`), so the text last typed lands last, also across a close and a
// reopen. A clean editor follows live text without writing it back. A refused draft can be retried directly or on
// close. "Saved" shows only once the store holds the text the field shows.

import { Button, Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import {
	type Access,
	ErrorLine,
	RowList,
	SheetFrame,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	useSheet,
	useWatch,
} from "@earendil-works/p4/v1/web";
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
					data={{ "data-instructions-text": "" }}
					empty={t("empty")}
					{...(edit === undefined && text === "" ? {} : { onChoose: () => sheet.open(EDITOR) })}
					text={text}
				/>
			</RowList>
			{sheet.isOpen(EDITOR) || edit === undefined ? null : <ErrorLine text={saves?.error} />}
			{sheet.isOpen(EDITOR) ? (
				<SheetFrame onClose={sheet.close} title={t("kindTitle")}>
					{edit === undefined ? (
						<Text className={styles.text}>{text === "" ? t("empty") : text}</Text>
					) : (
						<Editor edit={edit} text={text} thing={thing} />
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
	edit,
}: {
	readonly thing: InstructionsId;
	readonly text: string;
	readonly edit: Access<typeof InstructionsKind.contract, "edit">;
}) {
	const { t } = useMessages(messages);
	const action = useAction(edit);
	const [saves, queue] = useSaves(thing);
	// While an earlier opening's text isn't stored (a save out, or refused), that text: the person's last, not the
	// store's.
	const [draft, setDraft] = useState(() =>
		saves !== undefined && (saves.out || saves.error !== undefined) ? saves.want : undefined,
	);
	// Follow live text while clean. Leaving a clean editor must never undo another person's edit.
	const value = draft ?? text;
	if (draft !== undefined && !saves?.out && saves?.error === undefined && draft === text) {
		setDraft(undefined);
	}
	// The saves landed before this opening: "Saved" once one more has.
	const [landedBefore] = useState(() => saves?.landed ?? 0);
	const field = useRef<HTMLTextAreaElement>(null);
	// Only a keystroke schedules a write. Undoing all edits before the pause cancels it unless a write
	// is already out, in which case the undo has to follow that write.
	const pending = useRef<string | undefined>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
	const send = (next: string) => {
		clearTimeout(timer.current);
		pending.current = undefined;
		askSave(queue, next, text, (wanted) => action.run((ctx) => edit.set({ text: wanted }, ctx)));
	};
	const flush = () => {
		if (pending.current !== undefined) send(pending.current);
	};
	// Leaving also retries a previously refused draft, but never resubmits a clean field.
	const leave = useEffectEvent(() => {
		clearTimeout(timer.current);
		if (queue.read()?.error !== undefined) send(value);
		else flush();
	});
	useEffect(() => () => leave(), []);
	useEffect(() => {
		if (draft === undefined) {
			clearTimeout(timer.current);
			pending.current = undefined;
		}
	}, [draft]);
	const saving = saves?.out === true;
	// Saved: the store holds what the field shows, by a save of this opening.
	const saved =
		!saving &&
		saves !== undefined &&
		saves.landed > landedBefore &&
		saves.error === undefined &&
		saves.stored === value &&
		text === value;
	return (
		<Stack gap="xSmall">
			<Field.Root className={styles.field}>
				<Field.Label>{t("text")}</Field.Label>
				<TextArea
					autoFocus
					data-instructions-editor=""
					ref={field}
					onBlur={flush}
					onValueChange={(value: string) => {
						clearTimeout(timer.current);
						const next = value === text && !saves?.out && saves?.error === undefined ? undefined : value;
						setDraft(next);
						pending.current = next;
						if (next !== undefined) timer.current = setTimeout(flush, SAVE_AFTER);
					}}
					rows={10}
					value={value}
				/>
				<Field.Description role="status" data-instructions-saving={saving ? "saving" : saved ? "saved" : ""}>
					{saving ? t("saving") : saved ? t("saved") : saves?.error === undefined ? t("autosave") : null}
				</Field.Description>
			</Field.Root>
			{saves?.error === undefined ? null : (
				<Stack direction="row" align="center" gap="small" wrap="wrap">
					<ErrorLine text={saves.error} />
					<Button
						density="compact"
						hierarchy="secondary"
						onClick={() => {
							field.current?.focus();
							send(value);
						}}
					>
						{t("retry")}
					</Button>
				</Stack>
			)}
		</Stack>
	);
}
