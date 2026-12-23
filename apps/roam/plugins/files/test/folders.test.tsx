// The Files pane's tree in a page (`files-tree.tsx` over `folders.ts`), over a folder of This device's home
// (`files-page.tsx`): a listing whose read failed is shown failed, never empty, and stays failed until its Retry, which
// reads the folder again and shows its rows; a byte of an upload under way renders its card alone, never the tree's other
// rows; a history step keeps the listings (the pane's own screen); and a file's or a folder's row drags as its mention.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { mentionPart } from "@earendil-works/pi-roam/v1/mentions";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { waitFor } from "@testing-library/dom";
import { useEffect, useMemo, useState } from "react";
import { FolderListing } from "../contract.ts";
import { FileMention } from "../file-mention.ts";
import { FilesTree } from "../files-tree.tsx";
import { PaneScreen, useListings } from "../folders.ts";
import type { Upload, UploadState, Uploads } from "../uploads.ts";
import { lock, type Node } from "./files-case.node.ts";
import { file, filesPage, folder } from "./files-page.tsx";

/** Whose files a tree shows: a machine as a place reaches it. */
type Place = { readonly machine: MachineId; readonly workspace: WorkspaceId };

/** No upload's action is taken here. */
const NOTHING = () => {};

/** The tree at `root`, its uploads `uploads`, with every folder in `expanded` open. */
function Tree({
	of: { machine, workspace },
	root,
	uploads,
	expanded,
}: {
	readonly of: Place;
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
			onKeep={NOTHING}
			onOpen={NOTHING}
			root={root}
			sending={{ uploads, onUpload: NOTHING, onFiles: NOTHING }}
			workspace={workspace}
		/>
	);
}

/** Folder `root` listed as the history entry's screen (a picker's way), drawing nothing. */
function HistoryListing({ of: { machine, workspace }, root }: { readonly of: Place; readonly root: string }) {
	const roots = useMemo(() => [root], [root]);
	useListings(workspace, machine, roots, false);
	return null;
}

/** A Files pane's own screen, as the pane gives it. */
const PANE = "pi.files.pane:test";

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
	let page: ComponentPage;
	let of: Place;
	/** The folder `r` of the home folder, the tree's root. */
	let root: string;

	/** A page over `files` below the root. */
	const open = async (files: Readonly<Record<string, Node>>) => {
		const below = Object.fromEntries(Object.entries(files).map(([path, node]) => [`r/${path}`, node]));
		const world = await filesPage({ files: { r: folder, ...below } });
		page = world.page;
		of = { machine: world.machine, workspace: page.team };
		root = `${world.home}/r`;
	};

	/** The listings the page held, each its params, and how often it asked for one to be read again. */
	const listings = () =>
		page.frames.holds().flatMap(({ contract, params }) => (contract === FolderListing.name ? [params] : []));
	const readAgain = () =>
		page.calls.log.filter(({ contract, method }) => contract === FolderListing.name && method === "refresh").length;

	/** Whether a case locked the root: unlocked after it, or nothing could empty the home. */
	let locked = false;
	afterEach(async () => {
		if (locked) await lock("r", false);
		locked = false;
	});

	// Page audit (C2, and round 2's M1: a failed read shows failed, never empty, and its Retry reads it again).
	it("keeps a failed listing until its Retry, asking nothing on its own; the Retry shows its rows", async () => {
		await open({ "a.txt": file() });
		locked = true;
		await lock("r", true);
		page.render(<Tree expanded={[]} of={of} root={root} uploads={uploadsOf([], new Map())} />);
		const failed = await page.screen.findByText(/permission denied/);
		await page.loaded();
		assert.equal(listings().length, 1);
		assert.equal(readAgain(), 0, "nothing asked on its own");
		assert.ok(page.screen.queryByText("This folder is empty.") === null, "never said empty");
		await lock("r", false);
		await page.user.click(failed);
		await page.screen.findByText("a.txt");
		await page.loaded();
		assert.equal(listings().length, 1);
		assert.equal(readAgain(), 1, "read again once");
	});

	// Mario: a tab shown in another group of the session's area (a history step) drew the tree again from loading.
	it("keeps its listings across a history step: lists as the pane's own screen, never the history entry's", async () => {
		await open({ "a.txt": file() });
		page.render(
			<>
				<PaneScreen value={PANE}>
					<Tree expanded={[]} of={of} root={root} uploads={uploadsOf([], new Map())} />
				</PaneScreen>
				<HistoryListing of={of} root={root} />
			</>,
		);
		await page.screen.findByText("a.txt");
		// A listing held anew from here waits. A listing of the history entry's beside the tree is held anew at the step:
		// once it is, the tree's would have been too, in the same commit.
		page.frames.gate(FolderListing.name);
		navigate("/elsewhere");
		await waitFor(() =>
			assert.ok(page.frames.held().some((frame) => frame.kind === "hold" && frame.contract === FolderListing.name)),
		);
		const held = page.frames.held().flatMap((frame) => (frame.kind === "hold" ? [frame.params] : []));
		assert.ok(
			held.every((params) => !params.includes(PANE)),
			`no listing of the pane's held anew: ${held.join(" ")}`,
		);
		assert.ok(page.screen.queryByText("a.txt") !== null, "its rows kept");
		page.frames.release();
	});

	// Page audit (contexts P7): a byte sent built the whole tree again, every row with it.
	it("renders an upload's card alone for a byte sent, never the tree's other rows", async () => {
		const folders = Array.from({ length: 5 }, (_, at) => `d${at}`);
		const files = folders.flatMap((name) =>
			Array.from({ length: 5 }, (_, at) => [`${name}/f${at}`, file()] as const),
		);
		await open(Object.fromEntries(files));
		const expanded = folders.map((name) => `${root}/${name}`);
		const upload: Upload = { id: 1, folder: root, name: "big.bin", size: 100 };
		// One array while the upload is under way, as `useUploads` keeps it.
		const placed = [upload];
		const sent = (bytes: number) => new Map([[1, { kind: "sending", sent: bytes } as const]]);
		let setUploads: (uploads: Uploads) => void = NOTHING;
		function Sending() {
			const [uploads, set] = useState(uploadsOf(placed, sent(0)));
			useEffect(() => {
				setUploads = set;
			}, []);
			return <Tree expanded={expanded} of={of} root={root} uploads={uploads} />;
		}
		page.render(<Sending />);
		await waitFor(() => assert.equal(document.querySelectorAll('[data-files-entry^="f"]').length, 25));
		await waitFor(() => assert.ok(document.querySelector('[data-files-upload-state="sending"]') !== null));
		await page.loaded();
		page.rendered("Row");
		page.rendered("UploadCard");
		setUploads(uploadsOf(placed, sent(1)));
		await waitFor(() => assert.match(document.querySelector("[data-files-upload-row]")?.textContent ?? "", /1 byte/));
		assert.deepEqual(page.rendered("Row"), [], "no row of the tree");
		assert.equal(page.rendered("UploadCard").length, 1, "the upload's card");
	});

	it("drags a file's row and a folder's as their mentions, the full path as the drag's text", async () => {
		await open({ src: folder, "a.txt": file() });
		page.render(<Tree expanded={[]} of={of} root={root} uploads={uploadsOf([], new Map())} />);
		await page.screen.findByText("a.txt");
		await page.loaded();
		for (const [name, label] of [
			["a.txt", "a.txt"],
			["src", "src/"],
		] as const) {
			const path = `${root}/${name}`;
			const row = document.querySelector<HTMLElement>(`[data-files-entry="${name}"]`)!;
			assert.equal(row.getAttribute("draggable"), "true", `${name}'s row drags`);
			const started = Promise.withResolvers<{ mentions: unknown; text: string; allowed: string }>();
			// Read as the drag starts, the only time a page may: after the row's own handler.
			window.addEventListener(
				"dragstart",
				({ dataTransfer }) =>
					started.resolve({
						mentions: droppedMentions(dataTransfer!),
						text: dataTransfer!.getData("text/plain"),
						allowed: dataTransfer!.effectAllowed,
					}),
				{ once: true },
			);
			const { left, top, width, height } = row.getBoundingClientRect();
			await page.user.mouse.move({ x: left + width / 2, y: top + height / 2 });
			await page.user.mouse.down();
			await page.user.mouse.move({ x: left + width / 2 + 30, y: top + height / 2 + 30 });
			const { mentions, text, allowed } = await started.promise;
			await page.user.mouse.up();
			assert.deepEqual(mentions, {
				from: page.team,
				mentions: [mentionPart(FileMention, { machine: of.machine, path }, label)],
			});
			assert.equal(text, path);
			assert.equal(allowed, "copy");
		}
	});
});
