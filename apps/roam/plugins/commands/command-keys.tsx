// One command's keys in the keys editor (target §21, "Commands and keys"), as a command's row on a desktop and its sheet
// on a phone show them, on one grid so the acts stand in columns at the end: each key in effect a line, its key caps,
// what it says besides (the value it hands, "→ 3"; where it comes from unless that is the plugin's default: From this
// Pi, Yours) and ×, the first line ending with + (a key recorded by pressing it, or typed by name, with its args for a
// command taking them, `key-args.tsx`; "No key" and + the one line of a command with none); past three keys the rest
// under "Show all N keys". Then the other commands a key is also on ("Also on: …", information: a key may run
// different commands in different views); the keys the person removed, each with Restore at the end; why a change of
// the Pi's (to owners) or the person's for it is skipped; Reset (the person's entry deleted) at the end of a line of its
// own while there is one. In a desktop's row, × and + show while the row is hovered or holds the focus (`.reveal`), so
// the keys read clear. × on one of the person's takes it out of their `add`; on a default or one from this Pi it goes
// into their `remove`. A key added with args the layers below have under the same text replaces theirs (it goes into
// `remove` too). One write at a time per command.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, parseKey } from "@earendil-works/pi-roam/v1";
import {
	AddIcon,
	CloseIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type KeyLayer, keyLabel } from "@earendil-works/pi-roam/v1/web/kit";
import { useState } from "react";
import type { EditorRow, RowKey } from "./editor-rows.ts";
import { ArgsField, firstDraft, readArgs } from "./key-args.tsx";
import { KeyCaps } from "./key-caps.tsx";
import {
	type KeyEntries,
	withKey,
	withKeyArgs,
	withKeyRemoved,
	withKeyRestored,
	withoutEntry,
	withoutOwnKey,
} from "./key-entries.ts";
import { KeyField } from "./key-recorder.tsx";
import styles from "./keys-editor.module.css";
import { messages } from "./messages.ts";
import { EMPTY_RECORDING, type Recording } from "./recording.ts";

/** A change of the person's entries, written: the next whole value, computed from the newest one at the write. */
export type KeysWrite = (change: (entries: KeyEntries) => KeyEntries, ctx: Context) => Promise<void>;

/** What a command's keys take. */
export type CommandKeysProps = {
	readonly row: Extract<EditorRow, { readonly kind: "declared" }>;
	readonly apple: boolean;
	/** Whether the reader is an owner: the Pi's file's problems are said to owners only. */
	readonly owner: boolean;
	readonly titleOf: (command: string) => string;
	readonly write: KeysWrite;
};

/** A key being added: its recording and the draft of its args. */
type Adding = { readonly recording: Recording; readonly args: string };

/** The keys a command shows before "Show all N keys". */
const FOLDED = 3;

/** The command's keys and what can be done with them (see the file's head). */
export function CommandKeys({ row, apple, owner, titleOf, write }: CommandKeysProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [adding, setAdding] = useState<Adding | undefined>(undefined);
	const [refused, setRefused] = useState<string | undefined>(undefined);
	const [unfolded, setUnfolded] = useState(false);
	const { command } = row;
	const change = (next: (entries: KeyEntries) => KeyEntries) => action.run((ctx) => write(next, ctx));
	const commit = async () => {
		const asked = adding;
		if (asked === undefined) return;
		const parsed = parseKey(asked.recording.text);
		if (parsed.kind === "invalid") {
			setRefused(t("editorNotAKey", parsed.reason));
			return;
		}
		const args = readArgs(row.args, asked.args);
		if (args.kind === "needed" || args.kind === "invalid") {
			setRefused(args.kind === "needed" ? t("editorArgsNeeded") : t("editorArgsRefused", args.reason));
			return;
		}
		// A key of the layers below with this text would stand beside the person's (theirs is left out): it goes.
		const below = row.keys.some(({ bound }) => bound.text === parsed.text && bound.layer !== "person");
		const done = await change((entries) =>
			args.kind === "none"
				? withKey(entries, command, parsed.text)
				: withKeyArgs(
						below ? withKeyRemoved(entries, command, parsed.text) : entries,
						command,
						parsed.text,
						args.value,
					),
		);
		// Only the key this add was asked from closes: one started since stays.
		if (done.kind === "done") setAdding((now) => (now === asked ? undefined : now));
	};
	// + on the first line's end, after the column of ×: one line for a command with no key.
	const add =
		adding === undefined ? (
			<IconButton
				aria-label={t("editorAdd")}
				className={`${styles.touch} ${styles.add} ${styles.reveal}`}
				data-key-add={command}
				density="compact"
				hierarchy="tertiary"
				onClick={() => {
					setRefused(undefined);
					setAdding({ recording: EMPTY_RECORDING, args: firstDraft(row.args) });
				}}
			>
				<AddIcon />
			</IconButton>
		) : null;
	const folds = row.keys.length > FOLDED;
	const shown = folds && !unfolded ? row.keys.slice(0, FOLDED) : row.keys;
	return (
		<div className={styles.keys} data-command-keys={command}>
			{row.keys.length === 0 ? (
				<div className={styles.key} data-key-none="">
					<span className={styles.noKey}>{t("editorNoKey")}</span>
					{add}
				</div>
			) : null}
			{shown.map((key, at) => (
				<div className={styles.key} data-key={key.bound.text} data-key-layer={key.bound.layer} key={key.bound.text}>
					<KeyCaps apple={apple} className={styles.keyCaps} steps={key.bound.steps} />
					<KeyNotes rowKey={key} />
					<IconButton
						aria-label={t("editorRemoveKey", keyLabel(key.bound.steps, apple))}
						className={`${styles.touch} ${styles.remove} ${styles.reveal}`}
						data-key-remove={key.bound.text}
						density="compact"
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() =>
							change((entries) =>
								key.bound.layer === "person"
									? withoutOwnKey(entries, command, key.bound.text)
									: withKeyRemoved(entries, command, key.bound.text),
							)
						}
					>
						<CloseIcon />
					</IconButton>
					{at === 0 ? add : null}
					{key.also.length === 0 ? null : (
						<span className={styles.also} data-key-also="">
							{t("editorAlso", key.also.map(titleOf))}
						</span>
					)}
				</div>
			))}
			{folds ? (
				<Button
					aria-expanded={unfolded}
					className={`${styles.touch} ${styles.quiet} ${styles.fold}`}
					data-keys-fold={unfolded ? "open" : "folded"}
					density="compact"
					hierarchy="tertiary"
					iconEnd={unfolded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
					onClick={() => setUnfolded(!unfolded)}
				>
					{unfolded ? t("editorShowFewerKeys") : t("editorShowAllKeys", row.keys.length)}
				</Button>
			) : null}
			{row.removed.map((text) => {
				const parsed = parseKey(text);
				const label = parsed.kind === "key" ? keyLabel(parsed.steps, apple) : text;
				return (
					<div className={styles.key} data-key-removed={text} key={`removed:${text}`}>
						<span className={styles.removed}>{t("editorRemoved", label)}</span>
						<Button
							aria-label={t("editorRestoreKey", label)}
							className={`${styles.touch} ${styles.quiet} ${styles.restore}`}
							data-key-restore={text}
							density="compact"
							disabled={action.pending}
							hierarchy="tertiary"
							onClick={() => change((entries) => withKeyRestored(entries, command, text))}
						>
							{t("editorRestore")}
						</Button>
					</div>
				);
			})}
			{row.problems.map((problem) =>
				problem.layer !== "person" && !owner ? null : (
					<ErrorLine
						key={`${problem.layer}:${problem.reason}`}
						text={t(PROBLEM_WORDS[problem.layer], problem.reason)}
					/>
				),
			)}
			{adding === undefined ? (
				row.changed ? (
					<div className={styles.acts}>
						<Button
							aria-label={t("editorResetCommand", row.title)}
							className={`${styles.touch} ${styles.quiet}`}
							data-key-reset={command}
							density="compact"
							disabled={action.pending}
							hierarchy="tertiary"
							onClick={() => change((entries) => withoutEntry(entries, command))}
						>
							{t("editorReset")}
						</Button>
					</div>
				) : null
			) : (
				<div className={styles.form} data-key-form={command}>
					<KeyField
						apple={apple}
						onCancel={() => setAdding(undefined)}
						onCommit={() => void commit()}
						onRecording={(next) => {
							setRefused(undefined);
							setAdding({ ...adding, recording: next });
						}}
						recording={adding.recording}
					/>
					<ArgsField
						args={row.args}
						draft={adding.args}
						onDraft={(next) => {
							setRefused(undefined);
							setAdding({ ...adding, args: next });
						}}
					/>
					<ErrorLine text={refused} />
					<div className={styles.acts}>
						<Button
							className={styles.touch}
							data-key-cancel=""
							hierarchy="secondary"
							onClick={() => setAdding(undefined)}
						>
							{t("editorCancel")}
						</Button>
						<Button
							className={styles.touch}
							data-key-save=""
							disabled={adding.recording.text.trim() === "" || action.pending}
							hierarchy="primary"
							onClick={() => void commit()}
						>
							{t("editorAddShort")}
						</Button>
					</div>
				</div>
			)}
			<ErrorLine text={action.error} />
		</div>
	);
}

/** What a key line says besides its caps: its args, and where it comes from unless that is the plugin's default. */
function KeyNotes({ rowKey }: { readonly rowKey: RowKey }) {
	const { t } = useMessages(messages);
	const { args, bound } = rowKey;
	const notes = [
		args === undefined ? undefined : t("editorWithArgs", args),
		bound.layer === "default" ? undefined : t(SOURCE_WORDS[bound.layer]),
	].filter((note) => note !== undefined);
	return <span className={styles.source}>{notes.join(" · ")}</span>;
}

/** Where a key comes from, in the editor's words; a default says nothing. */
const SOURCE_WORDS = {
	person: "editorYours",
	pi: "editorFromPi",
	admin: "editorFromPolicy",
} as const satisfies Record<Exclude<KeyLayer, "default">, string>;

/** A skipped change's words, by its layer. */
const PROBLEM_WORDS = {
	person: "editorYourProblem",
	pi: "editorPiProblem",
	admin: "editorPolicyProblem",
} as const satisfies Record<Exclude<KeyLayer, "default">, string>;
