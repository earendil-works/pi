// The notes page's rows (`notes-view.tsx`, `NotesScreen`) on page stand-ins: with 40 notes loaded, a note the writer
// adds renders only its own row, an edit renders only that row (moved to the top: the notebook shows the newest first),
// a removal renders only its own row (its Delete's call out; cost audit 5). The rows' list is a Chord list over rows
// the test serves and changes as the notes server would, so a note that didn't change keeps its object, as on the real
// server. The browser twin
// (`notes-view.test.ts`) counts the same renders in the page's production build, at both widths, light and dark.
// An add or an edit keeps the writer's text until the server took it: a refusal keeps it to correct, with its words,
// and text typed while the add was out stays (contexts report C9). Delete and More take one press while their call is
// out (page audit round 2); two rows' Deletes one after the other both go (each row runs its own calls). An agent author
// shows its session's name where the reader is present in the session, else "an agent" (also where the session is an
// inert crumb for them), the sessions named together in one names hold for the view, live (a rename renders only that
// agent's rows).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	epochNow,
	type ListHandle,
	ordered,
	TargetNames,
	Workspace,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandInList,
	standIn,
	standInRows,
} from "@earendil-works/p4/v1/testing/page";
import { useThing, type ViewRoute } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { Note, type NoteId, NotesKind } from "../contract.ts";
import { NOTES_READ, NotesScreen } from "../notes-view.tsx";

const pi = ids.workspace("pi");
const notebook = ids.thing("plans", NotesKind);

/** How many notes the notebook has loaded (its first page holds 50). */
const NOTES = 40;

/** The notebook's notes in its order, the newest first, as the notes server lists them. */
const NoteOrder = ordered(Note, { key: ["note"], order: ["writtenAt", "note"], direction: "desc" });

/** A view's route with no piece: `NotesScreen` has none. */
const NO_ROUTE: ViewRoute<undefined> = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The notebook, held as its view's host holds it (reading its list), drawn by `NotesScreen`. */
function Notebook() {
	const hold = useThing(NotesKind, pi, notebook, NOTES_READ);
	return hold.kind === "ready" ? (
		<NotesScreen workspace={pi} thing={notebook} held={hold.held} route={NO_ROUTE} />
	) : null;
}

/** The rows' texts, top first. */
function texts(): string[] {
	return [...document.querySelectorAll("li p")].map((text) => text.textContent ?? "");
}

/** The double press case: the one whose page lets a busy `run` be reported. */
const DOUBLE_DELETE = "Delete ignores a second press while its removal is out: a double press removes once";

describe("the notes page's rows", () => {
	let page: PageStandIns;
	let ids40: NoteId[];
	/** What an add, a removal and a page of more notes wait for before they answer: the test's to open. */
	let addGate: Promise<void>;
	let removeGate: Promise<void>;
	let moreGate: Promise<void>;
	/** Whether the server refuses the next adds and edits. */
	let refusing: boolean;
	/** The notebook's rows, as the notes server keeps them. */
	let notes: StandInList<typeof Note>;

	beforeEach(async (t) => {
		refusing = false;
		addGate = Promise.resolve();
		removeGate = Promise.resolve();
		moreGate = Promise.resolve();
		const at = epochNow();
		const author = { kind: "server" } as const;
		const first: Note[] = Array.from({ length: NOTES }, (_, n) => ({
			note: `n${n}` as NoteId,
			text: `note ${n}`,
			writtenAt: (at - n * 1000) as EpochMs,
			author,
		}));
		ids40 = first.map(({ note }) => note);
		notes = standInRows("notes", NoteOrder, first);
		// The notes server's writes, on the rows the list shows: a note written now goes to the top.
		const written = (note: Note): Note => ({ ...note, writtenAt: (epochNow() + notes.rows.length) as EpochMs });
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					things: [{ thing: notebook, kind: NotesKind.name, name: "Plans", ticks: ["read", "write"] }],
				},
				builtIns: ["things"], // the error line
				// A second press of Delete while its removal is out answers busy, reported once (page.md, `run`).
				...(t.name === DOUBLE_DELETE ? { allowWarnings: "a double press's busy run is reported" } : {}),
				serve: [
					notes,
					standIn(NotesKind, ({ self, answer }) => {
						let loaded: ListHandle<Note> | undefined;
						return {
							order: () => constant("newest"),
							list: () => {
								loaded = notes.list(self, "list", { first: 50 });
								return loaded.value;
							},
							more: async (ctx) => {
								await moreGate;
								return loaded!.more(ctx);
							},
							page: (args, ctx) => answer("page", args, ctx),
							add: async ({ text }) => {
								await addGate;
								if (refusing) throw new Error("refused");
								const note = `added-${notes.rows.length}` as NoteId;
								notes.set([...notes.rows, written({ note, text, writtenAt: 0 as EpochMs, author })]);
								return note;
							},
							edit: async ({ note, text }) => {
								if (refusing) throw new Error("refused");
								notes.set(notes.rows.map((row) => (row.note === note ? written({ ...row, text }) : row)));
								return null;
							},
							remove: async ({ note }) => {
								await removeGate;
								notes.set(notes.rows.filter((row) => row.note !== note));
								return null;
							},
							setOrder: (args, ctx) => answer("setOrder", args, ctx),
						};
					}),
				],
			},
			context,
		);
	});

	afterEach(() => page.close(context));

	it(`with ${NOTES} notes loaded, an add renders only its row, an edit only that row (moved up), a removal only its own`, async () => {
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, NOTES));
		assert.equal(page.rendered("NoteRow").length, NOTES);
		// Added by the writer in the page: only the new row renders, though the view renders for the call.
		await page.user.type(page.screen.getByRole("textbox", { name: "A new note" }), "a new note");
		await page.user.click(page.screen.getByRole("button", { name: "Add" }));
		await waitFor(() => assert.equal(texts()[0], "a new note"));
		const added = page.rendered("NoteRow");
		assert.equal(added.length, 1, "only the new row renders");
		assert.equal(ids40.includes(added[0] as NoteId), false, "the new note's row");
		// An edit of "note 10": only its row renders (while edited and once saved), and it moves to the top.
		const row10 = page.screen.getByText("note 10").closest("li")!;
		await page.user.click(row10.querySelector("button")!);
		await page.user.type(page.screen.getByRole("textbox", { name: "Edit" }), " edited");
		await page.user.click(page.screen.getByRole("button", { name: "Save" }));
		await waitFor(() => assert.equal(texts()[0], "note 10 edited"));
		assert.deepEqual([...new Set(page.rendered("NoteRow"))], [ids40[10]]);
		// A removal of "note 20": only its own row renders (its Delete's call out, on the row's own action), no other.
		const row20 = page.screen.getByText("note 20").closest("li")!;
		await page.user.click(row20.querySelector("button:last-of-type")!);
		await waitFor(() => assert.equal(texts().length, NOTES));
		assert.deepEqual([...new Set(page.rendered("NoteRow"))], [ids40[20]]);
		assert.deepEqual(page.errors, []);
	});

	it("a refused add keeps its text and says why; a refused edit keeps the editor and its text", async () => {
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, NOTES));
		refusing = true;
		const box = page.screen.getByRole("textbox", { name: "A new note" }) as HTMLTextAreaElement;
		await page.user.type(box, "keep me");
		await page.user.click(page.screen.getByRole("button", { name: "Add" }));
		await waitFor(() => assert.ok(document.querySelector("[data-error-line]") !== null));
		assert.equal(box.value, "keep me", "the refused note's text stays to correct");
		const row10 = page.screen.getByText("note 10").closest("li")!;
		await page.user.click(row10.querySelector("button")!);
		const editor = page.screen.getByRole("textbox", { name: "Edit" }) as HTMLTextAreaElement;
		await page.user.type(editor, " edited");
		const save = page.screen.getByRole("button", { name: "Save" });
		await page.user.click(save);
		await waitFor(() => assert.equal(save.hasAttribute("disabled"), false));
		assert.equal(editor.isConnected, true, "the editor stays open");
		assert.equal(editor.value, "note 10 edited");
		assert.deepEqual(page.errors, []);
	});

	it("an add empties the box only of the text it sent: text typed while it was out stays", async () => {
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, NOTES));
		let open = () => {};
		addGate = new Promise((resolve) => {
			open = resolve;
		});
		const box = page.screen.getByRole("textbox", { name: "A new note" }) as HTMLTextAreaElement;
		await page.user.type(box, "first");
		await page.user.click(page.screen.getByRole("button", { name: "Add" }));
		assert.equal(
			page.screen.getByRole("button", { name: "Add" }).hasAttribute("disabled"),
			true,
			"one add at a time",
		);
		await page.user.type(box, " and more");
		open();
		await waitFor(() => assert.equal(texts()[0], "first"));
		await waitFor(() =>
			assert.equal(page.screen.getByRole("button", { name: "Add" }).hasAttribute("disabled"), false),
		);
		assert.equal(box.value, "first and more");
		assert.deepEqual(page.errors, []);
	});

	// Page audit, round 2 (P1): a double press removed the note, then said "This note is not here any more."
	it(DOUBLE_DELETE, async () => {
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, NOTES));
		let open = () => {};
		removeGate = new Promise((resolve) => {
			open = resolve;
		});
		const remove = page.screen.getByText("note 5").closest("li")!.querySelector("button:last-of-type")!;
		await page.user.dblClick(remove);
		open();
		await waitFor(() => assert.equal(texts().length, NOTES - 1));
		assert.equal(page.log.calls.filter(({ method }) => method === "remove").length, 1);
		assert.equal(page.warnings.length, 1, "the second press's busy run, reported once");
		assert.match(page.warnings[0]!, /run answered busy/);
		assert.deepEqual(page.errors, []);
	});

	// ERNDL-1793: each row runs its own calls, so a second row's Delete is never busy by the first's.
	it("two rows deleted one after the other, the first still out: both go", async () => {
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, NOTES));
		let open = () => {};
		removeGate = new Promise((resolve) => {
			open = resolve;
		});
		const removeOf = (text: string) =>
			page.screen.getByText(text).closest("li")!.querySelector("button:last-of-type")!;
		await page.user.click(removeOf("note 5"));
		await page.user.click(removeOf("note 6"));
		open();
		await waitFor(() => assert.equal(texts().length, NOTES - 2));
		assert.equal(texts().includes("note 5") || texts().includes("note 6"), false);
		assert.equal(page.log.calls.filter(({ method }) => method === "remove").length, 2);
		assert.deepEqual(page.errors, []);
	});

	// Page audit, round 2 (P1): a double press on More asked for two pages.
	it("More is held while its page is out: a double press asks for one page", async () => {
		notes.set(
			Array.from({ length: 60 }, (_, n) => ({
				note: `m${n}` as NoteId,
				text: `more ${n}`,
				writtenAt: (epochNow() - n * 1000) as EpochMs,
				author: { kind: "server" } as const,
			})),
		);
		page.render(<Notebook />);
		await waitFor(() => assert.equal(texts().length, 50));
		let open = () => {};
		moreGate = new Promise((resolve) => {
			open = resolve;
		});
		await page.user.dblClick(page.screen.getByRole("button", { name: "More notes" }));
		open();
		await waitFor(() => assert.equal(texts().length, 60));
		assert.equal(page.log.calls.filter(({ method }) => method === "more").length, 1);
		assert.deepEqual(page.errors, []);
	});
});

describe("the notes' agent authors", () => {
	let page: PageStandIns;
	afterEach(() => page.close(context));

	it("an agent shows its session's name where the reader is present in it, else an agent; one names hold, live", async () => {
		const at = epochNow();
		const note = (n: number, author: Note["author"]): Note => ({
			note: `n${n}` as NoteId,
			text: `note ${n}`,
			writtenAt: (at - n * 1000) as EpochMs,
			author,
		});
		const agent = (session: string) => ({ kind: "agent", session: ids.session(session) }) as const;
		const notes = standInRows("notes", NoteOrder, [
			note(0, agent("s1")),
			note(1, agent("s2")),
			note(2, agent("s1")),
			note(3, { kind: "person", person: ids.person("ada"), name: "Ada" }),
			note(4, { kind: "server" }),
		]);
		page = await pageStandIns(
			{
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Root",
					// A reader: no add box, no Edit or Delete, so a row's text is its note and its author.
					things: [{ thing: notebook, kind: NotesKind.name, name: "Plans", ticks: ["read"] }],
					children: [
						{ workspace: ids.workspace("s1"), kind: ids.kind("pi.sessions.session"), name: "Deploy fix" },
						// A session the reader isn't present in, an inert crumb (a role on a thing in it): its name names
						// the place, never its agent as an author.
						{
							workspace: ids.workspace("s2"),
							kind: ids.kind("pi.sessions.session"),
							name: "Secret run",
							ticks: "inert",
						},
					],
				},
				serve: [
					notes,
					standIn(NotesKind, ({ self, answer }) => ({
						order: () => constant("newest"),
						list: () => notes.list(self, "list", { first: 50 }).value,
						// Every note fits the first page: nothing to page.
						more: async () => null,
						page: (args, ctx) => answer("page", args, ctx),
						add: (args, ctx) => answer("add", args, ctx),
						edit: (args, ctx) => answer("edit", args, ctx),
						remove: (args, ctx) => answer("remove", args, ctx),
						setOrder: (args, ctx) => answer("setOrder", args, ctx),
					})),
				],
			},
			context,
		);
		// Every hold the page takes, by contract name (the held store takes each through its host's `hold`).
		const held: string[] = [];
		const hold = page.host.hold.bind(page.host);
		Object.assign(page.host, {
			hold: (...args: Parameters<typeof hold>) => {
				held.push(args[0].name);
				return hold(...args);
			},
		});
		page.render(<Notebook />);
		await waitFor(() =>
			assert.deepEqual(
				authors(),
				["Deploy fix", "an agent", "Deploy fix", "Ada", "Pi"],
				"an agent named only where the reader is present in its session",
			),
		);
		assert.equal(held.filter((name) => name === TargetNames.name).length, 1, "one names hold for the view");
		assert.equal(held.filter((name) => name === Workspace.name).length, 0, "no session held per author");
		// A rename of the session renders only its agent's rows.
		page.rendered("NoteRow");
		page.behavior.rename(ids.workspace("s1"), "Deploy hotfix");
		await waitFor(() => assert.deepEqual(authors(), ["Deploy hotfix", "an agent", "Deploy hotfix", "Ada", "Pi"]));
		assert.deepEqual([...page.rendered("NoteRow")].sort(), ["n0", "n2"]);
		// Once the reader is no longer present in the session (an inert crumb now), its name goes.
		page.behavior.setTicks(ids.workspace("s1"), "inert");
		await waitFor(() => assert.deepEqual(authors(), ["an agent", "an agent", "an agent", "Ada", "Pi"]));
		assert.deepEqual(page.errors, []);
	});
});

/** Each row's author as it shows, top first: its text after the note's, before the time. */
function authors(): string[] {
	return [...document.querySelectorAll("li")].map((row) => {
		const text = row.querySelector("p")?.textContent ?? "";
		return (row.textContent ?? "").slice(text.length).split(" · ")[0] ?? "";
	});
}
