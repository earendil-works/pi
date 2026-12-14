// The file card (`file-view.tsx`) on page stand-ins, over a `Files` of the test's own: Download saves through a download
// link and leaves the page where it is; a Download answered after its card went saves nothing (page audit round 2, P5:
// it navigated Pi to the address, a 404 replacing Pi); the size is in Pi's language, not the browser's (P7).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { act, useState } from "react";
import type { FileEntry } from "../contract.ts";
import { FileView } from "../file-view.tsx";
import type { FilesAccess } from "../machine-files.ts";

/** A text file of 1,500 bytes. */
const ENTRY: FileEntry = { name: "a.txt", path: "/w/a.txt", kind: "file", size: 1500, modified: 1 as EpochMs };

/** A `Files` whose download answers once the test says. */
function machine() {
	let answer: (url: string) => void = () => {};
	const files = {
		read: async () => ({ kind: "text", text: "hi", size: 2 }),
		download: () =>
			new Promise<{ url: string }>((resolve) => {
				answer = (url) => resolve({ url });
			}),
	} as unknown as FilesAccess;
	return { files, answer: (url: string) => answer(url) };
}

describe("the file card", () => {
	let page: PageStandIns;
	/** The download links clicked: each one's address and file name. */
	let clicked: { href: string; download: string }[];
	const click = HTMLAnchorElement.prototype.click;

	beforeEach(async () => {
		page = await pageStandIns(
			{ builtIns: ["preferences", "transcript", "mentions", "files", "translations-de"] },
			context,
		);
		clicked = [];
		HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
			clicked.push({ href: this.getAttribute("href") ?? "", download: this.download });
		};
	});

	afterEach(async () => {
		HTMLAnchorElement.prototype.click = click;
		await page.close(context);
	});

	it("saves a download through a download link, the page staying where it is", async () => {
		const { files, answer } = machine();
		const before = window.location.href;
		page.render(<FileView entry={ENTRY} files={files} place="pane" />);
		await page.user.click(await page.screen.findByLabelText("Download a.txt"));
		answer("/x/pi.files/download/a?token=t");
		await waitFor(() => assert.deepEqual(clicked, [{ href: "/x/pi.files/download/a?token=t", download: "a.txt" }]));
		assert.equal(window.location.href, before);
		assert.deepEqual(page.errors, []);
	});

	it("saves nothing for a download answered after its card went", async () => {
		const { files, answer } = machine();
		const before = window.location.href;
		let close = () => {};
		function Closing() {
			const [open, setOpen] = useState(true);
			close = () => setOpen(false);
			return open ? <FileView entry={ENTRY} files={files} place="pane" /> : null;
		}
		page.render(<Closing />);
		await page.user.click(await page.screen.findByLabelText("Download a.txt"));
		act(() => close());
		await waitFor(() => assert.ok(page.screen.queryByLabelText("Download a.txt") === null));
		answer("/x/pi.files/download/a?token=t");
		await new Promise((turn) => setTimeout(turn, 50));
		assert.deepEqual(clicked, []);
		assert.equal(window.location.href, before);
	});

	it("says the size in Pi's language", async () => {
		const { files } = machine();
		page.render(<FileView entry={ENTRY} files={files} place="pane" />);
		await page.screen.findByText("1.5 KB");
		page.behavior.setLanguage("de");
		await page.screen.findByText("1,5 KB");
		assert.deepEqual(page.errors, []);
	});
});
