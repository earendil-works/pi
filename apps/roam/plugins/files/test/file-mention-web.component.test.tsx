// The `file` mention type in the composer in a page (`file-mention-web.tsx`, `file-source.ts`;
// `files-composer.tsx`: the session's composer, its agents working in `w` of This device's home, holding `src/app.ts` and
// `zqabc.txt`, beside `e` holding `zqnotes.md`; or the start screen's composer in Team with the location a session
// there would work at): a burst of typing within the pause runs one search for the query it settles on; `@` lists the
// working folder's files by their paths relative to it, a pick is sent as the file's chip; a folder's chip is sent as
// the folder; on the start screen `@` lists the files where the session would work; a folder's chip adds its folder as
// a scope, in a session and on the start screen, so its files are listed too, said in full; a conversation that works
// in another folder now makes what the list found in the last one stale at once (disabled, picking nothing) until the
// new folder's search answers. The text goes in by
// `insertText` commands. The browser's `file-mention-web.test.ts` keeps (ERNDL-1768) what the transcript shows and opens
// (a sent chip opening the File pane or the Files pane, on a phone; the chip in a session without a side pane; an
// answer's paths) and a workspace's chip on the start screen.
// roam-test: plugins test/plugins/mention-kind

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { JsonValue, SessionId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { MentionTypes, type PathRead, type PathReading } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useMemo } from "react";
import { Files } from "../contract.ts";
import { FileMention, type FileSubject } from "../file-mention.ts";
import { remove } from "./files-case.node.ts";
import {
	burst,
	calls,
	chipped,
	chipText,
	type FilesComposer,
	filesComposer,
	offers,
	pick,
	sends,
	sentParts,
	write,
} from "./files-composer.tsx";
import { file, MAIN } from "./files-page.tsx";

/** The files every case starts from. */
const TREE = {
	"w/src/app.ts": file("export const app = 1;"),
	"w/zqabc.txt": file("burst"),
	"e/zqnotes.md": file("notes"),
};

/** Opens the composer (the session's by default) at `viewport` over the case's files. */
const open = (viewport: Viewport = DESKTOP, start = false) =>
	filesComposer({ viewport, files: TREE, start, works: "w" });

/** The searches the machine was asked for, each its folder and query. */
const searches = ({ page }: FilesComposer) => calls(page, "search").map(({ args }) => args);

/** The mentions among the case's first send's parts. */
const mentionsSent = ({ sent }: FilesComposer) => sentParts(sent)[0]?.filter((part) => typeof part !== "string");

describe("a file mention", () => {
	it("runs one search for a burst typed within the pause, not one per keystroke", async () => {
		const w = await open();
		// The list answers once first, so Files is held and live before the burst: each keystroke could search.
		await write(w.page, "@");
		await waitFor(() =>
			assert.ok(
				document.querySelector('[data-suggestions]:not([data-stale]) [data-suggestion-group="pi.files.file"]') !==
					null,
				"the files answered",
			),
		);
		const before = searches(w).length;
		// The burst in one task: the pause is short (10 ms), so only letters typed within it are one query.
		burst("zqabc");
		await waitFor(() => assert.ok(searches(w).length > before, "the settled query searched"));
		await offers("zqabc.txt");
		assert.deepEqual(
			searches(w).slice(before),
			[{ folder: `${w.home}/w`, query: "zqabc" }],
			"one search for the settled query",
		);
	});

	// The phone's run stays in the browser: the sent chip in the transcript opening the File pane.
	it("is picked from the folder's files and sent as the file's chip (desktop)", async () => {
		const w = await open();
		await write(w.page, "see @app");
		await pick(w.page, "src/app.ts");
		await chipped("@src/app.ts");
		await sends(w.page, w.sent, 1);
		assert.deepEqual(mentionsSent(w), [
			{
				type: "pi.files.file",
				label: "src/app.ts",
				subject: { machine: w.machine, path: `${w.home}/w/src/app.ts` },
			},
		]);
	});

	// The phone's run stays in the browser: the sent chip in the transcript opening the Files pane at the folder.
	it("of a folder is sent as the folder's chip (desktop)", async () => {
		const w = await open();
		await write(w.page, "see @src/");
		await pick(w.page, "src/");
		await chipped("@src/");
		await sends(w.page, w.sent, 1);
		assert.deepEqual(mentionsSent(w), [
			{ type: "pi.files.file", label: "src/", subject: { machine: w.machine, path: `${w.home}/w/src` } },
		]);
	});
});

describe("a file mention where the conversation moves", () => {
	it("makes what was found in the last folder stale at once, never picked, until the new folder answers", async () => {
		const w = await open();
		await write(w.page, "@zq");
		await offers("zqabc.txt");
		const before = searches(w).length;
		const search = w.page.calls.hold(Files, "search");
		try {
			await w.move(`${w.home}/e`);
			await waitFor(() =>
				assert.deepEqual(
					searches(w).slice(before),
					[{ folder: `${w.home}/e`, query: "zq" }],
					"searched where it works",
				),
			);
			// The same query, another folder: the row is the last folder's file until the search answers.
			const stale = document.querySelector<HTMLElement>('[data-suggestion="zqabc.txt"][data-disabled]');
			assert.ok(stale !== null, "the last folder's file stays, disabled");
			// Pressed as it is: disabled, it takes no press.
			const { left, top, width, height } = stale.getBoundingClientRect();
			await w.page.user.mouse.move({ x: left + width / 2, y: top + height / 2 });
			await w.page.user.mouse.down();
			await w.page.user.mouse.up();
			assert.equal(chipText(), "", "it picks nothing: no chip of a file in the folder left");
		} finally {
			// Whatever the case found: a search held on would outlive it.
			search.release();
		}
		await offers("zqnotes.md");
		assert.ok(
			document.querySelector('[data-suggestion="zqabc.txt"]') === null,
			"the new folder's files in its place",
		);
		await pick(w.page, "zqnotes.md");
		await chipped("@zqnotes.md");
	});
});

describe("a file mention before any session", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`lists the files where the session would work, on the start screen (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await open(viewport, true);
			await write(w.page, "see @app");
			await pick(w.page, "src/app.ts");
			await chipped("@src/app.ts");
		});
});

describe("a folder's chip", () => {
	// Beside the home folder, so its files are said in full; the home alone is emptied after a case.
	const OUTSIDE = "../elsewhere";
	afterEach(() => remove(OUTSIDE));

	for (const at of ["session", "start"] as const)
		it(`adds its folder: its files are listed too, said in full (${at})`, async () => {
			const w = await filesComposer({
				files: { ...TREE, [`${OUTSIDE}/zqnotes.md`]: file("notes") },
				start: at === "start",
				works: "w",
			});
			const elsewhere = `${w.home.slice(0, w.home.lastIndexOf("/"))}/elsewhere`;
			await write(w.page, `@${elsewhere}/`);
			// "Mention this folder", first after the folder's slash.
			await pick(w.page, `${elsewhere}/`);
			await chipped(`@${elsewhere}/`);
			await write(w.page, " @zqnotes");
			await offers(`${elsewhere}/zqnotes.md`, "the folder's file, said in full");
		});
});

/** The file type's path reader in the session's main conversation, its check handed to `reported`. */
function PathReaderProbe({
	session,
	reported,
}: {
	readonly session: SessionId;
	readonly reported: (read: PathRead<FileSubject> | undefined) => void;
}) {
	const Reader = useRegistry(MentionTypes)?.get(FileMention.name)?.value.page.pathReader;
	const report = useMemo(
		() => (reading: PathReading<JsonValue> | undefined) =>
			reported(reading === undefined ? undefined : (reading.check as PathRead<FileSubject>)),
		[reported],
	);
	return Reader === undefined ? null : (
		<Reader report={report} where={{ workspace: session, session, conversation: MAIN }} />
	);
}

// b1793, milestone 5: through a busy-guarded run, a second path asked while the first was out read as naming nothing.
describe("an answer's paths", () => {
	it("are checked together: each a file's subject, none refused for the one before", async () => {
		const w = await open();
		let read: PathRead<FileSubject> | undefined;
		const reported = (each: PathRead<FileSubject> | undefined) => {
			read = each;
		};
		w.page.render(<PathReaderProbe reported={reported} session={w.session} />);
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
				{ machine: w.machine, path: `${w.home}/w/src/app.ts` },
				{ machine: w.machine, path: `${w.home}/w/zqabc.txt` },
			],
			"both paths name their files",
		);
		assert.deepEqual([app?.label("src/app.ts"), abc?.label("zqabc.txt")], ["src/app.ts", "zqabc.txt"], "as written");
	});
});
