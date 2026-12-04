// A copy of this checkout's p4 (`apps/p4` without `dist`), or of p3 (`apps/p3`, the runner and apply benches' other
// side), that a test or a bench edits, base files included, and runs as `p4 server` (`p3 server`; testing.md rule 12):
// `<root>/apps/<app>` with `<root>/node_modules` a directory of links, `@earendil-works/<app>` to the copy and every
// other entry to the repository's (linking the whole scope would resolve the app to the checkout, and an edit of the
// copy would change nothing that runs). Removed by `remove`.

import { cp, mkdir, mkdtemp, readdir, realpath, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** A copy of an app: its `apps/<app>`, and Node's arguments that run its command from source. */
export type CopiedApp = {
	/** The copy's `apps/<app>`. */
	readonly app: string;
	/** Node's arguments that run the copy's command (with `launch` of `support.ts`). */
	readonly command: readonly string[];
	/** Removes the copy. */
	remove(): Promise<void>;
};

/** This checkout's `apps`. */
const APPS = fileURLToPath(new URL("../..", import.meta.url));

/** The repository's `node_modules`. */
const MODULES = fileURLToPath(new URL("../../../node_modules/", import.meta.url));

/** Copies the app `name` into a new temporary directory, with its package links. */
export async function copyApp(name: "p4" | "p3"): Promise<CopiedApp> {
	const root = await realpath(await mkdtemp(join(tmpdir(), `${name}-copy-`)));
	try {
		const app = join(root, "apps", name);
		const source = join(APPS, name);
		// Its release build (`dist`) stays behind: the copy runs from source.
		const dist = resolve(source, "dist");
		await cp(source, app, { recursive: true, filter: (path) => resolve(path) !== dist });
		const modules = join(root, "node_modules");
		const scope = join(modules, "@earendil-works");
		await mkdir(scope, { recursive: true });
		for (const entry of await readdir(MODULES)) {
			if (entry !== "@earendil-works") await symlink(join(MODULES, entry), join(modules, entry));
		}
		for (const entry of await readdir(join(MODULES, "@earendil-works"))) {
			const target = entry === name ? app : await realpath(join(MODULES, "@earendil-works", entry));
			await symlink(target, join(scope, entry));
		}
		await cp(join(APPS, "..", "package.json"), join(root, "package.json"));
		return {
			app,
			command: ["--conditions=source", "--disable-warning=ExperimentalWarning", join(app, "src", "bin.ts")],
			remove: () => rm(root, { recursive: true, force: true }),
		};
	} catch (error) {
		await rm(root, { recursive: true, force: true });
		throw error;
	}
}
