// `FilePreview`'s implementation: a file a tool card names, shown in place by its viewers (`file-view.tsx`, cut to the
// card's height), placed on the session's start machine (a relative path in its location's folder). Only for a file a
// viewer that previews lists (`FileViewer.previews`: a picture, a sound, a PDF, a page): a file only the text viewer
// shows, or Markdown rendered, has its text in the card already. Nothing while it loads, for a path that can't be placed, for a reader without Use on the machine
// (the card's chip names the file) and for a path that names no file now. Its viewers find the file's spot around them
// (`PreviewedSpot`): a picture's quick look opens the file's tab from there.

import { lastName, type SessionId, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { useHeld, useRegistry } from "@earendil-works/p4/v1/web";
import { createContext, useMemo } from "react";
import { FileShown } from "./contract.ts";
import { FileViewers } from "./contract.web.ts";
import { FileView } from "./file-view.tsx";
import { NO_READ, useMachineFiles } from "./machine-files.ts";
import { type FilesSpot, fullPath } from "./spot.ts";
import { useFilesStart } from "./start.tsx";
import { listedViewers } from "./viewer-pick.ts";

/** Path `path` of session `session`, previewed in place (see the file's head). */
export function FilePreviewPart({ session, path }: { readonly session: SessionId; readonly path: string }) {
	const registered = useRegistry(FileViewers);
	const name = lastName(path);
	if (!listedViewers(name, registered).some((viewer) => viewer.previews)) return null;
	return <Placed path={path} session={session} />;
}

/** The preview once the path is placed. */
function Placed({ session, path }: { readonly session: SessionId; readonly path: string }) {
	const start = useFilesStart(session);
	if (start.kind !== "at") return null;
	const full = fullPath(path, start.folder);
	if (full === undefined) return null;
	return <Resolved machine={start.machine} path={full} workspace={session} />;
}

/** What the preview reads of what a path names. */
const ENTRY = ["entry"] as const;

/** File `path` (full) of `machine` from `workspace` once it is resolved to a file (`FileShown`, followed). */
function Resolved({
	workspace,
	machine,
	path,
}: {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly path: string;
}) {
	const hold = useMachineFiles(workspace, machine, NO_READ);
	const shown = useHeld(FileShown, { workspace, machine, path }, ENTRY);
	const found = shown.kind === "ready" ? shown.held.data.entry : undefined;
	const named = found?.kind === "found" ? found.entry.path : undefined;
	const spot = useMemo(() => (named === undefined ? undefined : { machine, path: named }), [machine, named]);
	if (hold.kind !== "ready" || found?.kind !== "found" || found.entry.kind === "directory") return null;
	return (
		<PreviewedSpot value={spot}>
			<FileView entry={found.entry} files={hold.held.plain} machine={machine} place="inline" />
		</PreviewedSpot>
	);
}

/** Where the file a preview shows is (its machine and its path as the machine named it); none outside a preview. */
export const PreviewedSpot = createContext<FilesSpot | undefined>(undefined);
