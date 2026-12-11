// `FilePreview`'s implementation: a file a tool card names, shown in place by its viewers (`file-view.tsx`, cut to the
// card's height), placed as `FileLink` places it (the session's start machine; a relative path in its location's
// folder). Only for a file a viewer lists (`listedViewers`: a picture, a sound, a PDF, a page): a file only the text
// viewer shows has its text in the card already. Nothing while it loads, for a path that can't be placed, for a reader
// without Use on the machine (the card's link names the file) and for a path that names no file now.

import type { Context, Reference, SessionId } from "@earendil-works/p4/v1";
import { useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { useAnswer } from "./answer.tsx";
import type { Files } from "./contract.ts";
import { FileViewers } from "./contract.web.ts";
import { FileView } from "./file-view.tsx";
import { useMachineFiles } from "./machine-files.ts";
import { fullPath } from "./spot.ts";
import { useFilesStart } from "./start.ts";
import { listedViewers } from "./viewer-pick.ts";

/** Path `path` of session `session`, previewed in place (see the file's head). */
export function FilePreviewPart({ session, path }: { readonly session: SessionId; readonly path: string }) {
	const registered = useRegistry(FileViewers);
	const name = path.slice(path.lastIndexOf("/") + 1);
	if (listedViewers(name, registered).length === 0) return null;
	return <Placed path={path} session={session} />;
}

/** The preview once the path is placed and the machine's files held. */
function Placed({ session, path }: { readonly session: SessionId; readonly path: string }) {
	const start = useFilesStart(session);
	const full = start.kind === "at" ? fullPath(path, start.folder) : undefined;
	const held = useMachineFiles(session, full === undefined || start.kind !== "at" ? undefined : start.machine);
	if (full === undefined || held.kind !== "ready") return null;
	return <Resolved files={held.files} path={full} />;
}

/** File `path` (full) once `info` resolved it to a file. */
function Resolved({ files, path }: { readonly files: Reference<typeof Files>; readonly path: string }) {
	const info = useAnswer(useCallback((ctx: Context) => files.info({ path }, ctx), [files, path]));
	if (info.kind !== "done" || info.value.kind === "directory") return null;
	return <FileView entry={info.value} files={files} place="inline" />;
}
