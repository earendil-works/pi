// The files a drag starting on the page carries out of it (`spec/README.md`, "Capabilities", `fileDrag`).
// Read in `dragstart`, after the source's own handler (the page's root takes the event before the window).

import { type Ctx, checkValue, type JsonValue, type PiRoamPrincipal, type TableItem } from "@earendil-works/pi-roam/v1";
import { droppedMentions, type MentionTypeEntry } from "@earendil-works/pi-roam/v1/web/mentions";
import type { OfferedFile } from "./file-drag.ts";

/** The files of the drag `data`, by the page's mention types `types`, their addresses made with `ctx` when asked. */
export function dragFiles(
	data: DataTransfer,
	types: ReadonlyMap<string, TableItem<MentionTypeEntry>> | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): readonly OfferedFile[] {
	const dragged = droppedMentions(data);
	if (dragged === undefined) return [];
	const files: OfferedFile[] = [];
	for (const { type, subject, label } of dragged.mentions) {
		const entry = types?.get(type)?.value;
		// The drag's data is the page's own, but a type may have changed since its source drew it.
		if (entry?.page.dragFile === undefined || checkValue(entry.type.subject, subject) !== undefined) continue;
		// Checked against the type's schema just above: the subject its `dragFile` takes.
		const file = entry.page.dragFile(subject as JsonValue, label, dragged.from);
		if (file !== undefined) files.push({ name: file.name, url: () => file.url(ctx) });
	}
	return files;
}

/** The drag `data`'s own data by type (all but the device's files), as its source put it: played over the page. */
export function dragData(data: DataTransfer): ReadonlyMap<string, string> {
	return new Map(data.types.filter((type) => type !== "Files").map((type) => [type, data.getData(type)]));
}
