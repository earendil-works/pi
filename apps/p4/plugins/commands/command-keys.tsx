// One command's keys in the keys editor (target §21, "Commands and keys"), as the table's cell on a desktop and the
// command's sheet on a phone show them: each key in effect as key caps with where it comes from (Default, From this
// Pi, Yours) and ×, and the other commands it is also on ("Also on: …", information: a key may run different commands in
// different views); the keys the person removed, each with Restore; why a change of the Pi's (to owners) or the
// person's for it is skipped; then + (a key recorded by pressing it, or typed by name) and Reset (the person's entry
// deleted). × on one of the person's takes it out of their `add`; on a default or one from this Pi it goes into their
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
	const sourceOf = (layer: KeyLayer) =>
		layer === "person" ? t("editorYours") : layer === "pi" ? t("editorFromPi") : t("editorDefault");
	return (
		<div className={styles.keys} data-command-keys={command}>
			{row.keys.length === 0 ? <span className={styles.muted}>{t("editorNoKey")}</span> : null}
			{row.keys.map(({ bound, also }) => (
				<div className={styles.key} data-key={bound.text} data-key-layer={bound.layer} key={bound.text}>
					<KeyCaps apple={apple} steps={bound.steps} />
					<span className={styles.source}>{sourceOf(bound.layer)}</span>
					<IconButton
						aria-label={t("editorRemoveKey", keyLabel(bound.steps, apple))}
						className={styles.touch}
						data-key-remove={bound.text}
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
						<span className={styles.muted}>
							{t("editorRemoved", parsed.kind === "key" ? keyLabel(parsed.steps, apple) : text)}
						</span>
						<Button
							className={styles.touch}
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
				problem.layer === "pi" && !owner ? null : (
					<ErrorLine
						key={`${problem.layer}:${problem.reason}`}
						text={
							problem.layer === "pi"
								? t("editorPiProblem", problem.reason)
								: t("editorYourProblem", problem.reason)
						}
					/>
				),
			)}
			{adding === undefined ? (
				<div className={styles.acts}>
					<IconButton
						aria-label={t("editorAdd")}
						className={styles.touch}
						data-key-add={command}
						hierarchy="tertiary"
						onClick={() => {
							setRefused(undefined);
							setAdding(EMPTY_RECORDING);
						}}
					>
						<AddIcon />
					</IconButton>
					{row.changed ? (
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
					) : null}
				</div>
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
