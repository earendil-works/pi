// The `@` path completion of the `file` mention type on page stand-ins (`file-mention-web.tsx`, `file-source.ts`;
// `composer-stand-ins.tsx`: the session's composer, its agent thing working in `/b/work`, holding `src/app.ts` and
// `My Notes/`, beside `/b/other` holding `notes.md`; This device's home `/home/anna` holding `docs/a.txt`): the folder
// a step lists comes first where nothing is typed after its slash, and a press on it mentions it; a path typed out and
// sent goes as the mention it names; `@../` lists the folder above, a folder gone into (its row's arrow) puts its path
// in the query with no chip, and a file picked is sent; `@/` goes down from the root to a file in the working folder,
// said relative; `@~/` goes from the home folder, said `~/…`; a folder named with a space is mentioned, not gone into;
// no agent is offered for a path; a burst of typing within one step reads the folder once, for the name it settles
// on. The text goes in by `insertText` chunks, as the browser's `Input.insertText`. The browser's
// `path-completion.test.ts` keeps what the list's keys and a real browser need (ERNDL-1768): Tab and Enter, the arrow
// pressed in a real browser, a space after a step's text, Escape, Backspace on a chip, `@../`'s phone run, and a
// step's entries shown at each width.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { Files } from "../contract.ts";
import { stepLabel } from "../file-open.ts";
import {
	chipped,
	field,
	filesComposer,
	goInto,
	item,
	MACHINE,
	offers,
	pick,
	reads,
	type Sent,
	sends,
	sentParts,
	type,
} from "./composer-stand-ins.tsx";
import { FakeFiles } from "./files-stand-in.ts";

const BASE = "/b";
const WORK = "/b/work";
const HOME = "/home/anna";

/** How `path` is said in a step of a query not typed `~/` (relative in the working folder, else in full). */
const said = (path: string) => stepLabel(path, "/", WORK, HOME);

/** How folder `path` is said: ending in a slash. */
const folder = (path: string) => `${said(path)}/`;

/** The tree every case starts from. */
function tree(): FakeFiles {
	return new FakeFiles(HOME, {
		[`${WORK}/src/app.ts`]: { kind: "file", text: "export const app = 1;" },
		[`${WORK}/My Notes`]: { kind: "directory" },
		[`${BASE}/other/notes.md`]: { kind: "file", text: "notes" },
		[`${HOME}/docs/a.txt`]: { kind: "file", text: "a" },
	});
}

/** The labels the files group lists now, in order. */
const listed = () =>
	[
		...document.querySelectorAll<HTMLElement>(
			'[data-suggestions]:not([data-stale]) [data-suggestion-group="pi.files.file"] [data-suggestion]',
		),
	].map((row) => row.dataset.suggestion);

/** The machine's tree, the page and its sends of the case. */
let files: FakeFiles;
let page: PageStandIns | undefined;
let sent: Sent[];

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** Opens the session's composer at `viewport` over the case's tree. */
async function open(viewport: Viewport = DESKTOP): Promise<PageStandIns> {
	files = tree();
	const opened = await filesComposer(viewport, files, { kind: "session", folder: WORK }, context, (each) => {
		page = each;
	});
	sent = opened.sent;
	return opened.page;
}

/** The completion steps the machine was asked for, each its folder and typed start. */
const steps = (p: PageStandIns) =>
	p.log.calls
		.filter((call) => call.contract === Files.name && call.method === "complete")
		.map((call) => call.args as { readonly folder: string; readonly prefix: string });

describe("the @ path completion on stand-ins", () => {
	it("puts the folder a step lists first where nothing is typed after its slash, and a press on it mentions it", async () => {
		const p = await open();
		await type(p, "@../");
		await offers(folder(BASE));
		assert.equal(listed()[0], folder(BASE), "the folder listed, first");
		await pick(p, folder(BASE));
		await chipped(`@${folder(BASE)}`, "the folder's chip");
	});

	it("sends a path typed out as the mention it names", async () => {
		const p = await open();
		await type(p, "see @../other");
		await offers(folder(`${BASE}/other`));
		await sends(p, sent, 1);
		assert.deepEqual(
			sentParts(sent)[0]?.filter((part) => typeof part !== "string"),
			[
				{
					type: "pi.files.file",
					label: folder(`${BASE}/other`),
					subject: { machine: MACHINE, path: `${BASE}/other` },
				},
			],
			"the path sent as its mention",
		);
	});

	it("@../ lists the folder above; a folder gone into goes on inside it, a file picked is sent (desktop)", async () => {
		const p = await open();
		await type(p, "see @../");
		await offers(folder(BASE));
		await goInto(p, folder(`${BASE}/other`));
		await reads("see @../other/", "the folder gone into: @../other/");
		assert.ok(
			document.querySelector("[data-message] [data-mention-type]") === null,
			"no chip for a folder gone into",
		);
		await pick(p, said(`${BASE}/other/notes.md`));
		await chipped(`@${said(`${BASE}/other/notes.md`)}`);
		await sends(p, sent, 1);
		assert.deepEqual(
			sentParts(sent)[0]?.filter((part) => typeof part !== "string"),
			[
				{
					type: "pi.files.file",
					label: said(`${BASE}/other/notes.md`),
					subject: { machine: MACHINE, path: `${BASE}/other/notes.md` },
				},
			],
			"the file sent as its mention",
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		const look = viewport.phone ? "phone" : "desktop";

		it(`@/ goes down from the root to a file in the working folder, said relative (${look})`, async () => {
			const p = await open(viewport);
			await type(p, "@/");
			await waitFor(() => assert.ok(listed().length > 0, "the root's step"));
			await type(p, "b/");
			await goInto(p, folder(WORK));
			await reads("@/b/work/");
			await goInto(p, "src/");
			await reads("@/b/work/src/");
			await pick(p, "src/app.ts");
			await chipped("@src/app.ts", "said relative");
		});

		it(`@~/ goes from the home folder, said ~/… (${look})`, async () => {
			const p = await open(viewport);
			await type(p, "@~/");
			await offers("~/");
			await type(p, "do");
			await goInto(p, "~/docs/");
			await reads("@~/docs/");
			await pick(p, "~/docs/a.txt");
			await chipped("@~/docs/a.txt", "said ~/…");
		});
	}

	// Opus and Astra, ERNDL-710 path completion review: going into `My Notes` wrote `@./My Notes/`, which the `@` match
	// ends at, so the list closed with no chip.
	it("mentions a folder named with a space instead of going into it", async () => {
		const p = await open();
		await type(p, "@./My");
		await offers("My Notes/");
		assert.ok(item("My Notes/")?.querySelector("[data-suggestion-enter]") === null, "no going into it");
		await pick(p, "My Notes/");
		await chipped("@My Notes/", "a spaced folder mentioned");
	});

	// Astra, ERNDL-710 path completion review: at `@./pi` the agent's group came first, so Enter picked the agent.
	it("offers no agent for a path", async () => {
		const p = await open();
		await type(p, "@pi");
		await offers("pi", "the agent offered for its name");
		await type(p, " @./pi");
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
		const p = await open();
		await type(p, `@${WORK}/`);
		await offers("src/");
		const before = steps(p).length;
		// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
		for (const letter of ["z", "q", "a"]) insertText(field(), letter);
		await waitFor(() => assert.ok(steps(p).length > before, "the settled name read"));
		// Answered for "zqa": the folder itself, `src` no more.
		await offers(folder(WORK));
		await waitFor(() => assert.ok(item("src/") === null, "src/ gone"));
		assert.deepEqual(steps(p).slice(before), [{ folder: WORK, prefix: "zqa" }], "one read for the settled name");
	});
});
