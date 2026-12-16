// One command's keys in the keys editor (target §21, "Commands and keys"), as a command's row on a desktop and its sheet
// on a phone show them, on one grid so the acts stand in columns at the end: each key in effect a line, its key caps,
// where it comes from (Default, From this Pi, Yours) and ×, the first line ending with + (a key recorded by pressing
// it, or typed by name; "No key" and + the one line of a command with none), then the other commands a key is also on
// ("Also on: …", information: a key may run different commands in different views); the keys the person removed, each
// with Restore at the end; why a change of the Pi's (to owners) or the person's for it is skipped; Reset (the person's
// entry deleted) at the end of a line of its own while there is one. In a desktop's row, × and + show while the row is
// hovered or holds the focus (`.reveal`), so the keys read clear. × on one of the person's takes it out of their `add`; on a default or one from this Pi it goes into their
// `remove`. One write at a time per command.

import { Button, IconButton } from "@earendil-works/elanor-react";
import { type Context, parseKey } from "@earendil-works/p4/v1";
import { AddIcon, CloseIcon, ErrorLine, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type KeyLayer, keyLabel } from "@earendil-works/p4/v1/web/kit";
import { useState } from "react";
import type { EditorRow } from "./editor-rows.ts";
import { KeyCaps } from "./key-caps.tsx";
import {
	type KeyEntries,
	withKey,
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

/** The command's keys and what can be done with them (see the file's head). */
export function CommandKeys({ row, apple, owner, titleOf, write }: CommandKeysProps) {
	const { t } = useMessages(messages);
	const action = useAction();
	const [adding, setAdding] = useState<Recording | undefined>(undefined);
	const [refused, setRefused] = useState<string | undefined>(undefined);
	const { command } = row;
	const change = (next: (entries: KeyEntries) => KeyEntries) => action.run((ctx) => write(next, ctx));
	const commit = async () => {
		const asked = adding;
		if (asked === undefined) return;
		const parsed = parseKey(asked.text);
		if (parsed.kind === "invalid") {
			setRefused(t("editorNotAKey", parsed.reason));
			return;
		}
		const done = await change((entries) => withKey(entries, command, parsed.text));
		// Only the recording this add was asked from closes: one started since stays.
		if (done.kind === "done") setAdding((now) => (now === asked ? undefined : now));
	};
	const sourceOf = (layer: KeyLayer) => t(SOURCE_WORDS[layer]);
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
					setAdding(EMPTY_RECORDING);
				}}
			>
				<AddIcon />
			</IconButton>
		) : null;
	return (
		<div className={styles.keys} data-command-keys={command}>
			{row.keys.length === 0 ? (
				<div className={styles.key} data-key-none="">
					<span className={styles.noKey}>{t("editorNoKey")}</span>
					{add}
				</div>
			) : null}
			{row.keys.map(({ bound, also }, at) => (
				<div className={styles.key} data-key={bound.text} data-key-layer={bound.layer} key={bound.text}>
					<KeyCaps apple={apple} className={styles.keyCaps} steps={bound.steps} />
					<span className={styles.source}>{sourceOf(bound.layer)}</span>
					<IconButton
						aria-label={t("editorRemoveKey", keyLabel(bound.steps, apple))}
						className={`${styles.touch} ${styles.remove} ${styles.reveal}`}
						data-key-remove={bound.text}
						density="compact"
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() =>
							change((entries) =>
								bound.layer === "person"
									? withoutOwnKey(entries, command, bound.text)
									: withKeyRemoved(entries, command, bound.text),
							)
						}
					>
						<CloseIcon />
					</IconButton>
					{at === 0 ? add : null}
					{also.length === 0 ? null : (
						<span className={styles.also} data-key-also="">
							{t("editorAlso", also.map(titleOf).join(", "))}
						</span>
					)}
				</div>
			))}
			{row.removed.map((text) => {
				const parsed = parseKey(text);
				return (
					<div className={styles.key} data-key-removed={text} key={`removed:${text}`}>
						<span className={styles.removed}>
							{t("editorRemoved", parsed.kind === "key" ? keyLabel(parsed.steps, apple) : text)}
						</span>
						<Button
							className={`${styles.touch} ${styles.restore}`}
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
							className={styles.touch}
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
							setAdding(next);
						}}
						recording={adding}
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
							disabled={adding.text.trim() === "" || action.pending}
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

/** Where a key comes from, in the editor's words. */
const SOURCE_WORDS = {
	person: "editorYours",
	pi: "editorFromPi",
	admin: "editorFromPolicy",
	default: "editorDefault",
} as const satisfies Record<KeyLayer, string>;

/** A skipped change's words, by its layer. */
const PROBLEM_WORDS = {
	person: "editorYourProblem",
	pi: "editorPiProblem",
	admin: "editorPolicyProblem",
} as const satisfies Record<Exclude<KeyLayer, "default">, string>;
