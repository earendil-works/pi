// The instructions kind's Settings part: the text as one row, opening its editor in a sheet for a caller with Edit.
// The editor saves as the person types, on blur and on close: no Save. Saves go one at a time in one queue per thing
// that outlives the editor (`instructions-saves.ts`), so the text last typed lands last, also across a close and a
// reopen. "Saved" shows only once the store holds the text the field shows.

import { Field, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { idOf, type ThingId, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type Access,
	ErrorLine,
	locatedThing,
	RowList,
	RowNote,
	SheetFrame,
	TextRow,
	type ThingSettingsProps,
	useAction,
	useLocate,
	useMessages,
	useSheet,
	useThing,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { type InstructionsId, InstructionsKind } from "./contract.ts";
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
					onChoose={() => sheet.open(EDITOR)}
					text={text}
				/>
			</RowList>
			{sheet.isOpen(EDITOR) ? null : <ErrorLine text={saves?.error} />}
			{sheet.isOpen(EDITOR) ? (
				<SheetFrame onClose={sheet.close} title={t("text")}>
					<InstructionBody edit={edit} text={text} thing={thing} />
				</SheetFrame>
			) : null}
		</>
	);
}

/** The same instructions editor or read-only text, hosted directly in a routed Settings screen. */
export function InstructionTextView({
	workspace,
	thing,
	readOnly,
}: {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly readOnly: boolean;
}) {
	const { t } = useMessages(messages);
	const located = useLocate({ kind: "thing", workspace, thing });
	const row = locatedThing(located);
	const id = row === undefined ? undefined : idOf(InstructionsKind, row);
	const value = useThing(InstructionsKind, workspace, id, ["text"]);
	if (located.kind === "failed") return <ErrorLine text={located.error} />;
	if (value.kind === "failed") return <ErrorLine text={value.error} />;
	if (located.kind === "loading" || value.kind === "loading") return <RowNote>{t("instructionsLoading")}</RowNote>;
	if (id === undefined || value.kind !== "ready" || value.held.can.read === undefined) {
		return <RowNote>{t("instructionsUnavailable")}</RowNote>;
	}
	return (
		<InstructionBody
			edit={readOnly ? undefined : value.held.can.edit}
			key={id}
			text={value.held.data.text}
			thing={id}
		/>
	);
}

/** The old text sheet and the new screen use the same editor and save queue. */
function InstructionBody({
	edit,
	text,
	thing,
}: {
	readonly edit: Access<typeof InstructionsKind.contract, "edit"> | undefined;
	readonly text: string;
	readonly thing: InstructionsId;
}) {
	const { t } = useMessages(messages);
	return edit === undefined ? (
		<Text className={styles.text}>{text === "" ? t("empty") : text}</Text>
	) : (
		<Editor edit={edit} text={text} thing={thing} />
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
