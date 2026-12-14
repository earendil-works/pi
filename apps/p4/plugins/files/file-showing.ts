// How a file shows by its viewers (`useFileShowing`), whichever look draws it (`file-view.tsx`: a card in place, flat
// in the File pane): the viewers its name has (`viewer-pick.ts`: the registered ones listing it, else the text viewer),
// the one chosen (the first at the start) and those chosen before it, the file as they read it, the status each
// reported for this file (loading until it reports), and Download, which asks `Files.download` for its single-use
// address and lets the browser save it through a download link, only while the file that asked still shows: one gone
// meanwhile saves nothing, and an address that fails (the file gone since) never navigates Pi away.

import type { Context } from "@earendil-works/p4/v1";
import { useAction, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FileEntry } from "./contract.ts";
import { type FileViewer, FileViewers, type ViewedFile, type ViewerStatus } from "./contract.web.ts";
import type { FilesAccess } from "./machine-files.ts";
import { TEXT_VIEWER } from "./text-viewer.tsx";
import { viewersOf } from "./viewer-pick.ts";

/** A file as it shows now (see the file's head). */
export type FileShowing = {
	readonly viewers: readonly FileViewer[];
	/** The viewer chosen. */
	readonly viewer: FileViewer;
	/** The viewers chosen so far, the one chosen among them, in the viewers' order. */
	readonly opened: readonly FileViewer[];
	readonly choose: (viewer: string) => void;
	readonly file: ViewedFile;
	/** What a viewer of this file is mounted by: another viewer or file is another mount. */
	readonly keyOf: (viewer: FileViewer) => string;
	/** How a viewer's showing of this file stands, and where it reports it (one function per viewer and file). */
	readonly statusOf: (viewer: FileViewer) => ViewerStatus;
	readonly onStatusOf: (viewer: FileViewer) => (status: ViewerStatus) => void;
	readonly download: () => void;
	/** Whether a Download is under way, and its refusal's words. */
	readonly downloading: boolean;
	readonly refusal: string | undefined;
};

/** File `entry` (resolved), read through `files`, as it shows (see the file's head). */
export function useFileShowing(files: FilesAccess, entry: FileEntry): FileShowing {
	const registered = useRegistry(FileViewers);
	const viewers = useMemo(() => viewersOf(entry.name, registered, TEXT_VIEWER), [entry.name, registered]);
	// The viewers chosen for this file, the last the one chosen now.
	const [chosen, setChosen] = useState<{ readonly path: string; readonly viewers: readonly string[] }>();
	const picked = chosen?.path === entry.path ? chosen.viewers : NONE;
	// `viewersOf` never answers none: the viewers listing the name, else the text viewer.
	const viewer = viewers.find((each) => each.viewer === picked.at(-1)) ?? viewers[0]!;
	const opened = useMemo(
		// The first shows at the start: it was chosen too.
		() => viewers.filter((each) => each === viewers[0] || each === viewer || picked.includes(each.viewer)),
		[viewers, viewer, picked],
	);
	const choose = useCallback(
		(next: string) =>
			setChosen((before) => {
				const kept = before?.path === entry.path ? before.viewers.filter((each) => each !== next) : NONE;
				return { path: entry.path, viewers: [...kept, next] };
			}),
		[entry.path],
	);
	const file = useMemo(() => viewedFile(files, entry), [files, entry]);
	const keyOf = useCallback((each: FileViewer) => `${each.viewer}\n${entry.path}`, [entry.path]);
	// Each viewer's status by its key: one reported for another file is no longer this one's.
	const [reported, setReported] = useState<ReadonlyMap<string, ViewerStatus>>(NO_STATUS);
	const statusOf = useCallback((each: FileViewer) => reported.get(keyOf(each)) ?? LOADING, [reported, keyOf]);
	// One function per viewer and file, kept while they are: a viewer's effects run again only for another file.
	const reporters = useMemo(() => {
		const made = new Map<string, (status: ViewerStatus) => void>();
		for (const each of viewers) {
			const key = keyOf(each);
			made.set(each.viewer, (next) => setReported((before) => new Map(before).set(key, next)));
		}
		return made;
	}, [viewers, keyOf]);
	const onStatusOf = useCallback((each: FileViewer) => reporters.get(each.viewer)!, [reporters]);
	const action = useAction(files);
	// Whether the file still shows: a Download answered after it went saves nothing.
	const showsNow = useRef(true);
	useEffect(() => {
		showsNow.current = true;
		return () => {
			showsNow.current = false;
		};
	}, []);
	const download = () =>
		void action.run(async (ctx: Context) => {
			const { url } = await files.download({ path: entry.path }, ctx);
			if (!showsNow.current) return;
			// A download link: the browser saves the answer and the page stays, whatever the address answers.
			const link = document.createElement("a");
			link.href = url;
			link.download = entry.name;
			link.click();
		});
	return {
		viewers,
		viewer,
		opened,
		choose,
		file,
		keyOf,
		statusOf,
		onStatusOf,
		download,
		downloading: action.pending,
		refusal: action.error,
	};
}

const LOADING: ViewerStatus = { kind: "loading" };

/** No viewer chosen yet. */
const NONE: readonly string[] = [];

/** No status reported yet. */
const NO_STATUS: ReadonlyMap<string, ViewerStatus> = new Map();

/** File `entry` as its viewers read it, through `files`. */
function viewedFile(files: FilesAccess, entry: FileEntry): ViewedFile {
	const { name, path, size } = entry;
	return {
		name,
		path,
		size,
		text: async (ctx) => {
			const content = await files.read({ path }, ctx);
			return content.kind === "text" ? content.text : undefined;
		},
		url: async (lasts, ctx) => (await files.download({ path, lasts }, ctx)).url,
		page: async (ctx) => (await files.page({ path }, ctx)).url,
	};
}
