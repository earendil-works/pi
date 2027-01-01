// What every name of a Pi Roam's contract files and base modules stands for, a line each (`releasedNames`): a contract (a
// kind's and an interface's too) by its wire name, version and fingerprint, a registry by its name and version, a schema
// and a group of schemas by a fingerprint, and `code` for everything else. Deep: a contract's fingerprint holds every
// schema in it, so one that changes beneath an older version moves it. Each release's is kept
// (`test/released-names/<release>.json`), and `test/released-contracts.test.ts` asks today's Pi Roam for all of it.

import { createHash } from "node:crypto";
import { existsSync, readdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

/** What every name stands for, by subpath of Pi Roam's package and name; `code` for what declares nothing. */
export type ReleasedNames = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** Where a release's files are: a checkout's `apps/roam` (run as source) or an installed package (compiled beside it). */
export type ReleaseFiles = { readonly dir: string; readonly compiled: boolean };

/** The modules plugins import, by subpath, and their files without an extension. */
const BASE: Readonly<Record<string, string>> = {
	"./v1": "src/api/v1/index",
	"./v1/server": "src/api/v1/server",
	"./v1/worker": "src/api/v1/worker",
	"./v1/web": "src/api/v1/web",
	"./v1/web/kit": "src/api/v1/web-kit",
};

/** The contract files of a built-in plugin, by the subpath's prefix. */
const CONTRACT_FILES: Readonly<Record<string, string>> = {
	"./v1/": "contract",
	"./v1/server/": "contract.server",
	"./v1/worker/": "contract.worker",
	"./v1/web/": "contract.web",
};

/** What of the release's own Chord and API reads its declarations. */
type Reader = {
	contractData(value: unknown): { name: string; versions: readonly { version: number; fingerprint: string }[] };
	remote(name: string, declaration: object): { readonly fingerprint: string };
	plugin(name: string): { thing(short: string, declaration: unknown): { readonly contract: unknown } };
};

/** The functions whose answer plugins declare a kind or a stored value of their own with: what they answer is theirs. */
const MAKERS: Readonly<Record<string, (make: (...args: unknown[]) => unknown, read: Reader) => unknown>> = {
	"./v1/harness toolSwitches": (make, { plugin }) => plugin("acme.dice").thing("tools", make(["roll"], "Dice tools")),
	"./v1/harness switchesValue": (make) => make(["roll"]),
};

/** See the file's head. */
export async function releasedNames(from: ReleaseFiles): Promise<ReleasedNames> {
	const dir = realpathSync(from.dir);
	const read = await readerOf(from, dir);
	const modules: [string, string][] = Object.entries(BASE);
	for (const plugin of readdirSync(join(dir, "plugins")).sort())
		for (const [prefix, name] of Object.entries(CONTRACT_FILES))
			if (existsSync(join(dir, "plugins", plugin, `${name}.ts`)))
				modules.push([`${prefix}${plugin}`, `plugins/${plugin}/${name}`]);
	const all: Record<string, Record<string, string>> = {};
	for (const [subpath, file] of modules) {
		const names: Record<string, string> = {};
		const exported = (await import(codeOf(from, dir, file))) as Readonly<Record<string, unknown>>;
		for (const name of Object.keys(exported).sort()) {
			const made = MAKERS[`${subpath} ${name}`]?.(exported[name] as never, read);
			names[name] = lineOf(made ?? exported[name], read) ?? "code";
		}
		if (Object.keys(names).length > 0) all[subpath] = names;
	}
	return all;
}

/** What exported `value` declares; `undefined` for code and plain constants. */
function lineOf(value: unknown, read: Reader): string | undefined {
	// An export of any type: looked at, as at a trust boundary.
	if (typeof value !== "object" || value === null) return undefined;
	const contract = contractOf("contract" in value ? value.contract : value, read);
	// What plugins' own kinds implement is no contract they call: it may not be kept beside a newer one alone.
	if (contract !== undefined)
		return "kind" in value && value.kind === "interface" ? `interface ${contract}` : contract;
	if ("kind" in value && value.kind === "registry" && "name" in value && "version" in value)
		return `registry ${value.name} v${value.version}`;
	if (isSchema(value)) return `schema ${schemaFingerprint(value, read)}`;
	const group = groupOf(value, read);
	return group?.schemas === true ? `schemas ${hashed(JSON.stringify(group.value))}` : undefined;
}

/** A group of schemas (a kind's fields, an object's methods): each schema as its fingerprint; `undefined` for code. */
function groupOf(
	value: unknown,
	read: Reader,
	above: readonly object[] = [],
): { readonly value: unknown; readonly schemas: boolean } | undefined {
	if (typeof value === "function" || typeof value === "symbol") return undefined;
	if (typeof value !== "object" || value === null) return { value, schemas: false };
	if (isSchema(value)) return { value: schemaFingerprint(value, read), schemas: true };
	// A value holding itself is no declaration (a React context).
	if (above.includes(value)) return undefined;
	let schemas = false;
	const all: [string, unknown][] = [];
	for (const [key, at] of Object.entries(value)) {
		const inner = groupOf(at, read, [...above, value]);
		if (inner === undefined) return undefined;
		schemas ||= inner.schemas;
		all.push([key, inner.value]);
	}
	return { value: all, schemas };
}

function hashed(text: string): string {
	return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** Contract `value` by its wire name, newest version and fingerprint; `undefined` for anything else. */
function contractOf(value: unknown, { contractData }: Reader): string | undefined {
	if ((typeof value !== "object" && typeof value !== "function") || value === null) return undefined;
	try {
		const { name, versions } = contractData(value);
		const { version, fingerprint } = versions.at(-1)!;
		return `contract ${name} v${version} ${fingerprint}`;
	} catch {
		// Chord knows its own, and throws for anything else.
		return undefined;
	}
}

/** Whether `value` is a schema: JSON Schema as pi-schema's builders write it. */
function isSchema(value: object): boolean {
	if (Array.isArray(value)) return false;
	const at = value as { readonly type?: unknown; readonly anyOf?: unknown; readonly enum?: unknown };
	return typeof at.type === "string" || Array.isArray(at.anyOf) || Array.isArray(at.enum) || "const" in value;
}

/**
 * A schema's fingerprint as Chord makes a contract's or a table's of it: what its texts say is no part of it. One no
 * contract takes (a member mark such as `listOf`) by its text.
 */
function schemaFingerprint(schema: object, { remote }: Reader): string {
	try {
		const state = { value: schema };
		return remote("names.schema", { version: 1, params: {}, hostAddress: () => undefined, state }).fingerprint;
	} catch {
		return hashed(JSON.stringify(schema));
	}
}

/** The module of `file` (without its extension) in the release, as its processes load it. */
function codeOf({ compiled }: ReleaseFiles, dir: string, file: string): string {
	return pathToFileURL(compiled ? join(dir, "dist", `${file}.js`) : join(dir, `${file}.ts`)).href;
}

/** The release's own Chord, found from its folder as Node finds it, and its `plugin`. */
async function readerOf(from: ReleaseFiles, dir: string): Promise<Reader> {
	let at = dir;
	while (!existsSync(join(at, "node_modules/@earendil-works/chord/package.json"))) {
		if (at === dirname(at)) throw new Error(`${dir}: no Chord is installed for it`);
		at = dirname(at);
	}
	const chord = realpathSync(join(at, "node_modules/@earendil-works/chord"));
	const load = (path: string) =>
		import(pathToFileURL(join(chord, from.compiled ? `dist/${path}.js` : `src/${path}.ts`)).href);
	const [{ contractData }, { remote }, { plugin }] = await Promise.all([
		load("contracts/internal"),
		load("index"),
		import(codeOf(from, dir, BASE["./v1"]!)),
	]);
	return { contractData, remote, plugin };
}
