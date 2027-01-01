// What the contract files of each released Pi Roam declare on today's base (`releasedDeclarations`): an old plugin is
// built with its own release's files (`src/plugin-sources/contract-package.ts`), whose imports of the base's modules are
// today's. Private ones are there too, those no contract file exports but an exported function reaches: an old plugin's
// copy of that function asks for them for good. It loads them in this process, each release's files importing each
// other; so it runs in a process of its own.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import type { Contract } from "@earendil-works/chord";
import { contractData } from "../../../../packages/chord/src/contracts/internal.ts";

/** A contract or registry one release's files declare: where, and what it asks the running Pi for. */
export type ReleasedDeclaration = {
	readonly at: string;
	/** Whether a contract file exports it, by a name plugins import. */
	readonly exported: boolean;
	readonly kind: "contract" | "interface" | "registry";
	readonly name: string;
	readonly version: number;
	/** A registry has none. */
	readonly fingerprint: string | undefined;
};

/** The folder of the releases' packed contract files. */
const RELEASED = new URL("../../released/", import.meta.url);

/** An import of a built-in plugin's contract: its facet, its plugin. */
const CONTRACT = /^@earendil-works\/pi-roam\/v1\/(?:(server|worker|web)\/)?([a-z0-9-]+)$/;

/** The releases whose contract files are kept, oldest first. */
export const RELEASES: readonly string[] = readdirSync(RELEASED)
	.flatMap((file) => /^(\d.*)\.json\.gz$/.exec(file)?.[1] ?? [])
	.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));

/** See the file's head. */
export async function releasedDeclarations(release: string): Promise<readonly ReleasedDeclaration[]> {
	const dir = await mkdtemp(join(tmpdir(), `released-${release}-`));
	const files = JSON.parse(
		gunzipSync(readFileSync(new URL(`${release}.json.gz`, RELEASED))).toString("utf8"),
	) as Readonly<Record<string, string>>;
	for (const [path, text] of Object.entries(files)) {
		mkdirSync(dirname(join(dir, path)), { recursive: true });
		writeFileSync(join(dir, path), text);
	}
	resolveIn(dir, files);
	const found = new Map<string, ReleasedDeclaration>();
	for (const path of Object.keys(files)
		.filter((file) => file.endsWith(".js"))
		.sort()) {
		const exported = /\/contract(?:\.\w+)?\.js$/.test(path);
		// The modules are found, not known: each imported by its path.
		for (const [name, value] of Object.entries(await import(pathToFileURL(join(dir, path)).href))) {
			const declared = declarationOf(value);
			if (declared === undefined) continue;
			const key = `${declared.name} ${declared.version} ${declared.fingerprint}`;
			if (exported || !found.has(key)) found.set(key, { ...declared, exported, at: `${release} ${path} ${name}` });
		}
	}
	return [...found.values()];
}

/** What `value` declares; `undefined` for everything that is no contract or registry. */
function declarationOf(value: unknown): Omit<ReleasedDeclaration, "at" | "exported"> | undefined {
	// An export of any type: looked at, as at a trust boundary.
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	if ("kind" in value && value.kind === "registry" && "name" in value && "version" in value)
		return { kind: "registry", name: String(value.name), version: Number(value.version), fingerprint: undefined };
	try {
		const { name, versions } = contractData(("contract" in value ? value.contract : value) as Contract);
		const { version, fingerprint } = versions.at(-1)!;
		const kind = "kind" in value && value.kind === "interface" ? "interface" : "contract";
		return { kind, name, version, fingerprint };
	} catch {
		// Chord knows its own, and throws for anything else.
		return undefined;
	}
}

/** Makes the files of a release in `dir` import each other, and everything else as this checkout does. */
function resolveIn(dir: string, files: Readonly<Record<string, string>>): void {
	const within = pathToFileURL(`${dir}/`).href;
	registerHooks({
		resolve: (specifier, context, next) => {
			if (context.parentURL?.startsWith(within) !== true || specifier.startsWith("."))
				return next(specifier, context);
			const [, facet, plugin] = CONTRACT.exec(specifier) ?? [];
			const path = `dist/plugins/${plugin}/contract${facet === undefined ? "" : `.${facet}`}.js`;
			if (path in files) return { url: pathToFileURL(join(dir, path)).href, shortCircuit: true };
			return next(specifier, { ...context, parentURL: import.meta.url });
		},
	});
}

/** The path of a release's packed files. */
export function releasedFile(release: string): string {
	return fileURLToPath(new URL(`${release}.json.gz`, RELEASED));
}
