// The notes kind's view (target §5, §24): a notebook's notes for a reader, an add box for a writer, both for a caller
// with Read and Write, each narrowed by its own tick (`withGranted`), so a write-only caller gets an add box and no list.
// Authors show by name: a person's comes with the note, a session's agent is named under the hidden-names rule
// (`useNames`).

import { withGranted } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useMessages, useNames, useWatch } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { Author, Note, NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The notebook: its notes for a reader, an add box for a writer, both for a caller with Read and Write. */
export function NotesView({ ref }: ThingViewProps<typeof NotesKind>) {
	// `undefined` without Read, and without Write.
	const read = withGranted(ref, "list", "more");
	const write = withGranted(ref, "add", "edit", "remove");
	// Watching starts the list read on the server.
	const list = useWatch(read?.list);
	const action = useAction();
	const { t } = useMessages(messages);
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
							onEdit={write && ((text) => action.run((ctx) => write.edit({ id: note.id, text }, ctx)))}
							onRemove={write && (() => action.run((ctx) => write.remove({ id: note.id }, ctx)))}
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

/** One note: its text and author, with Edit and Delete for a writer. */
function NoteRow({
	note,
	onEdit,
	onRemove,
}: {
	readonly note: Note;
	readonly onEdit: ((text: string) => void) | undefined;
	readonly onRemove: (() => void) | undefined;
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
						onEdit(editing);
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
			<small>
				<AuthorName author={note.author} /> ·{" "}
				<time dateTime={new Date(note.at).toISOString()}>{new Date(note.at).toLocaleString()}</time>
			</small>
			{onEdit && (
				<button type="button" onClick={() => setEditing(note.text)}>
					{t("edit")}
				</button>
			)}
			{onRemove && (
				<button type="button" onClick={onRemove}>
					{t("remove")}
				</button>
			)}
		</li>
	);
}

/** Who wrote a note: a person by name; an agent by its session's name, for readers present in that session. */
function AuthorName({ author }: { readonly author: Author }) {
	const names = useNames();
	const { t } = useMessages(messages);
	switch (author.kind) {
		case "person":
			return <span>{author.name}</span>;
		case "agent":
			return <span>{names.agent(author.session)}</span>;
		case "server":
			return <span>{t("byPi")}</span>;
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
