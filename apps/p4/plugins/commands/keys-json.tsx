// The keys editor's file tools (target §21, "Commands and keys"), for people who like files, in a menu at the end of
// the editor's search (⋯): the person's entries as JSON, in `keybindings.json`'s shape. Edit as JSON (a sheet with the
// entries as text, checked on save: a JSON object of `{ add, remove }` per command, every key one that reads; the whole
// value replaced), Import (a file read and checked, then a sheet saying what changes per command before Replace),
// Export (a download of the entries, a link), Copy as JSON (to the clipboard, to start or extend the Pi's file). Each
// write replaces the person's whole value: it is theirs alone. A file that can't be read, or a copy that fails, says so
// under the search.

import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { parseKey } from "@earendil-works/p4/v1";
import {
	ErrorLine,
	Menu,
	MoreHorizIcon,
	RowList,
	SheetFrame,
	useAction,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/p4/v1/web";
import { keyLabel } from "@earendil-works/p4/v1/web/kit";
import { type ChangeEvent, useMemo, useRef, useState } from "react";
import type { KeysWrite } from "./command-keys.tsx";
import { changesBetween, type EntryChange, type KeyEntries, readEntries } from "./key-entries.ts";
import styles from "./keys-editor.module.css";
import { messages } from "./messages.ts";

/** The schema a file names (`keybindings.json`'s and an export's). */
const SCHEMA = "https://pi.dev/schemas/p4-keys.json";

/** The tools' menu, the failure of a read or a copy, and their sheets while open. */
export function KeysJson({
	entries,
	apple,
	titleOf,
	write,
}: {
	readonly entries: KeyEntries;
	readonly apple: boolean;
	readonly titleOf: (command: string) => string;
	readonly write: KeysWrite;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const copying = useAction();
	const file = useRef<HTMLInputElement>(null);
	const [imported, setImported] = useState<KeyEntries | undefined>(undefined);
	const [unreadable, setUnreadable] = useState<string | undefined>(undefined);
	const json = useMemo(() => JSON.stringify({ $schema: SCHEMA, ...entries }, null, "\t"), [entries]);
	const href = `data:application/json;charset=utf-8,${encodeURIComponent(json)}`;
	// The latest selection's number: a file read after another was picked since shows nothing.
	const picking = useRef(0);
	const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
		const picked = event.currentTarget.files?.[0];
		event.currentTarget.value = "";
		if (picked === undefined) return;
		picking.current += 1;
		const asked = picking.current;
		let text: string;
		try {
			text = await picked.text();
		} catch (error) {
			if (asked === picking.current)
				setUnreadable(t("editorUnreadable", error instanceof Error ? error.message : String(error)));
			return;
		}
		if (asked !== picking.current) return;
		const read = readEntries(text);
		if (read.kind === "invalid") {
			setUnreadable(t("editorUnreadable", read.reason));
			return;
		}
		setUnreadable(undefined);
		setImported(read.entries);
		sheet.open(IMPORT);
	};
	return (
		<>
			<Menu.Root>
				<Menu.Trigger
					render={
						<IconButton
							aria-label={t("editorTools")}
							className={styles.touch}
							data-keys-tools=""
							density="default"
							hierarchy="tertiary"
						/>
					}
				>
					<MoreHorizIcon />
				</Menu.Trigger>
				<Menu.Portal>
					<Menu.Positioner align="end">
						<Menu.Popup data-keys-tools-popup="">
							<Menu.Item data-keys-json="" onClick={() => sheet.open(EDIT)}>
								{t("editorEditJson")}
							</Menu.Item>
							<Menu.Item data-keys-import="" onClick={() => file.current?.click()}>
								{t("editorImport")}
							</Menu.Item>
							<Menu.LinkItem data-keys-export="" download="pi-keys.json" href={href}>
								{t("editorExport")}
							</Menu.LinkItem>
							<Menu.Item
								data-keys-copy=""
								onClick={() => copying.run(() => navigator.clipboard.writeText(json))}
							>
								{t("editorCopy")}
							</Menu.Item>
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
			<input
				accept="application/json,.json"
				aria-label={t("editorImport")}
				className={styles.file}
				data-keys-file=""
				onChange={(event) => void onFile(event)}
				ref={file}
				type="file"
			/>
			<ErrorLine text={unreadable ?? copying.error} />
			{sheet.isOpen(EDIT) ? <EditJson json={json} onClose={() => sheet.close()} write={write} /> : null}
			{sheet.isOpen(IMPORT) && imported !== undefined ? (
				<ImportSheet
					after={imported}
					apple={apple}
					before={entries}
					onClose={() => sheet.close()}
					titleOf={titleOf}
					write={write}
				/>
			) : null}
		</>
	);
}

/** The tools' sheets. */
const EDIT = "edit-json";
const IMPORT = "import";

/** Edit as JSON: the entries as text, checked on Save, then written whole. */
function EditJson({
	json,
	write,
	onClose,
}: {
	readonly json: string;
	readonly write: KeysWrite;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [text, setText] = useState(json);
	const [invalid, setInvalid] = useState<string | undefined>(undefined);
	const save = async () => {
		const read = readEntries(text);
		if (read.kind === "invalid") {
			setInvalid(t("editorUnreadable", read.reason));
			return;
		}
		const done = await action.run((ctx) => write(() => read.entries, ctx));
		if (done.kind === "done") onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={t("editorEditJson")}>
			<div className={styles.form} data-keys-json-sheet="">
				<TextArea
					aria-label={t("editorEditJson")}
					data-keys-json-text=""
					monospace
					onValueChange={(next: string) => {
						setText(next);
						setInvalid(undefined);
					}}
					rows={16}
					value={text}
				/>
				<ErrorLine text={invalid ?? action.error} />
				<div className={styles.acts}>
					<Button className={styles.touch} hierarchy="secondary" onClick={onClose}>
						{t("editorCancel")}
					</Button>
					<Button
						className={styles.touch}
						data-keys-json-save=""
						disabled={action.pending}
						hierarchy="primary"
						onClick={() => void save()}
					>
						{t("editorSave")}
					</Button>
				</div>
			</div>
		</SheetFrame>
	);
}

/** Import: what replacing the entries changes, per command, then Replace. */
function ImportSheet({
	before,
	after,
	apple,
	titleOf,
	write,
	onClose,
}: {
	readonly before: KeyEntries;
	readonly after: KeyEntries;
	readonly apple: boolean;
	readonly titleOf: (command: string) => string;
	readonly write: KeysWrite;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const changes = useMemo(() => changesBetween(before, after), [before, after]);
	const replace = async () => {
		const done = await action.run((ctx) => write(() => after, ctx));
		if (done.kind === "done") onClose();
	};
	return (
		<SheetFrame onClose={onClose} title={t("editorImportTitle")}>
			<div className={styles.form} data-keys-import-sheet="">
				{changes.length === 0 ? (
					<Text>{t("editorImportNothing")}</Text>
				) : (
					<RowList data={{ "data-keys-import-changes": "" }}>
						{changes.map((change) => (
							<ValueRow
								data={{ "data-keys-import-change": change.command }}
								key={change.command}
								label={titleOf(change.command)}
								value={<ChangeWords apple={apple} change={change} />}
							/>
						))}
					</RowList>
				)}
				<ErrorLine text={action.error} />
				<div className={styles.acts}>
					<Button className={styles.touch} hierarchy="secondary" onClick={onClose}>
						{t("editorCancel")}
					</Button>
					<Button
						className={styles.touch}
						data-keys-import-replace=""
						disabled={action.pending}
						hierarchy="primary"
						onClick={() => void replace()}
					>
						{t("editorReplace")}
					</Button>
				</div>
			</div>
		</SheetFrame>
	);
}

/** What one command's entry becomes, in words: its keys added and removed after, or back to its defaults. */
function ChangeWords({ change, apple }: { readonly change: EntryChange; readonly apple: boolean }) {
	const { t } = useMessages(messages);
	if (change.after === undefined) return t("editorBackToDefaults");
	const label = (text: string) => {
		const parsed = parseKey(text);
		return parsed.kind === "key" ? keyLabel(parsed.steps, apple) : text;
	};
	// A key with extras says them, so a change of its args or its flag alone shows too.
	const added = (change.after.add ?? []).map((binding) => {
		if (typeof binding === "string") return label(binding);
		const extras = [
			binding.inKeptViews === true ? t("editorInKeptViews") : undefined,
			binding.args === undefined ? undefined : t("editorWithArgs", JSON.stringify(binding.args)),
		].filter((part) => part !== undefined);
		return extras.length === 0 ? label(binding.key) : `${label(binding.key)} (${extras.join(", ")})`;
	});
	const removed = (change.after.remove ?? []).map(label);
	return [
		added.length === 0 ? undefined : t("editorAdds", added.join(", ")),
		removed.length === 0 ? undefined : t("editorRemoves", removed.join(", ")),
	]
		.filter((part) => part !== undefined)
		.join(" · ");
}
