// The `@` path completion of the `file` mention type in a page (`file-mention-web.tsx`, `file-source.ts`;
// `files-composer.tsx`: the session's composer, its agents working in `b/work` of This device's home, holding `src/app.ts` and
// `My Notes/`, beside `b/other` holding `notes.md`; the home folder itself holding `docs/a.txt`): the folder
// a step lists comes first where nothing is typed after its slash, and a press on it mentions it; a path typed out and
// sent goes as the mention it names; `@../` lists the folder above, a folder gone into (its row's arrow) puts its path
// in the query with no chip, and a file picked is sent; `@/` goes down from the root to a file in the working folder,
// said relative; `@~/` goes from the home folder, said `~/…`; a folder named with a space is mentioned, not gone into;
// no agent is offered for a path; a burst of typing within one step reads the folder once, for the name it settles
// on. The text goes in by `insertText` commands, as the browser's `Input.insertText`. The browser's
// `path-completion.test.ts` keeps what the list's keys and a real browser need (ERNDL-1768): Tab and Enter, the arrow
// pressed in a real browser, a space after a step's text, Escape, Backspace on a chip, `@../`'s phone run, and a
// step's entries shown at each width.
// roam-test: plugins test/plugins/mention-kind

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { stepLabel } from "../file-open.ts";
import {
	burst,
	calls,
	chipped,
	type FilesComposer,
	filesComposer,
	goInto,
	item,
	offers,
	pick,
	reads,
	sends,
	sentParts,
	write,
} from "./files-composer.tsx";
import { folder as aFolder, file } from "./files-page.tsx";

/** The folder above the working one, that one, and This device's home. */
let BASE: string;
let WORK: string;
let HOME: string;

/** How `path` is said in a step of a query not typed `~/` (relative in the working folder, else in full). */
const said = (path: string) => stepLabel(path, "/", WORK, HOME);

/** How folder `path` is said: ending in a slash. */
const folder = (path: string) => `${said(path)}/`;

/** The files every case starts from. */
const TREE = {
	"b/work/src/app.ts": file("export const app = 1;"),
	"b/work/My Notes": aFolder,
	"b/other/notes.md": file("notes"),
	"docs/a.txt": file("a"),
};

/** The labels the files group lists now, in order. */
const listed = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			'[data-suggestions]:not([data-stale]) [data-suggestion-group="pi.files.file"] [data-suggestion]',
		),
	].map((row) => row.dataset.suggestion);

/** Opens the session's composer at `viewport` over the case's files. */
async function open(viewport: Viewport = DESKTOP): Promise<FilesComposer> {
	const world = await filesComposer({ viewport, files: TREE, works: "b/work" });
	HOME = world.home;
	BASE = `${HOME}/b`;
	WORK = `${BASE}/work`;
	return world;
}

/** The completion steps the machine was asked for, each its folder and typed start. */
const steps = ({ page }: FilesComposer) => calls(page, "complete").map(({ args }) => args);

describe("the @ path completion", () => {
	it("puts the folder a step lists first where nothing is typed after its slash, and a press on it mentions it", async () => {
		const w = await open();
		await write(w.page, "@../");
		await offers(folder(BASE));
		assert.equal(listed()[0], folder(BASE), "the folder listed, first");
		await pick(w.page, folder(BASE));
		await chipped(`@${folder(BASE)}`, "the folder's chip");
	});

	it("sends a path typed out as the mention it names", async () => {
		const w = await open();
		await write(w.page, "see @../other");
		await offers(folder(`${BASE}/other`));
		await sends(w.page, w.sent, 1);
		assert.deepEqual(
			sentParts(w.sent)[0]?.filter((part) => typeof part !== "string"),
			[
				{
					type: "pi.files.file",
					label: folder(`${BASE}/other`),
					subject: { machine: w.machine, path: `${BASE}/other` },
				},
			],
			"the path sent as its mention",
		);
	});

	it("@../ lists the folder above; a folder gone into goes on inside it, a file picked is sent (desktop)", async () => {
		const w = await open();
		await write(w.page, "see @../");
		await offers(folder(BASE));
		await goInto(w.page, folder(`${BASE}/other`));
		await reads("see @../other/", "the folder gone into: @../other/");
		assert.ok(
			document.querySelector("[data-message] [data-mention-type]") === null,
			"no chip for a folder gone into",
		);
		await pick(w.page, said(`${BASE}/other/notes.md`));
		await chipped(`@${said(`${BASE}/other/notes.md`)}`);
		await sends(w.page, w.sent, 1);
		assert.deepEqual(
			sentParts(w.sent)[0]?.filter((part) => typeof part !== "string"),
			[
				{
					type: "pi.files.file",
					label: said(`${BASE}/other/notes.md`),
					subject: { machine: w.machine, path: `${BASE}/other/notes.md` },
				},
			],
			"the file sent as its mention",
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`@/ goes down from the root to a file in the working folder, said relative (${look})`, async () => {
			const w = await open(viewport);
			await write(w.page, "@/");
			await waitFor(() => assert.ok(listed().length > 0, "the root's step"));
			await write(w.page, `${BASE.slice(1)}/`);
			await goInto(w.page, folder(WORK));
			await reads(`@${WORK}/`);
			await goInto(w.page, "src/");
			await reads(`@${WORK}/src/`);
			await pick(w.page, "src/app.ts");
			await chipped("@src/app.ts", "said relative");
		});

		it(`@~/ goes from the home folder, said ~/… (${look})`, async () => {
			const w = await open(viewport);
			await write(w.page, "@~/");
			await offers("~/");
			await write(w.page, "do");
			await goInto(w.page, "~/docs/");
			await reads("@~/docs/");
			await pick(w.page, "~/docs/a.txt");
			await chipped("@~/docs/a.txt", "said ~/…");
		});
	}

	// Opus and Astra, ERNDL-710 path completion review: going into `My Notes` wrote `@./My Notes/`, which the `@` match
	// ends at, so the list closed with no chip.
	it("mentions a folder named with a space instead of going into it", async () => {
		const w = await open();
		await write(w.page, "@./My");
		await offers("My Notes/");
		assert.ok(item("My Notes/")?.querySelector("[data-suggestion-enter]") === null, "no going into it");
		await pick(w.page, "My Notes/");
		await chipped("@My Notes/", "a spaced folder mentioned");
	});

	// Astra, ERNDL-710 path completion review: at `@./pi` the agent's group came first, so Enter picked the agent.
	it("offers no agent for a path", async () => {
		const w = await open();
		await write(w.page, "@pi");
		await offers("pi", "the agent offered for its name");
		await write(w.page, " @./pi");
		await offers(folder(WORK));
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-suggestions]:not([data-stale]) [data-suggestion]")].map(
				(row) => row.dataset.suggestion,
			),
			[folder(WORK)],
			"the folder's row, the only item: no agent for a path",
		);
	});

	it("reads a step's folder once for a burst of typing, for the name it settles on", async () => {
		const w = await open();
		await write(w.page, `@${WORK}/`);
		await offers("src/");
		const before = steps(w).length;
		// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
		burst("zqa");
		await waitFor(() => assert.ok(steps(w).length > before, "the settled name read"));
		// Answered for "zqa": the folder itself, `src` no more.
		await offers(folder(WORK));
		await waitFor(() => assert.ok(item("src/") === null, "src/ gone"));
		assert.deepEqual(steps(w).slice(before), [{ folder: WORK, prefix: "zqa" }], "one read for the settled name");
	});
});
