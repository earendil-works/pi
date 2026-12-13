// The notes kind's view (target §5, §24): a notebook's notes for every caller (each holds Read, which Write includes),
// and for a writer an add box and each note's Edit and Delete, offered by tick (`held.can.write`). The view reads its
// list (`read: ["list"]` on its registration), so its host draws it once the rows are in.
// Authors show by name: a person's comes with the note, a session's agent is named under the hidden-names rule
// (`useAgentName`, where an agent wrote it). A row renders again only when its note or the writer changes: the server
// keeps an unchanged note's object, so a note added renders one row.

import { Button, Form, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId } from "@earendil-works/p4/v1";
import {
	DeleteIcon,
	EditIcon,
	ErrorLine,
	type Result,
	type ThingViewProps,
	useAction,
	useAgentName,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo, useRef, useState } from "react";
import type { Author, Note, NoteId, NotesKind } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./notes.module.css";

/** What the view reads: its notes, in the hold's first answer. */
export const NOTES_READ = ["list"] as const;

/** The notebook: its notes for a reader, with an add box and each note's Edit and Delete for a writer. */
export function NotesScreen({ held }: ThingViewProps<typeof NotesKind, typeof NOTES_READ>) {
	const { list } = held.data;
	// `undefined` without Write: no add box, no Edit or Delete. A caller let in holds Read (Write gives it), whose
	// `more` pages the list.
	const write = held.can.write;
	const more = held.can.read?.more;
	const action = useAction(held);
	const { run } = action;
	const { t } = useMessages(messages);
	// One function each while the writer and `run` stay: rows keep their props.
	const onEdit = useMemo(
		() => write && ((note: NoteId, text: string) => run((ctx) => write.edit({ note, text }, ctx))),
		[write, run],
	);
	const onRemove = useMemo(() => write && ((note: NoteId) => run((ctx) => write.remove({ note }, ctx))), [write, run]);
	const onAdd = useMemo(() => write && ((text: string) => run((ctx) => write.add({ text }, ctx))), [write, run]);
	// One page asked at a time: a second More while one is out would ask for the page after it too.
	const [paging, setPaging] = useState(false);
	const loadMore = async () => {
		if (more === undefined) return;
		setPaging(true);
		await run((ctx) => more(ctx));
		setPaging(false);
	};
	return (
		<section className={styles.part}>
			{onAdd && <AddNote onAdd={onAdd} />}
			{list.rows.length === 0 ? (
				<Text className={styles.faded}>{t("empty")}</Text>
			) : (
				<ul className={styles.rows}>
					{list.rows.map((note) => (
						<NoteRow key={note.note} note={note} onEdit={onEdit} onRemove={onRemove} />
					))}
				</ul>
			)}
			{more && list.moreAfter && (
				<Button className={styles.more} density="compact" hierarchy="tertiary" disabled={paging} onClick={loadMore}>
					{t("more")}
				</Button>
			)}
			<ErrorLine text={action.error} />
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
	readonly onEdit: ((note: NoteId, text: string) => Promise<Result<null>>) | undefined;
	readonly onRemove: ((note: NoteId) => Promise<Result<null>>) | undefined;
}) {
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const [saving, setSaving] = useState(false);
	// Delete ignores presses while its call is out (a second would remove a note gone already); a ref, not state, so the
	// removal renders no row.
	const removing = useRef(false);
	const remove = async () => {
		if (onRemove === undefined || removing.current) return;
		removing.current = true;
		await onRemove(note.note);
		removing.current = false;
	};
	const { t } = useMessages(messages);
	if (editing !== undefined && onEdit !== undefined) {
		// The editor closes once the server took the text, and only if it still shows what was sent: a refusal keeps
		// the text to correct (its words under the list).
		const save = async () => {
			setSaving(true);
			const result = await onEdit(note.note, editing);
			setSaving(false);
			if (result.kind === "done") setEditing((shown) => (shown === editing ? undefined : shown));
		};
		return (
			<li className={`${styles.row} ${styles.editing}`}>
				<TextArea aria-label={t("edit")} onValueChange={(value: string) => setEditing(value)} value={editing} />
				<Button density="compact" disabled={saving} onClick={save}>
					{t("save")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={() => setEditing(undefined)}>
					{t("cancel")}
				</Button>
			</li>
		);
	}
	return (
		<li className={styles.row}>
			<div className={styles.body}>
				<Text className={styles.text}>{note.text}</Text>
				<Written author={note.author} writtenAt={note.writtenAt} />
			</div>
			{onEdit === undefined && onRemove === undefined ? null : (
				<div className={styles.controls}>
					{onEdit && (
						<IconButton
							aria-label={t("edit")}
							density="default"
							hierarchy="tertiary"
							onClick={() => setEditing(note.text)}
						>
							<EditIcon />
						</IconButton>
					)}
					{onRemove && (
						<IconButton aria-label={t("remove")} density="default" hierarchy="tertiary" onClick={remove}>
							<DeleteIcon />
						</IconButton>
					)}
				</div>
			)}
		</li>
	);
});

/** Who wrote a note and when: a person by name, Pi's server code as Pi, an agent by its session's name. */
function Written({ author, writtenAt }: { readonly author: Author; readonly writtenAt: EpochMs }) {
	const { t } = useMessages(messages);
	if (author.kind === "agent") return <AgentWritten session={author.session} writtenAt={writtenAt} />;
	return (
		<span className={styles.written}>
			{t("written", author.kind === "person" ? author.name : t("byPi"), writtenAt)}
		</span>
	);
}

/** A note an agent wrote: its session's name for a reader present in that session, else "an agent". */
function AgentWritten({ session, writtenAt }: { readonly session: SessionId; readonly writtenAt: EpochMs }) {
	const { t } = useMessages(messages);
	return <span className={styles.written}>{t("written", useAgentName(session), writtenAt)}</span>;
}

/**
 * The box a writer adds a note with: Add stays off while it holds only blanks or an add is out. The box empties once
 * the server took the note, and only if it still holds what was sent: a refusal keeps the text to correct.
 */
function AddNote({ onAdd }: { readonly onAdd: (text: string) => Promise<Result<NoteId>> }) {
	const [text, setText] = useState("");
	const [adding, setAdding] = useState(false);
	const { t } = useMessages(messages);
	const blank = text.trim() === "";
	const add = async () => {
		if (blank || adding) return;
		setAdding(true);
		const result = await onAdd(text);
		setAdding(false);
		if (result.kind === "done") setText((shown) => (shown === text ? "" : shown));
	};
	return (
		<Form className={styles.add} onFormSubmit={add}>
			<TextArea
				aria-label={t("newNote")}
				onValueChange={(value: string) => setText(value)}
				placeholder={t("newNote")}
				value={text}
			/>
			<Button disabled={blank || adding} type="submit">
				{t("add")}
			</Button>
		</Form>
	);
}
