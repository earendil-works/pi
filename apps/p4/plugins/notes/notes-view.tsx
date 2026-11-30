// The notes kind's view (target §5, §24): a notebook's notes for a reader, an add box for a writer, both for a caller
// with Read and Write, each narrowed by its own tick (`withTicks`), so a write-only caller gets an add box and no list.
// Authors show by name: a person's comes with the note, a session's agent is named under the hidden-names rule
// (`useAgentName`, where an agent wrote it). A row renders again only when its note or the writer changes: the server
// keeps an unchanged note's object, so a note added renders one row.

import { withTicks } from "@earendil-works/p4/v1";
import { type ThingViewProps, useAction, useAgentName, useMessages, useWatch } from "@earendil-works/p4/v1/web";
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
						<NoteRow key={note.id} note={note} onEdit={onEdit} onRemove={onRemove} />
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
const NoteRow = memo(function NoteRow({
	note,
	onEdit,
	onRemove,
}: {
	readonly note: Note;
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
			<Written author={note.author} at={note.at} />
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

/** Who wrote a note and when: a person by name, Pi's server code as Pi, an agent by its session's name. */
function Written({ author, at }: { readonly author: Author; readonly at: number }) {
	const { t } = useMessages(messages);
	if (author.kind === "agent") return <AgentWritten session={author.session} at={at} />;
	return <small>{t("written", author.kind === "person" ? author.name : t("byPi"), at)}</small>;
}

/** A note an agent wrote: its session's name for a reader present in that session, else "an agent". */
function AgentWritten({ session, at }: { readonly session: string; readonly at: number }) {
	const { t } = useMessages(messages);
	return <small>{t("written", useAgentName(session), at)}</small>;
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
