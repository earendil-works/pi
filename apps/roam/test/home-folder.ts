// A real folder in a test server's home (This device's), for page and browser cases whose locations and projects name
// a folder: a write places it on its machine, so it must be there (a folder only named would be refused).

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { TestServer } from "@earendil-works/pi-roam/v1/testing";

/** Folder `name` (names split by `/`) in `server`'s home, made if missing: its full path. */
export async function homeFolder(server: Pick<TestServer, "home">, name: string): Promise<string> {
	const folder = join(server.home, ...name.split("/"));
	await mkdir(folder, { recursive: true });
	return folder;
}
