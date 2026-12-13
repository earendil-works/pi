// The Files pane's tree on page stand-ins (`files-tree.tsx` over `folders.ts`), with a `Files` of the test's own (the
// machine's answers as plain functions): a listing that failed stays failed until its Retry, asking nothing on its own;
// and a byte of an upload under way renders its card alone, never the tree's other rows.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import type { FileEntry, FilesPage } from "../contract.ts";
import { FilesTree } from "../files-tree.tsx";
import { useFolders } from "../folders.ts";
import type { FilesAccess } from "../machine-files.ts";
import type { Upload, UploadState, Uploads } from "../uploads.ts";

const pi = ids.workspace("pi");

/** Entry `name` in folder `folder`, a folder or a file. */
const entry = (folder: string, name: string, kind: "file" | "directory"): FileEntry => ({
	name,
	path: `${folder}/${name}`,
	kind,
	size: 1,
	modified: 1 as EpochMs,
});

/** A machine whose `entries` answers `answer` for each folder asked, counting the asks by folder. */
function machine(answer: (path: string) => Promise<FilesPage>): { files: FilesAccess; asked: string[] } {
	const asked: string[] = [];
	const files = {
		entries: ({ path }: { readonly path: string }) => {
			asked.push(path);
			return answer(path);
		},
	} as unknown as FilesAccess;
	return { files, asked };
}

/** No upload's action is taken here. */
const NOTHING = () => {};

/** The tree at `root` of `files`, its uploads `uploads`, with every folder in `expanded` open. */
function Tree({
	files,
	root,
	uploads,
	expanded,
}: {
	readonly files: FilesAccess;
	readonly root: string;
	readonly uploads: Uploads;
	readonly expanded: readonly string[];
}) {
	const folders = useFolders(files);
	const [shown, setShown] = useState(expanded);
	// The folders open from the start are listed, as the pane lists a folder it opens.
	const { open } = folders;
	useEffect(() => {
		for (const folder of expanded) open(folder);
	}, [expanded, open]);
	return (
		<FilesTree
			current={undefined}
			expanded={shown}
			folders={folders}
			onExpanded={setShown}
			onFiles={NOTHING}
			onOpen={NOTHING}
			onUpload={NOTHING}
			root={root}
			uploads={uploads}
		/>
	);
}

/** `uploads` standing as `states`, with no action. */
const uploadsOf = (uploads: readonly Upload[], states: ReadonlyMap<number, UploadState>): Uploads => ({
	uploads,
	states,
	start: NOTHING,
	replace: NOTHING,
	retry: NOTHING,
	cancel: NOTHING,
});

describe("the Files pane's tree", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns({ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" } }, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit (C2): recording a failure made the tree's open ask again: three refusals, four asks, no click.
	it("keeps a failed listing until its Retry, asking nothing on its own", async () => {
		const { files, asked } = machine(() => Promise.reject(new Error("refused")));
		page.render(<Tree expanded={[]} files={files} root="/r" uploads={uploadsOf([], new Map())} />);
		await page.screen.findByText(/refused/);
		await new Promise((turn) => setTimeout(turn, 100));
		assert.deepEqual(asked, ["/r"]);
		await page.user.click(page.screen.getByText(/refused/));
		await waitFor(() => assert.deepEqual(asked, ["/r", "/r"]));
		await new Promise((turn) => setTimeout(turn, 100));
		assert.deepEqual(asked, ["/r", "/r"]);
		assert.deepEqual(page.errors, []);
	});

	// Page audit (contexts P7): a byte sent built the whole tree again, every row with it.
	it("renders an upload's card alone for a byte sent, never the tree's other rows", { timeout: 20_000 }, async () => {
		const folders = Array.from({ length: 5 }, (_, at) => `d${at}`);
		const { files } = machine(async (path) =>
			path === "/r"
				? { entries: folders.map((name) => entry("/r", name, "directory")) }
				: { entries: Array.from({ length: 5 }, (_, at) => entry(path, `f${at}`, "file")) },
		);
		const EXPANDED = folders.map((name) => `/r/${name}`);
		const upload: Upload = { id: 1, folder: "/r", name: "big.bin", size: 100 };
		// One array while the upload is under way, as `useUploads` keeps it.
		const placed = [upload];
		const sent = (bytes: number) => new Map([[1, { kind: "sending", sent: bytes } as const]]);
		let setUploads: (uploads: Uploads) => void = NOTHING;
		function Sending() {
			const [uploads, set] = useState(uploadsOf(placed, sent(0)));
			useEffect(() => {
				setUploads = set;
			}, []);
			return <Tree expanded={EXPANDED} files={files} root="/r" uploads={uploads} />;
		}
		page.render(<Sending />);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-files-entry^="f"]').length, 25));
		await waitFor(() => assert.ok(document.querySelector('[data-files-upload-state="sending"]') !== null));
		await new Promise((turn) => setTimeout(turn, 50));
		page.rendered("Row");
		page.rendered("UploadCard");
		setUploads(uploadsOf(placed, sent(1)));
		await waitFor(() => assert.match(document.querySelector("[data-files-upload-row]")?.textContent ?? "", /1 B/));
		assert.deepEqual(page.rendered("Row"), [], "no row of the tree");
		assert.equal(page.rendered("UploadCard").length, 1, "the upload's card");
		assert.deepEqual(page.errors, []);
	});
});
