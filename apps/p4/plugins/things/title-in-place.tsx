// A name as a title, renamed in place (the one rule of every rename): plain text in a heading (`inline`: in the type
// of a host's header it sits in); with `onRename`, pressing it makes it a text field in the title's own type; Enter or
// leaving it saves a changed name (trimmed; a blank or unchanged one saves nothing), Escape cancels; a refusal shows
// under it with the text kept. A thing's and a place's face and their host's header (`ThingTitle`, `WorkspaceTitle`)
// and the person and group pages draw it. A thing's title keeps the text being typed in its `Name`'s state, which its
// Settings face's Rename row starts the edit through (`title-scope.ts`); any other title in its own.

import { Heading, Stack } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { thingsMessages as messages, NAME_MAX } from "@earendil-works/p4/v1";
import { useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, useState } from "react";
import { ErrorLine } from "./error-line.tsx";
import styles from "./thing-title.module.css";

/** The name being typed (`undefined` while the title shows) and its change: `useState`'s pair. */
type TitleDraft = readonly [draft: string | undefined, setDraft: (draft: string | undefined) => void];

/** `name` as the title (see the file's head); `onRename` saves a new name, none: read only. */
export function TitleInPlace({
	name,
	onRename,
	inline = false,
	draft,
}: {
	readonly name: string;
	readonly onRename: ((name: string, ctx: Context) => Promise<unknown>) | undefined;
	/** In a host's header: the header's own type, not a heading of the face's. */
	readonly inline?: boolean;
	/** Where the text being typed lives (a thing's title's, which its Rename row starts); left out, its own state. */
	readonly draft?: TitleDraft;
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	// The text being edited; `undefined` while the title shows.
	const own = useState<string | undefined>(undefined);
	const [editing, setEditing] = draft ?? own;
	const title = inline ? (
		<span className={styles.inlineTitle} data-things-name="">
			{name}
		</span>
	) : (
		<Heading className={styles.title} data-things-name="" level={2}>
			{name}
		</Heading>
	);
	if (onRename === undefined) return title;
	if (editing === undefined)
		return (
			<button
				className={inline ? styles.inlineButton : styles.titleButton}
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
				className={inline ? styles.inlineInput : styles.titleInput}
				data-things-rename=""
				disabled={action.pending}
				maxLength={NAME_MAX}
				onBlur={save}
				onChange={(event) => setEditing(event.currentTarget.value)}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.key === "Enter") save();
					if (event.key === "Escape") setEditing(undefined);
				}}
				value={editing}
			/>
			{action.error === undefined ? null : <ErrorLine text={t("renameFailed", action.error)} />}
		</Stack>
	);
}
