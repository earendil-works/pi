// The Files pane's tree on page stand-ins (`files-tree.tsx` over `folders.ts`), over folders the test serves
// (`FolderListing`, the machine's reads as plain functions): a listing whose read failed is shown failed, never empty,
// and stays failed until its Retry, which reads the folder again and shows its rows; entries the machine can't read
// are a row saying how many, never an empty folder; a byte of an upload under way
// renders its card alone, never the tree's other rows; and a file's or a folder's row drags as its mention.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { mentionPart } from "@earendil-works/p4/v1/mentions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { droppedMentions } from "@earendil-works/p4/v1/web/mentions";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { dragData } from "../../../test/drag-data.ts";
import { entry, servedFolders } from "../../../test/folder-stand-in.ts";
import type { FileEntry } from "../contract.ts";
import { FileMention } from "../file-mention.ts";
import { FilesTree } from "../files-tree.tsx";
import type { Upload, UploadState, Uploads } from "../uploads.ts";

const pi = ids.workspace("pi");
const machine = "m1" as MachineId;

/** No upload's action is taken here. */
const NOTHING = () => {};

/** The tree at `root`, its uploads `uploads`, with every folder in `expanded` open. */
function Tree({
	root,
	uploads,
	expanded,
}: {
	readonly root: string;
	readonly uploads: Uploads;
	readonly expanded: readonly string[];
}) {
	const [shown, setShown] = useState(expanded);
	return (
		<FilesTree
			current={undefined}
			expanded={shown}
			machine={machine}
			onExpanded={setShown}
			onFiles={NOTHING}
			onKeep={NOTHING}
			onOpen={NOTHING}
			onUpload={NOTHING}
			root={root}
			uploads={uploads}
			workspace={pi}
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
	/** The folders' reads, in order. */
	let asked: string[];

	/** A page whose machine reads each folder as `answer` says, naming `unreadable(path)` entries it can't read. */
	const open = async (
		answer: (path: string) => Promise<readonly FileEntry[]>,
		unreadable: (path: string) => number = () => 0,
	) => {
		asked = [];
		page = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				serve: [servedFolders(answer, asked, undefined, unreadable)],
			},
			context,
		);
	};

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit (C2, and round 2's M1: a failed read shows failed, never empty, and its Retry reads it again).
	it("keeps a failed listing until its Retry, asking nothing on its own; the Retry shows its rows", async () => {
		let fails = true;
		await open(async (path) => {
			if (fails) throw new Error("refused");
			return [entry(path, "a.txt", "file")];
		});
		page.render(<Tree expanded={[]} root="/r" uploads={uploadsOf([], new Map())} />);
		await page.screen.findByText(/refused/);
		await new Promise((turn) => setTimeout(turn, 100));
		assert.deepEqual(asked, ["entries /r"]);
		assert.ok(page.screen.queryByText("This folder is empty.") === null, "never said empty");
		fails = false;
		await page.user.click(page.screen.getByText(/refused/));
		await page.screen.findByText("a.txt");
		await new Promise((turn) => setTimeout(turn, 100));
		assert.deepEqual(asked, ["entries /r", "entries /r"]);
		assert.deepEqual(page.errors, []);
	});

	it("says how many entries a folder names but can't read, after its rows, and never that it is empty", async () => {
		await open(
			async (path) => (path === "/r" ? [entry(path, "sub", "directory"), entry(path, "a.txt", "file")] : []),
			(path) => (path === "/r" ? 2 : 1),
		);
		page.render(<Tree expanded={["/r/sub"]} root="/r" uploads={uploadsOf([], new Map())} />);
		await page.screen.findByText("2 entries here can't be read.");
		await page.screen.findByText("1 entry here can't be read.");
		const rows = [...document.querySelectorAll("[data-files-entry], [data-files-unreadable]")].map((row) =>
			row.hasAttribute("data-files-unreadable") ? row.textContent : row.getAttribute("data-files-entry"),
		);
		assert.deepEqual(rows, ["sub", "1 entry here can't be read.", "a.txt", "2 entries here can't be read."]);
		assert.ok(page.screen.queryByText("This folder is empty.") === null, "never said empty");
		assert.deepEqual(page.errors, []);
	});

	// Page audit (contexts P7): a byte sent built the whole tree again, every row with it.
	it("renders an upload's card alone for a byte sent, never the tree's other rows", { timeout: 20_000 }, async () => {
		const folders = Array.from({ length: 5 }, (_, at) => `d${at}`);
		await open(async (path) =>
			path === "/r"
				? folders.map((name) => entry("/r", name, "directory"))
				: Array.from({ length: 5 }, (_, at) => entry(path, `f${at}`, "file")),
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
			return <Tree expanded={EXPANDED} root="/r" uploads={uploads} />;
		}
		page.render(<Sending />);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-files-entry^="f"]').length, 25));
		await waitFor(() => assert.ok(document.querySelector('[data-files-upload-state="sending"]') !== null));
		await new Promise((turn) => setTimeout(turn, 50));
		page.rendered("Row");
		page.rendered("UploadCard");
		setUploads(uploadsOf(placed, sent(1)));
		await waitFor(() => assert.match(document.querySelector("[data-files-upload-row]")?.textContent ?? "", /1 byte/));
		assert.deepEqual(page.rendered("Row"), [], "no row of the tree");
		assert.equal(page.rendered("UploadCard").length, 1, "the upload's card");
		assert.deepEqual(page.errors, []);
	});

	it("drags a file's row and a folder's as their mentions, the full path as the drag's text", async () => {
		await open(async (path) => [entry(path, "src", "directory"), entry(path, "a.txt", "file")]);
		page.render(<Tree expanded={[]} root="/r" uploads={uploadsOf([], new Map())} />);
		await page.screen.findByText("a.txt");
		for (const [name, label, path] of [
			["a.txt", "a.txt", "/r/a.txt"],
			["src", "src/", "/r/src"],
		] as const) {
			const row = document.querySelector(`[data-files-entry="${name}"]`);
			assert.equal(row?.getAttribute("draggable"), "true", `${name}'s row drags`);
			const data = dragData();
			fireEvent.dragStart(row as Element, { dataTransfer: data });
			assert.deepEqual(droppedMentions(data as DataTransfer), {
				from: pi,
				mentions: [mentionPart(FileMention, { machine, path }, label)],
			});
			assert.equal(data.getData("text/plain"), path);
			assert.equal(data.effectAllowed, "copy");
		}
		assert.deepEqual(page.errors, []);
	});
});
