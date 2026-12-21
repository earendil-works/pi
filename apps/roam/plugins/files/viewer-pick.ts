// Which viewers a file shows by (`FileViewers`), read from its name only.
// The text viewer comes after the listed ones unless one of them holds bytes: a picture's text means nothing.

import type { TableItem } from "@earendil-works/pi-roam/v1";
import type { FileViewer } from "./contract.web.ts";
import { extensionOf } from "./file-type.ts";

/** The registered viewers (the registry's value) listing file `name`'s extension, in plugin order. */
export function listedViewers(
	name: string,
	registered: ReadonlyMap<string, TableItem<FileViewer>> | undefined,
): readonly FileViewer[] {
	const extension = extensionOf(name);
	if (extension === undefined || registered === undefined) return [];
	const listed: FileViewer[] = [];
	for (const { value } of registered.values()) if (value.extensions.includes(extension)) listed.push(value);
	return listed;
}

/** The viewers file `name` shows by, in tab order (see the file's head), `text` the text viewer. */
export function viewersOf(
	name: string,
	registered: ReadonlyMap<string, TableItem<FileViewer>> | undefined,
	text: FileViewer,
): readonly FileViewer[] {
	const listed = listedViewers(name, registered);
	return listed.some((viewer) => viewer.holds === "bytes") ? listed : [...listed, text];
}
