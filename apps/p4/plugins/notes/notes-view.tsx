// The notes kind's view (target §5, §24): a notebook's notes for a reader, an add box for a writer, both for a caller
// with Read and Write, each narrowed by its own tick (`withTicks`), so a write-only caller gets an add box and no list.
// Authors show by name: a person's comes with the note, a session's agent is named under the hidden-names rule
// (`useNames`, once for the list). A row renders again only when its note, its author's name or the writer changes:
// the server keeps an unchanged note's object, so a note added renders one row.

import { type MessagesOf, type Translator, withTicks } from "@earendil-works/p4/v1";
import { type Names, type ThingViewProps, useAction, useMessages, useNames, useWatch } from "@earendil-works/p4/v1/web";
import { memo, useMemo, useState } from "react";
import type { Author, Note, NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The notebook: its notes for a reader, an add box for a writer, both for a caller with Read and Write. */
export function NotesView({ ref }: ThingViewProps<typeof NotesKind>) {
	// `undefined` without Read, and without Write.
	const read = withTicks(ref, "read");
	const write = withTicks(ref, "write");
	// Watching starts the list read on the server.
	const list = useWatch(read?.list);
	const action = useAction();
	const { run } = action;
	const { t } = useMessages(messages);
	const names = useNames();
	// One function each while the writer and `run` stay: rows keep their props.
	const onEdit = useMemo(
		() => write && ((id: string, text: string) => run((ctx) => write.edit({ id, text }, ctx))),
		[write, run],
	);
	const onRemove = useMemo(() => write && ((id: string) => run((ctx) => write.remove({ id }, ctx))), [write, run]);
	return (
		<section>
			{write && <AddNote onAdd={(text) => action.run((ctx) => write.add({ text }, ctx))} />}
			{read === undefined ? (
				<p>{t("writeOnly")}</p>
			) : list === undefined ? (
				<p>{t("loading")}</p>
			) : list.rows.length === 0 ? (
				<p>{t("empty")}</p>
			) : (
				<ul>
					{list.rows.map((note) => (
						<NoteRow
							key={note.id}
							note={note}
							author={authorName(note.author, names, t)}
							onEdit={onEdit}
							onRemove={onRemove}
						/>
					))}
				</ul>
			)}
			{read && list?.moreAfter && (
				<button type="button" onClick={() => action.run((ctx) => read.more(ctx))}>
					{t("more")}
				</button>
			)}
			{action.error && <p role="alert">{action.error}</p>}
		</section>
	);
}

/** One note: its text and author (named by the list), with Edit and Delete for a writer. */
const NoteRow = memo(function NoteRow({
	note,
	author,
	onEdit,
	onRemove,
}: {
	readonly note: Note;
	readonly author: string;
	readonly onEdit: ((id: string, text: string) => void) | undefined;
	readonly onRemove: ((id: string) => void) | undefined;
}) {
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const { t } = useMessages(messages);
	if (editing !== undefined && onEdit !== undefined) {
		return (
			<li>
				<textarea value={editing} onChange={(event) => setEditing(event.target.value)} />
				<button
					type="button"
					onClick={() => {
						onEdit(note.id, editing);
						setEditing(undefined);
					}}
				>
					{t("save")}
				</button>
				<button type="button" onClick={() => setEditing(undefined)}>
					{t("cancel")}
				</button>
			</li>
		);
	}
	return (
		<li>
			<p>{note.text}</p>
			<small>{t("written", author, note.at)}</small>
			{onEdit && (
				<button type="button" onClick={() => setEditing(note.text)}>
					{t("edit")}
				</button>
			)}
			{onRemove && (
				<button type="button" onClick={() => onRemove(note.id)}>
					{t("remove")}
				</button>
			)}
		</li>
	);
});

/** Who wrote a note: a person by name; an agent by its session's name, for readers present in that session. */
function authorName(author: Author, names: Names, t: Translator<"notes", MessagesOf<typeof messages>>): string {
	switch (author.kind) {
		case "person":
			return author.name;
		case "agent":
			return names.agent(author.session);
		case "server":
			return t("byPi");
	}
}

/** The box a writer adds a note with. */
function AddNote({ onAdd }: { readonly onAdd: (text: string) => void }) {
	const [text, setText] = useState("");
	const { t } = useMessages(messages);
	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				if (text.trim() === "") return;
				onAdd(text);
				setText("");
			}}
		>
			<textarea value={text} placeholder={t("newNote")} onChange={(event) => setText(event.target.value)} />
			<button type="submit">{t("add")}</button>
		</form>
	);
}
