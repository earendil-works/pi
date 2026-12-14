// A file's mention dragged out of the page (target §18, "Mentions on a drag"), for a host that puts files where a drag
// is dropped (the apps: the file itself in Finder): its name, and its single-use download address, made when the host
// asks, through `Files { workspace, machine }` held as the person in the workspace the drag started in (the machine
// rule judged there) for that one call. A folder's (its label ends in a slash) carries only its text.

import { type Ctx, lastName, type P4Principal, type WorkspaceId } from "@earendil-works/p4/v1";
import type { DragFile } from "@earendil-works/p4/v1/web/mentions";
import { Files } from "./contract.ts";
import type { FileSubject } from "./file-mention.ts";

/** The file a mention of `subject` labelled `label`, dragged in workspace `from`, is; none for a folder. */
export function fileDragFile(subject: FileSubject, label: string, from: WorkspaceId): DragFile | undefined {
	if (label.endsWith("/")) return undefined;
	const { machine, path } = subject;
	return {
		// A checked subject's path is full and ends in a name (`FileSubject`), by its machine's rules (`C:\Work\a.md`).
		name: lastName(path),
		url: async (ctx: Ctx<P4Principal>) => {
			const files = await ctx.get(Files, { workspace: from, machine });
			try {
				const { url } = await files.download({ path, lasts: "once" }, ctx);
				// The host fetches it outside the page: an absolute address on the page's origin.
				return new URL(url, location.href).href;
			} finally {
				files.release();
			}
		},
	};
}
