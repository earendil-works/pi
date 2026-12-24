// The file card (`file-view.tsx`) in a page, over a `Files` of the test's own: Download saves through a download
// link and leaves the page where it is; a Download answered after its card went saves nothing (page audit round 2, P5:
// it navigated Pi to the address, a 404 replacing Pi); the size is in Pi's language, not the browser's (P7), beside
// the type the name says (another plugin's too, `FileTypes`); a Markdown file is rendered first, its source the other
// choice of its viewers' menu; a line asked (`AskedLines`) is marked in the file's text, a Markdown file showing its
// source for it, and the ask is done once the mark showed (scrolled into sight: the browser's); the File pane's "…" menu
// shows the file in the Files pane (in a session's area only) and copies its path.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { defineFacet, type EpochMs } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { slotOf } from "@earendil-works/pi-roam/v1/web";
import { type SessionSide, SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";
import { AskedLines } from "../asked-line.ts";
import type { FileEntry } from "../contract.ts";
import { fileTypes } from "../contract.ts";
import { FilesPane } from "../contract.web.ts";
import { fileKey } from "../file-open.ts";
import { FileView } from "../file-view.tsx";
import type { FilesAccess } from "../machine-files.ts";

/** The machine every case's file is on. */
const MACHINE = "m1" as MachineId;

/** A text file of 1,500 bytes. */
const ENTRY: FileEntry = { name: "a.txt", path: "/w/a.txt", kind: "file", size: 1500, modified: 1 as EpochMs };

/** A `Files` whose download answers once the test says. */
function machine() {
	let answer: (url: string) => void = () => assert.fail("no download requested");
	const files = {
		read: async () => ({ kind: "text", text: "hi", size: 2 }),
		download: () =>
			new Promise<{ url: string }>((resolve) => {
				answer = (url) => resolve({ url });
			}),
	} as unknown as FilesAccess;
	return { files, answer: (url: string) => answer(url) };
}

/** Another plugin naming a file type the files plugin doesn't know. */
const RUST_TYPE = {
	name: "acme-rust",
	facet: defineFacet((_host, self) => fileTypes(self, [{ extension: "rs", type: "text/x-rust" }])),
};

describe("the file card", () => {
	let page: ComponentPage;
	/** The download links clicked: each one's address and file name. */
	let clicked: { href: string; download: string }[];
	const click = HTMLAnchorElement.prototype.click;

	beforeEach(async () => {
		page = await componentPage({
			builtIns: ["preferences", "transcript", "mentions", "files", "translations"],
			facets: [RUST_TYPE],
		});
		clicked = [];
		HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
			clicked.push({ href: this.getAttribute("href") ?? "", download: this.download });
		};
	});

	afterEach(async () => {
		HTMLAnchorElement.prototype.click = click;
	});

	it("saves a download through a download link, the page staying where it is", async () => {
		const { files, answer } = machine();
		const before = window.location.href;
		page.render(<FileView entry={ENTRY} files={files} machine={MACHINE} />);
		await page.user.click(await page.screen.findByLabelText("Download a.txt"));
		answer("/x/pi.files/download/a?token=t");
		await waitFor(() => assert.deepEqual(clicked, [{ href: "/x/pi.files/download/a?token=t", download: "a.txt" }]));
		assert.equal(window.location.href, before);
		assert.deepEqual(page.errors, []);
	});

	it("saves nothing for a download answered after its card went", async () => {
		const { files, answer } = machine();
		const before = window.location.href;
		page.render(<FileView entry={ENTRY} files={files} machine={MACHINE} />);
		await page.user.click(await page.screen.findByLabelText("Download a.txt"));
		// The replacement's effect runs after the card's cleanup, not just after its button left the DOM.
		const gone = Promise.withResolvers<void>();
		function Replacement() {
			useEffect(() => gone.resolve(), []);
			return null;
		}
		page.render(<Replacement />);
		await gone.promise;
		answer("/x/pi.files/download/a?token=t");
		// The download continuation would click synchronously after the promise resolves.
		await new Promise((turn) => setTimeout(turn, 0));
		assert.deepEqual(clicked, []);
		assert.equal(window.location.href, before);
		assert.deepEqual(page.errors, []);
	});

	it("says the size in Pi's language", async () => {
		const { files } = machine();
		page.render(<FileView entry={ENTRY} files={files} machine={MACHINE} />);
		await page.screen.findByText("1.5 kB · text/plain");
		page.setLanguage("de");
		await page.screen.findByText("1,5 kB · text/plain");
		assert.deepEqual(page.errors, []);
	});

	it("renders a Markdown file first, its source the other choice, numbered by line, its foot saying its size and type", async () => {
		const files = {
			read: async () => ({ kind: "text", text: "# Notes\n\nfirst *line*", size: 21 }),
		} as unknown as FilesAccess;
		const entry: FileEntry = { ...ENTRY, name: "notes.md", path: "/w/notes.md", size: 21 };
		page.render(<FileView entry={entry} files={files} machine={MACHINE} />);
		await waitFor(() => {
			const heading = document.querySelector("[data-files-markdown] h2, [data-files-markdown] h1");
			assert.equal(heading?.textContent, "Notes");
			// It is there before its card shows, which moves the menu above it.
			assert.ok(heading.checkVisibility(), "shown");
		});
		assert.equal(document.querySelector("[data-files-facts]")?.textContent, "21 bytes · text/markdown");
		assert.equal(
			document.querySelector("[data-files-viewers]")?.textContent,
			"Rendered",
			"the menu names the one shown",
		);
		await page.user.click(document.querySelector<HTMLElement>("[data-files-viewers]")!);
		await waitFor(() =>
			assert.deepEqual(
				[...document.querySelectorAll("[data-files-viewer-menu] [data-files-viewer]")].map(
					(item) => item.textContent,
				),
				["Rendered", "Source"],
			),
		);
		await page.user.click(document.querySelector<HTMLElement>('[data-files-viewer="pi.files.text"]')!);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-files-text]")?.textContent, "# Notes\n\nfirst *line*"),
		);
		assert.equal(document.querySelector("[data-files-gutter]")?.textContent, "1\n2\n3", "a number a line");
		assert.deepEqual(page.errors, []);
	});

	it("marks a line asked in the file's text, a Markdown file showing its source for it, the ask done once shown", async () => {
		const files = {
			read: async () => ({ kind: "text", text: "# Notes\n\nfirst *line*\nsecond", size: 28 }),
		} as unknown as FilesAccess;
		const entry: FileEntry = { ...ENTRY, name: "notes.md", path: "/w/notes.md", size: 28 };
		const asked = slotOf(page.host, AskedLines, fileKey({ machine: MACHINE, path: entry.path }));
		asked.set({ line: 3, reveal: true });
		page.render(<FileView entry={entry} files={files} machine={MACHINE} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-files-shown]")?.getAttribute("data-files-shown"), "pi.files.text"),
		);
		await waitFor(() => assert.deepEqual(asked.read(), { line: 3, reveal: false }, "brought into sight once"));
		const marks = [...document.querySelectorAll(":not([hidden]) > [data-files-numbered] [data-files-line-mark]")];
		assert.deepEqual(
			marks.map((mark) => mark.getAttribute("data-files-line-mark")),
			["3", "3"],
			"line 3 marked in the gutter and the text",
		);
		assert.equal(
			document.querySelector("[data-files-viewers]")?.textContent,
			"Source",
			"its source shows for the line",
		);
		assert.deepEqual(page.errors, []);
	});

	it("says the type another plugin names for a file's extension", async () => {
		const { files } = machine();
		page.render(
			<FileView entry={{ ...ENTRY, name: "main.rs", path: "/w/main.rs" }} files={files} machine={MACHINE} />,
		);
		await page.screen.findByText("1.5 kB · text/x-rust");
		assert.deepEqual(page.errors, []);
	});

	it("shows the file in the Files pane from its menu, in a session's area", async () => {
		const { files } = machine();
		const opened: { entry: unknown; value: unknown }[] = [];
		const side = {
			area: "a",
			open: (entry: unknown, value?: unknown) => opened.push({ entry, value }),
		} as SessionSide;
		page.render(
			<SessionSideProvider value={side}>
				<FileView entry={ENTRY} files={files} machine={MACHINE} />
			</SessionSideProvider>,
		);
		await page.user.click(await page.screen.findByLabelText("More for a.txt"));
		await page.user.click(await page.screen.findByText("Show in Files"));
		assert.deepEqual(opened, [{ entry: FilesPane, value: { spot: { machine: MACHINE, path: "/w/a.txt" } } }]);
		assert.deepEqual(page.errors, []);
	});

	it("offers no Show in Files outside a session's area, and copies the file's path", async () => {
		const { files } = machine();
		page.render(<FileView entry={ENTRY} files={files} machine={MACHINE} />);
		await page.user.click(await page.screen.findByLabelText("More for a.txt"));
		await page.user.click(await page.screen.findByText("Copy path"));
		await waitFor(async () => assert.equal(await navigator.clipboard.readText(), "/w/a.txt"));
		assert.ok(page.screen.queryByText("Show in Files") === null, "no Show in Files outside an area");
		assert.deepEqual(page.errors, []);
	});
});
