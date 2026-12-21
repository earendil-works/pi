// The `file` mention type in the composer on page stand-ins (`file-mention-web.tsx`, `file-source.ts`;
// `composer-stand-ins.tsx`: the session's composer, its agent thing working in `/w`, holding `src/app.ts` and
// `zqabc.txt`, beside `/e` holding `zqnotes.md`; or the start screen's composer in Team with the location a session
// there would work at): a burst of typing within the pause runs one search for the query it settles on; `@` lists the
// working folder's files by their paths relative to it, a pick is sent as the file's chip; a folder's chip is sent as
// the folder; on the start screen `@` lists the files where the session would work; a folder's chip adds its folder as
// a scope, in a session and on the start screen, so its files are listed too, said in full; a conversation that works
// in another folder now makes what the list found in the last one stale at once (disabled, picking nothing) until the
// new folder's search answers. The text goes in by
// `insertText` chunks. The browser's `file-mention-web.test.ts` keeps (ERNDL-1768) what the transcript shows and opens
// (a sent chip opening the File pane or the Files pane, on a phone; the chip in a session without a side pane; an
// answer's paths) and a workspace's chip on the start screen.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { insertText, type PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MentionTypes, type PathRead, type PathReading } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useMemo } from "react";
import { SESSION, SESSION_PLACE } from "../../../test/mentions-stand-ins.ts";
import { Files } from "../contract.ts";
import { FileMention, type FileSubject } from "../file-mention.ts";
import {
	type ComposerAt,
	chipped,
	chipText,
	field,
	filesComposer,
	MACHINE,
	MAIN,
	offers,
	pick,
	type Sent,
	sends,
	sentParts,
	type,
} from "./composer-stand-ins.tsx";
import { FakeFiles } from "./files-stand-in.ts";

const DIR = "/w";
const ELSEWHERE = "/e";

/** The tree every case starts from. */
function tree(): FakeFiles {
	return new FakeFiles("/home/anna", {
		[`${DIR}/src/app.ts`]: { kind: "file", text: "export const app = 1;" },
		[`${DIR}/zqabc.txt`]: { kind: "file", text: "burst" },
		[`${ELSEWHERE}/zqnotes.md`]: { kind: "file", text: "notes" },
	});
}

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

/** Opens the composer `at` (the session's by default) at `viewport` over the case's tree. */
async function open(viewport: Viewport = DESKTOP, at: ComposerAt["kind"] = "session"): Promise<PageStandIns> {
	const opened = await filesComposer(viewport, tree(), { kind: at, folder: DIR }, context, (each) => {
		page = each;
	});
	sent = opened.sent;
	return opened.page;
}

/** The searches the machine was asked for, each its folder and query. */
const searches = (p: PageStandIns) =>
	p.log.calls
		.filter((call) => call.contract === Files.name && call.method === "search")
		.map((call) => call.args as { readonly folder: string; readonly query: string });

/** The mentions among the case's first send's parts. */
const mentionsSent = () => sentParts(sent)[0]?.filter((part) => typeof part !== "string");

describe("a file mention on stand-ins", () => {
	it("runs one search for a burst typed within the pause, not one per keystroke", async () => {
		const p = await open();
		// The list answers once first, so Files is held and live before the burst: each keystroke could search.
		await type(p, "@");
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-suggestions]:not([data-stale]) [data-suggestion-group="pi.files.file"]') !==
					null,
				"the files answered",
			),
		);
		const before = searches(p).length;
		// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
		for (const letter of ["z", "q", "a", "b", "c"]) insertText(field(), letter);
		await waitFor(() => assert.ok(searches(p).length > before, "the settled query searched"));
		await offers("zqabc.txt");
		assert.deepEqual(
			searches(p).slice(before),
			[{ folder: DIR, query: "zqabc" }],
			"one search for the settled query",
		);
	});

	// The phone's run stays in the browser: the sent chip in the transcript opening the File pane.
	it("is picked from the folder's files and sent as the file's chip (desktop)", async () => {
		const p = await open();
		await type(p, "see @app");
		await pick(p, "src/app.ts");
		await chipped("@src/app.ts");
		await sends(p, sent, 1);
		assert.deepEqual(mentionsSent(), [
			{ type: "pi.files.file", label: "src/app.ts", subject: { machine: MACHINE, path: `${DIR}/src/app.ts` } },
		]);
	});

	// The phone's run stays in the browser: the sent chip in the transcript opening the Files pane at the folder.
	it("of a folder is sent as the folder's chip (desktop)", async () => {
		const p = await open();
		await type(p, "see @src/");
		await pick(p, "src/");
		await chipped("@src/");
		await sends(p, sent, 1);
		assert.deepEqual(mentionsSent(), [
			{ type: "pi.files.file", label: "src/", subject: { machine: MACHINE, path: `${DIR}/src` } },
		]);
	});
});

describe("a file mention where the conversation moves, on stand-ins", () => {
	it("makes what was found in the last folder stale at once, never picked, until the new folder answers", async () => {
		const files = tree();
		const opened = await filesComposer(DESKTOP, files, { kind: "session", folder: DIR }, context, (each) => {
			page = each;
		});
		const p = opened.page;
		await type(p, "@zq");
		await offers("zqabc.txt");
		const before = searches(p).length;
		const answer = files.holdSearches();
		try {
			opened.move(ELSEWHERE);
			await waitFor(() =>
				assert.deepEqual(
					searches(p).slice(before),
					[{ folder: ELSEWHERE, query: "zq" }],
					"searched where it works",
				),
			);
			// The same query, another folder: the row is the last folder's file until the search answers.
			const stale = document.querySelector<HTMLElement>('[data-suggestion="zqabc.txt"][data-disabled]');
			assert.ok(stale !== null, "the last folder's file stays, disabled");
			await p.user.click(stale);
			assert.equal(chipText(), "", "it picks nothing: no chip of a file in the folder left");
		} finally {
			// Whatever the case found: a search held on would outlive it.
			answer();
		}
		await offers("zqnotes.md");
		assert.ok(
			document.querySelector('[data-suggestion="zqabc.txt"]') === null,
			"the new folder's files in its place",
		);
		await pick(p, "zqnotes.md");
		await chipped("@zqnotes.md");
	});
});

describe("a file mention before any session, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`lists the files where the session would work, on the start screen (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await open(viewport, "start");
			await type(p, "see @app");
			await pick(p, "src/app.ts");
			await chipped("@src/app.ts");
		});
});

describe("a folder's chip on stand-ins", () => {
	for (const at of ["session", "start"] as const)
		it(`adds its folder: its files are listed too, said in full (${at})`, async () => {
			const p = await open(DESKTOP, at);
			await type(p, `@${ELSEWHERE}/`);
			// "Mention this folder", first after the folder's slash.
			await pick(p, `${ELSEWHERE}/`);
			await chipped(`@${ELSEWHERE}/`);
			await type(p, " @zqnotes");
			await offers(`${ELSEWHERE}/zqnotes.md`, "the folder's file, said in full");
		});
});

/** The file type's path reader in the session's main conversation, its check handed to `reported`. */
function PathReaderProbe({ reported }: { readonly reported: (read: PathRead<FileSubject> | undefined) => void }) {
	const Reader = useRegistry(MentionTypes)?.get(FileMention.name)?.value.page.pathReader;
	const report = useMemo(
		() => (reading: PathReading<JsonValue> | undefined) =>
			reported(reading === undefined ? undefined : (reading.check as PathRead<FileSubject>)),
		[reported],
	);
	return Reader === undefined ? null : (
		<Reader report={report} where={{ workspace: SESSION_PLACE, session: SESSION, conversation: MAIN }} />
	);
}

// b1793, milestone 5: through a busy-guarded run, a second path asked while the first was out read as naming nothing.
describe("an answer's paths on stand-ins", () => {
	it("are checked together: each a file's subject, none refused for the one before", async () => {
		const opened = await open();
		let read: PathRead<FileSubject> | undefined;
		const reported = (each: PathRead<FileSubject> | undefined) => {
			read = each;
		};
		opened.render(<PathReaderProbe reported={reported} />);
		const ready = await waitFor(() => {
			assert.ok(read !== undefined, "the reader reports");
			return read;
		});
		const [app, abc] = (await Promise.all([ready("src/app.ts"), ready("zqabc.txt")])).map((each) =>
			each.kind === "found" ? each : undefined,
		);
		assert.deepEqual(
			[app?.subject, abc?.subject],
			[
				{ machine: MACHINE, path: `${DIR}/src/app.ts` },
				{ machine: MACHINE, path: `${DIR}/zqabc.txt` },
			],
			"both paths name their files",
		);
		assert.deepEqual([app?.label("src/app.ts"), abc?.label("zqabc.txt")], ["src/app.ts", "zqabc.txt"], "as written");
	});
});
