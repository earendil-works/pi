// The notes kind's view (target §5, §24): a notebook's notes for every caller (each holds Read, which Write includes),
// and for a writer an add box and each note's Edit and Delete, offered by tick (`held.can.write`). The view reads its
// list (`read: ["list"]` on its registration), so its host draws it once the rows are in.
// Authors show by name: a person's comes with the note, a session's agent by its session's name where the reader is
// present in that session, else "an agent" (the hidden-names rule; an inert crumb of the session names it, never its
// agent): the sessions of the shown notes' agents are named together, in one `useTargetNames` for the view, never a
// hold per author. A row renders again only when its note, its
// agent's name or the writer changes: the server keeps an unchanged note's object, so a note added renders one row.
// Each control runs its own calls (`useAction` of the Write tick: the add box, each row, More), its refusal under it.

import { Button, Form, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import type { EpochMs, SessionId } from "@earendil-works/p4/v1";
import {
	type Access,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	type ThingViewProps,
	useAction,
	useMessages,
	useTargetNames,
} from "@earendil-works/p4/v1/web";
import { memo, useMemo, useState } from "react";
import type { Author, Note, NotesKind } from "./contract.ts";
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
	// More's calls; the add box and each row run their own (one action per control: a note deleted while another's
	// delete is out is a write of its own, never busy).
	const paging = useAction(held);
	const { t } = useMessages(messages);
	const sessions = useMemo(() => agentSessions(list.rows), [list.rows]);
	const agents = useTargetNames({ workspaces: sessions }).workspaces;
	return (
		<section className={styles.part}>
			{write && <AddNote write={write} />}
			{list.rows.length === 0 ? (
				<Text className={styles.faded}>{t("empty")}</Text>
			) : (
				<ul className={styles.rows}>
					{list.rows.map((note) => {
						// Named only to a reader present in the session: an inert crumb names the place, never its agent as an
						// author (target §8, "Hidden names").
						const session = note.author.kind === "agent" ? agents.get(note.author.session) : undefined;
						return (
							<NoteRow
								agent={session?.present ? session.name : undefined}
								key={note.note}
								note={note}
								write={write}
							/>
						);
					})}
				</ul>
			)}
			{more && list.moreAfter && (
				// One page asked at a time: a second More while one is out would ask for the page after it too.
				<Button
					className={styles.more}
					density="compact"
					hierarchy="tertiary"
					disabled={paging.pending}
					onClick={() => paging.run((ctx) => more(ctx))}
				>
					{t("more")}
				</Button>
			)}
			<ErrorLine text={paging.error} />
		</section>
	);
}

/** What a writer calls: the notebook's Write tick. */
type Write = Access<typeof NotesKind.contract, "write">;

/** The sessions whose agents wrote `notes`, each once. */
function agentSessions(notes: readonly Note[]): SessionId[] {
	return [...new Set(notes.flatMap(({ author }) => (author.kind === "agent" ? [author.session] : [])))];
}

/**
 * One note: its text and author (`agent`: an agent author's session's name, where the reader is present in it),
 * with Edit and Delete for a writer, its refusals under it.
 */
const NoteRow = memo(function NoteRow({
	note,
	agent,
	write,
}: {
	readonly note: Note;
	readonly agent: string | undefined;
	readonly write: Write | undefined;
}) {
	const [editing, setEditing] = useState<string | undefined>(undefined);
	// The row's calls: a second Delete or Save while one is out is busy (it would remove a note gone already).
	const action = useAction(write);
	const { t } = useMessages(messages);
	if (editing !== undefined && write !== undefined) {
		// The editor closes once the server took the text, and only if it still shows what was sent: a refusal keeps
		// the text to correct (its words under it).
		const save = async () => {
			const result = await action.run((ctx) => write.edit({ note: note.note, text: editing }, ctx));
			if (result.kind === "done") setEditing((shown) => (shown === editing ? undefined : shown));
		};
		return (
			<li className={`${styles.row} ${styles.editing}`}>
				<TextArea aria-label={t("edit")} onValueChange={(value: string) => setEditing(value)} value={editing} />
				<Button density="compact" disabled={action.pending} onClick={save}>
					{t("save")}
				</Button>
				<Button density="compact" hierarchy="tertiary" onClick={() => setEditing(undefined)}>
					{t("cancel")}
				</Button>
				<ErrorLine text={action.error} />
			</li>
		);
	}
	return (
		<li className={styles.row}>
			<div className={styles.body}>
				<Text className={styles.text}>{note.text}</Text>
				<Written author={note.author} agent={agent} writtenAt={note.writtenAt} />
				<ErrorLine text={action.error} />
			</div>
			{write === undefined ? null : (
				<div className={styles.controls}>
					<IconButton
						aria-label={t("edit")}
						density="default"
						hierarchy="tertiary"
						onClick={() => setEditing(note.text)}
					>
						<EditIcon />
					</IconButton>
					<IconButton
						aria-label={t("remove")}
						density="default"
						hierarchy="tertiary"
						onClick={() => action.run((ctx) => write.remove({ note: note.note }, ctx))}
					>
						<DeleteIcon />
					</IconButton>
				</div>
			)}
		</li>
	);
});

/** Who wrote a note and when: a person by name, Pi's server code as Pi, an agent by `agent`, else "an agent". */
function Written({
	author,
	agent,
	writtenAt,
}: {
	readonly author: Author;
	readonly agent: string | undefined;
	readonly writtenAt: EpochMs;
}) {
	const { t } = useMessages(messages);
	const name = author.kind === "person" ? author.name : author.kind === "agent" ? (agent ?? t("anAgent")) : t("byPi");
	return <span className={styles.written}>{t("written", name, writtenAt)}</span>;
}

/**
 * The box a writer adds a note with: Add stays off while it holds only blanks or an add is out. The box empties once
 * the server took the note, and only if it still holds what was sent: a refusal keeps the text to correct.
 */
function AddNote({ write }: { readonly write: Write }) {
	const [text, setText] = useState("");
	const action = useAction(write);
	const { t } = useMessages(messages);
	const blank = text.trim() === "";
	const add = async () => {
		if (blank) return;
		const result = await action.run((ctx) => write.add({ text }, ctx));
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
			<Button disabled={blank || action.pending} type="submit">
				{t("add")}
			</Button>
			<ErrorLine text={action.error} />
		</Form>
	);
}
