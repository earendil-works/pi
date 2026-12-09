// Where a file mention goes on the page (ERNDL-710): the Files pane beside the conversation at the subject's own spot
// (`OpenAt`'s `side`: the pane's piece `<machine>/<names…>`, which a checked subject gives as it is), and the full path
// of a search's entry, built so its subject checks. Page only (the base bundle's `/v1/web` types).

import type { OpenAt } from "@earendil-works/p4/v1/web";
import { FILES_PANE } from "./contract.web.ts";
import type { FileSubject } from "./file-mention.ts";
import { filesRoute } from "./spot.ts";

/** Where a click on a mention of `subject` goes: the Files pane beside the conversation, at it. */
export function fileOpenAt({ machine, path }: FileSubject): OpenAt {
	return { kind: "side", part: FILES_PANE, piece: filesRoute.format({ machine, path }) };
}

/** Path `relative` (a listing's: `/`-separated) in folder `folder`, as a full path: its `.` and `..` resolved. */
export function filePath(folder: string, relative: string): string {
	const names: string[] = [];
	for (const name of `${folder}/${relative}`.split("/")) {
		if (name === "" || name === ".") continue;
		if (name === "..") names.pop();
		else names.push(name);
	}
	return `/${names.join("/")}`;
}
