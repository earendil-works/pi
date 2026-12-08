// A thing's name as the title of its Settings face (`thing-settings.tsx`'s head) and of a host's header that titles
// that face (`ThingTitle`, `/v1/web`: the coding app's header): plain text, pressed (where the workspace gives Rename
// on a thing living here the reader is let in on) a text field in place; Enter or leaving it saves a changed name,
// Escape cancels, a refusal shows under it with the text kept. Its own file, apart from the face: `/v1/web` carries
// this one in the base bundle, the face and its Share stay the things plugin's (a live apply changes them).

import { Heading, Stack } from "@earendil-works/elanor-react";
import { type ManagedRow, type ThingId, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { useAction, useLocate, useMessages, useNames, useWorkspace } from "@earendil-works/p4/v1/web";
import { type KeyboardEvent, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./thing-title.module.css";

/**
 * Thing `thing`'s name as seen from `workspace`, for a host's header that titles its Settings face: plain text in the
 * header's type, pressed (where the workspace gives Rename) a text field in place, as the face's own title.
 */
export function ThingTitle({ workspace, thing }: { readonly workspace: WorkspaceId; readonly thing: ThingId }) {
	const located = useLocate({ workspace, thing });
	if (located.kind !== "ready" || located.placement === "people" || located.placement === "workspace") return null;
	return <Name inline row={located.row} workspace={workspace} />;
}

/**
 * The name as the title; with the workspace's Rename (a thing living here, let in), pressing it makes it a text field
 * in place: Enter or leaving it saves a changed name, Escape cancels; a refusal shows under it, the text kept.
 */
export function Name({
	workspace,
	row,
	inline = false,
}: {
	readonly workspace: WorkspaceId;
	readonly row: ManagedRow;
	/** In a host's header: the header's own type, not a heading of the face's. */
	readonly inline?: boolean;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(workspace);
	const rename =
		row.from === null && row.letIn ? withTicks(held.kind === "ready" ? held.ref : undefined, "rename") : undefined;
	const action = useAction();
	// The text being edited; `undefined` while the title shows.
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const name = names.thing(row.kind, row.name);
	const title = inline ? (
		<span className={styles.inlineTitle} data-things-name="">
			{name}
		</span>
	) : (
		<Heading className={styles.title} data-things-name="" level={2}>
			{name}
		</Heading>
	);
	if (rename === undefined) return title;
	if (editing === undefined)
		return (
			<button
				className={inline ? styles.inlineButton : styles.titleButton}
				data-things-rename-open=""
				onClick={() => setEditing(row.name)}
				type="button"
			>
				{title}
			</button>
		);
	const save = () => {
		const next = editing.trim();
		if (next === "" || next === row.name) {
			setEditing(undefined);
			return;
		}
		action.run(async (ctx) => {
			await rename.renameThing({ thing: row.thing, name: next }, ctx);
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
				onBlur={save}
				onChange={(event) => setEditing(event.currentTarget.value)}
				onKeyDown={(event: KeyboardEvent) => {
					if (event.key === "Enter") save();
					if (event.key === "Escape") setEditing(undefined);
				}}
				value={editing}
			/>
			{action.error === undefined ? null : (
				<p className={styles.error} data-things-error="">
					{t("renameFailed", action.error)}
				</p>
			)}
		</Stack>
	);
}
