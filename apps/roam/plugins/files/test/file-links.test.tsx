// The links `FileLinks` gives what it holds (`file-links.tsx`) in a page, over This device's files (`files-page.tsx`) in
// a session whose agent thing names its location, inside a session area of the test's own that
// records what it opens: a path links from its form alone (full, or in the session's folder), nothing asked while it
// draws; a press asks its machine once: a file opens in the File pane's pending tab as the machine named it, its line
// asked (`AskedLines`) for the pane to mark and bring into sight; a path naming no file there is searched for below the
// session's folder: the one file ending in it opens (a bare `app.ts` its `src/app.ts`), none is said in a popover at
// the link, which stays a link; a refusal (a file outside the folders a reader without Use may see) is said there,
// nothing opened; nothing links where the session shows without an area.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { slotOf } from "@earendil-works/pi-roam/v1/web";
import { type SessionSide, SessionSideProvider, type SideOpenOptions } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import type { ReactNode } from "react";
import { AskedLines } from "../asked-line.ts";
import { Files } from "../contract.ts";
import { FilePane, useFileLink } from "../contract.web.ts";
import { FileLinksPart } from "../file-links.tsx";
import { fileKey } from "../file-open.ts";
import { filesPage } from "./files-page.tsx";

/** A link to `path`, a button opening it at `line` once it links; its path as words before. */
function Probe({ path, line }: { readonly path: string; readonly line?: number }) {
	const open = useFileLink(path);
	return open === undefined ? (
		<span data-probe-words={path}>{path}</span>
	) : (
		<button data-probe-link={path} onClick={(event) => open(line, event.currentTarget)} type="button">
			{path}
		</button>
	);
}

describe("the links to a session's files", () => {
	let page: ComponentPage;
	let session: SessionId;
	let machine: MachineId;
	/** The session's folder, holding `a.txt` and `src/app.ts`, and the home folder it is in, holding `notes.txt`. */
	let DIR: string;
	let home: string;
	/** What the session area opened: each entry, its value, and whether as the pending tab. */
	let opened: { readonly entry: unknown; readonly value: unknown; readonly pending: boolean }[];

	/** The world's page, This device reached as `access` says. */
	const open = async (access: "use" | "read" = "use") => {
		opened = [];
		({ page, session, machine, home, dir: DIR } = await filesPage({ access }));
	};

	/** What the page asked of the machine's files, in order. */
	const asked = () =>
		page.calls.log
			.filter(({ contract, method }) => contract === Files.name && (method === "info" || method === "search"))
			.map(({ method }) => method);

	/** A session area recording what it opens. */
	const SIDE = {
		area: "area",
		open: (entry: unknown, value?: unknown, options?: SideOpenOptions) => {
			opened.push({ entry, value, pending: options?.pending === true });
		},
	} as SessionSide;

	/** `children` inside the session's links, in the session's area. */
	function InArea({ children }: { readonly children: ReactNode }) {
		return (
			<SessionSideProvider value={SIDE}>
				<FileLinksPart session={session}>{children}</FileLinksPart>
			</SessionSideProvider>
		);
	}

	/** The paths that link now. */
	const links = () => [...document.querySelectorAll("[data-probe-link]")].map((link) => link.textContent);

	it("links paths from their form, asking nothing; a press on one naming no file searches, says none, keeps the link", async () => {
		await open();
		page.render(
			<InArea>
				<Probe path="a.txt" />
				<Probe path="a.txt" />
				<Probe path={`${DIR}/src/app.ts`} />
				<Probe path="missing.ts" />
				<Probe path="src" />
				<Probe path="app.ts" />
			</InArea>,
		);
		const all = ["a.txt", "a.txt", `${DIR}/src/app.ts`, "missing.ts", "src", "app.ts"];
		await waitFor(() => assert.deepEqual(links(), all));
		assert.deepEqual(asked(), [], "drawing asks nothing");
		for (const path of ["missing.ts", "src"]) {
			const link = document.querySelector<HTMLElement>(`[data-probe-link="${path}"]`);
			assert.ok(link !== null);
			await page.user.click(link);
			await waitFor(() =>
				assert.match(document.querySelector("[data-files-link-none]")?.textContent ?? "", new RegExp(path), path),
			);
			await page.user.keyboard("{Escape}");
		}
		assert.deepEqual(links(), all, "every path still links");
		assert.equal(opened.length, 0, "nothing opened");
		await page.user.click(document.querySelector<HTMLElement>('[data-probe-link="app.ts"]')!);
		await waitFor(() => assert.equal(opened.length, 1, "the one file ending in it"));
		assert.deepEqual(opened[0]!.value, { machine, path: `${DIR}/src/app.ts` });
		assert.deepEqual(
			asked(),
			["info", "search", "info", "search", "info", "search"],
			"an info and a search per press",
		);
	});

	it("opens the file in the File pane's pending tab, its line asked for the pane", async () => {
		await open();
		page.render(
			<InArea>
				<Probe path="src/app.ts" line={12} />
			</InArea>,
		);
		const link = await waitFor(() => {
			const found = document.querySelector<HTMLElement>('[data-probe-link="src/app.ts"]');
			assert.ok(found !== null, "it links");
			return found;
		});
		await page.user.click(link);
		const spot = { machine, path: `${DIR}/src/app.ts` };
		await waitFor(() => assert.equal(opened.length, 1));
		assert.ok(opened[0]!.entry === FilePane, "the File pane");
		assert.deepEqual({ value: opened[0]!.value, pending: opened[0]!.pending }, { value: spot, pending: true });
		assert.deepEqual(slotOf(page.host, AskedLines, fileKey(spot)).read(), { line: 12, reveal: true });
	});

	it("says why a file outside the folders a reader without Use may see doesn't open", async () => {
		await open("read");
		page.render(
			<InArea>
				<Probe path={`${home}/notes.txt`} />
			</InArea>,
		);
		const link = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`[data-probe-link="${home}/notes.txt"]`);
			assert.ok(found !== null, "it links");
			return found;
		});
		await page.user.click(link);
		await waitFor(() =>
			assert.equal(
				document.querySelector("[data-files-link-refused]")?.textContent,
				"Only people who may use this machine can open files outside this place's folders.",
			),
		);
		assert.equal(opened.length, 0, "nothing opened");
	});

	it("links nothing where the session shows without an area", async () => {
		await open();
		page.render(
			<FileLinksPart session={session}>
				<Probe path="a.txt" />
			</FileLinksPart>,
		);
		await waitFor(() => assert.ok(document.querySelector('[data-probe-words="a.txt"]') !== null));
		assert.deepEqual(links(), []);
		await page.loaded();
		assert.deepEqual(asked(), [], "nothing asked");
	});
});
