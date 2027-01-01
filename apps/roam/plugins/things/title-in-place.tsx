// A name as a title, renamed in place (the one rule of every rename).
// A thing's title keeps the text being typed in its `Name`'s state, which its Settings face's Rename row starts the
// edit through (`title-scope.ts`); any other title in its own.

import { Heading, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import { thingsMessages as messages, NAME_MAX } from "@earendil-works/pi-roam/v1";
import { useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./thing-title.module.css";

/** The name being typed (`undefined` while the title shows) and its change: `useState`'s pair. */
type TitleDraft = readonly [draft: string | undefined, setDraft: (draft: string | undefined) => void];

/** `name` as the title (see the file's head); `onRename` saves a new name, none: read only. */
export function TitleInPlace({
	name,
	onRename,
	draft,
}: {
	readonly name: string;
	readonly onRename: ((name: string, ctx: Context) => Promise<unknown>) | undefined;
	/** Where the text being typed lives (a thing's title's, which its Rename row starts); left out, its own state. */
	readonly draft?: TitleDraft;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// The text being edited; `undefined` while the title shows.
	const own = useState<string | undefined>(undefined);
	const [editing, setEditing] = draft ?? own;
	const title = (
		<Heading className={styles.title} data-things-name="" level={2}>
			{name}
		</Heading>
	);
	if (onRename === undefined) return title;
	if (editing === undefined)
		return (
			<button
				className={styles.titleButton}
				data-things-rename-open=""
				onClick={() => setEditing(name)}
				type="button"
			>
				{title}
			</button>
		);
	const save = () => {
		const next = editing.trim();
		if (next === "" || next === name) return setEditing(undefined);
		action.run(async (ctx) => {
			await onRename(next, ctx);
			setEditing(undefined);
		});
	};
	return (
		<Stack gap="xxSmall">
			<input
				aria-label={name}
				autoComplete="off"
				// biome-ignore lint/a11y/noAutofocus: the press that asked to rename puts the cursor in the name.
				autoFocus
				className={styles.titleInput}
				data-things-rename=""
				disabled={action.pending}
				maxLength={NAME_MAX}
				onBlur={save}
				onChange={(event) => setEditing(event.currentTarget.value)}
				onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
					const { isComposing, keyCode } = event.nativeEvent;
					if (isComposing || keyCode === 229) return;
					// Blur is the single save path: disabling a focused field can itself blur it (Chrome 161 does).
					if (event.key === "Enter") event.currentTarget.blur();
					if (event.key !== "Escape") return;
					// The innermost active thing takes Escape: it cancels the edit only, never also closing the dialog or
					// modal route the title is in (Base UI's dismissal listens on the document); the next Escape does.
					event.stopPropagation();
					setEditing(undefined);
				}}
				value={editing}
			/>
			{action.error === undefined ? null : <ErrorLine text={t("renameFailed", action.error)} />}
		</Stack>
	);
}
