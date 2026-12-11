// The contents report of a packaged Pi.app and its diff against an earlier one (ERNDL-1089): what a build holds, file
// by file, checked against the release's rules, and what changed since the nightly before it.
//
//   node scripts/contents.ts report <Pi.app> <out> [--dmg <Pi.dmg>] [--zip <Pi.zip>] [--budget <file>] [--lock <file>]
//   node scripts/contents.ts diff <previous out> <out>
//
// `report` writes into <out>, which must not exist:
//   files.tsv      every file and link: path, kind, component, package, size, mode, sha256 (a link: its target)
//   packages.tsv   every package of the payload's node_modules: folder, name, version, whether the checkout's
//                  package-lock.json holds that version ("workspace" for @earendil-works, built from the checkout),
//                  files, bytes
//   native.tsv     every native file (Mach-O, ELF, PE) and Mach-O architecture: the sha256 of its code outside the code
//                  signature, and its signature (identifier, team, authority, flags, entitlements, timestamp)
//   report.json    the build (runtime/build.json), the app's team, the totals and each component's, failures, notices
//   summary.md     all of it for people
// It fails (exit 1, after writing everything) on native code that no list pins (the app's executable,
// scripts/payload-code.txt, the files of scripts/pi-env-daemons.txt and scripts/sparkle-files.txt) or that lipo cannot
// read, and on a component over its budget (scripts/payload-budget.txt). sign-app.sh refuses unlisted Mach-O files in
// the payload already; ELF and PE files anywhere, and Mach-O files outside the payload and Sparkle, only this sees. It
// notes the third-party packages at versions the lock does not hold: release:p4:local installs p4's tarball without a
// lock, so npm resolves them on the day of the build.
//
// `diff` writes <out>/diff.md and warns (exit 0) on what a person should look at, native code first: the app's team
// changing; native code or wasm added or removed, signed otherwise, or changed in a third-party package at the same
// version; packages added, removed, at another major version, or newly off the lock; a component changed by more than
// 1 MB and 10 %, or by more than 500 files; the file count by more than 5 %. It reads the earlier report as input from
// another run and refuses one not of the shape `report` writes.
//
// Text taken from the app (link targets, versions, build.json, codesign's output) is kept on one line: it goes into
// TSV cells and GitHub's workflow commands (`::error::`, `::notice::`, `::warning::`), which these print.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, readlink, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** What a file is: native code and wasm by their first bytes, the rest by name. */
type Kind =
	| "mach-o"
	| "elf"
	| "pe"
	| "wasm"
	| "link"
	| "js"
	| "map"
	| "d.ts"
	| "ts"
	| "json"
	| "doc"
	| "css"
	| "font"
	| "image"
	| "other";

type NativeFormat = "mach-o" | "elf" | "pe";

/** The parts of the app that budgets and diffs count apart. */
const COMPONENTS = ["app", "sparkle", "runtime", "node", "daemons", "p4", "earendil", "third-party"] as const;

type Component = (typeof COMPONENTS)[number];

/** A file or a link of the app: a row of files.tsv. */
type Entry = {
	readonly path: string;
	readonly kind: Kind;
	readonly component: Component;
	/** Its package's folder in the payload's node_modules, or "-". */
	readonly package: string;
	readonly size: number;
	readonly mode: string;
	/** Its sha256, or a link's target. */
	readonly sha256: string;
};

/** Whether the lock holds a package's version; workspace packages come from the checkout, not the registry. */
type Locked = "yes" | "no" | "workspace";

/** A package of the payload's node_modules: a row of packages.tsv. */
type Package = {
	readonly folder: string;
	readonly name: string;
	readonly version: string;
	readonly locked: Locked;
	readonly files: number;
	readonly bytes: number;
};

/** A native file, one row per Mach-O architecture (ELF and PE: one row, arch "-"): a row of native.tsv. */
type NativeCode = {
	readonly path: string;
	readonly format: NativeFormat;
	readonly arch: string;
	/** The sha256 of its code outside the code signature: equal across signatures of the same build. */
	readonly code: string;
	readonly identifier: string;
	readonly team: string;
	readonly authority: string;
	readonly flags: string;
	/** `key=<JSON value>` per entitlement in key order, comma-separated; "-" for none. */
	readonly entitlements: string;
	readonly timestamp: string;
};

type Totals = { readonly bytes: number; readonly files: number };

/** runtime/build.json's fields, "-" for each it lacks. */
type Build = { readonly commit: string; readonly committedAt: string; readonly node: string };

/** report.json: the small, structured part of a report. */
type Report = {
	readonly format: typeof FORMAT;
	readonly build: Build;
	/** The app's Team ID, "not set" (ad hoc) or "-" (unsigned). */
	readonly team: string;
	readonly dmgBytes: number | null;
	readonly zipBytes: number | null;
	readonly total: Totals;
	readonly components: Readonly<Record<Component, Totals>>;
	readonly failures: readonly string[];
	readonly notices: readonly string[];
};

/** The version of the report's files: a diff refuses another, so an old nightly's report is never misread. */
const FORMAT = 2;

const FILE_COLUMNS = ["path", "kind", "component", "package", "size", "mode", "sha256"] as const;

const PACKAGE_COLUMNS = ["folder", "name", "version", "locked", "files", "bytes"] as const;

const NATIVE_COLUMNS = [
	"path",
	"format",
	"arch",
	"code",
	"identifier",
	"team",
	"authority",
	"flags",
	"entitlements",
	"timestamp",
] as const;

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

const RUNTIME = "Contents/Resources/runtime/";

const NODE_MODULES = `${RUNTIME}p4/node_modules/`;

const PI_ENV = `${NODE_MODULES}@earendil-works/pi-env/`;

const SPARKLE = "Contents/Frameworks/Sparkle.framework/";

/** What `report` reads besides the app: the DMG and zip it shipped in, the budgets and the checkout's lock. */
type ReportOptions = { readonly dmg?: string; readonly zip?: string; readonly budget: string; readonly lock: string };

/** Writes the report of the app at `app` into `out` and answers the exit code: 1 when a rule failed. */
async function report(app: string, out: string, options: ReportOptions): Promise<number> {
	if (existsSync(out)) throw new Error(`${out} exists`);
	const budgets = await budgetsOf(options.budget);
	const locked = await lockedVersions(options.lock);
	const pinned = await pinnedNatives();
	const failures: string[] = [];
	const entries: Entry[] = [];
	const natives: NativeCode[] = [];
	for (const path of await walk(app)) {
		// MANIFEST's lines and payload-code.sh refuse such paths too; a cell cannot hold them.
		// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it looks for.
		if (/[\x00-\x1f]/.test(path)) {
			failures.push(`a path holds a control character: ${JSON.stringify(path)}`);
			continue;
		}
		const full = join(app, path);
		const info = await lstat(full);
		const component = componentOf(path);
		const mode = (info.mode & 0o7777).toString(8);
		if (info.isSymbolicLink()) {
			const target = oneLine(await readlink(full));
			entries.push({ path, kind: "link", component, package: "-", size: 0, mode, sha256: target });
			continue;
		}
		if (!info.isFile()) throw new Error(`${path} is neither a file, a folder nor a link`);
		const bytes = await readFile(full);
		const kind = kindOf(path, bytes);
		entries.push({
			path,
			kind,
			component,
			package: packageOf(path),
			size: bytes.length,
			mode,
			sha256: sha256(bytes),
		});
		if (kind === "mach-o" || kind === "elf" || kind === "pe") {
			natives.push(...nativeOf(path, full, kind, bytes, failures));
			if (!pinned.has(path)) failures.push(`${path} is native code (${kind}) that no list pins`);
		}
	}
	const total = totalsOf(entries);
	const components = componentTotals(entries);
	failures.push(...overBudget(budgets, components, total));
	const packages = await packagesOf(app, entries, locked);
	const drift = packages.filter(({ locked: state }) => state === "no");
	const notices =
		drift.length === 0
			? []
			: [`${drift.length} third-party packages are at versions ${basename(options.lock)} does not hold`];
	const result: Report = {
		format: FORMAT,
		build: await buildOf(app, entries),
		team: natives.find(({ path }) => path === "Contents/MacOS/Pi")?.team ?? "-",
		dmgBytes: options.dmg === undefined ? null : (await stat(options.dmg)).size,
		zipBytes: options.zip === undefined ? null : (await stat(options.zip)).size,
		total,
		components,
		failures,
		notices,
	};
	await mkdir(out, { recursive: true });
	await writeFile(join(out, "files.tsv"), tsv(entries, FILE_COLUMNS));
	await writeFile(join(out, "packages.tsv"), tsv(packages, PACKAGE_COLUMNS));
	await writeFile(join(out, "native.tsv"), tsv(natives, NATIVE_COLUMNS));
	await writeFile(join(out, "report.json"), `${JSON.stringify(result, null, "\t")}\n`);
	await writeFile(join(out, "summary.md"), summary(result, entries, packages, natives, drift));
	for (const failure of failures) console.log(`::error title=Pi.app's contents::${failure}`);
	for (const notice of notices) console.log(`::notice title=Pi.app's contents::${notice} (summary.md lists them)`);
	console.log(`contents: ${total.files} files, ${mb(total.bytes)}; ${failures.length} failures`);
	return failures.length > 0 ? 1 : 0;
}

/** Every file and link under `root`, relative to it, never through a link, in byte order. */
async function walk(root: string): Promise<string[]> {
	const found: string[] = [];
	const visit = async (folder: string): Promise<void> => {
		for (const entry of await readdir(join(root, folder), { withFileTypes: true })) {
			const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
			if (entry.isDirectory()) await visit(path);
			else found.push(path);
		}
	};
	await visit("");
	return found.sort(byBytes);
}

function byBytes(a: string, b: string): number {
	return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

/** The paths in the app of the native code the release's lists pin. */
async function pinnedNatives(): Promise<Set<string>> {
	const pinned = new Set(["Contents/MacOS/Pi"]);
	for (const line of await listLines("payload-code.txt")) pinned.add(RUNTIME + line.split("\t")[0]);
	// `<sha256> <mode> <path>` for files; `folder …`, `link …` and `version …` lines name none.
	for (const [list, prefix] of [
		["pi-env-daemons.txt", PI_ENV],
		["sparkle-files.txt", "Contents/Frameworks/"],
	] as const) {
		for (const line of await listLines(list)) {
			const match = /^[0-9a-f]{64} \d+ (.+)$/.exec(line);
			if (match !== null) pinned.add(prefix + match[1]);
		}
	}
	return pinned;
}

/** A list of scripts/ without its comments and blank lines. */
async function listLines(name: string): Promise<string[]> {
	const text = await readFile(join(SCRIPTS, name), "utf8");
	return text.split("\n").filter((line) => line !== "" && !line.startsWith("#"));
}

function componentOf(path: string): Component {
	if (path.startsWith(SPARKLE)) return "sparkle";
	if (!path.startsWith(RUNTIME)) return "app";
	if (path.startsWith(`${RUNTIME}node/`)) return "node";
	if (path.startsWith(`${PI_ENV}bin/`)) return "daemons";
	if (!path.startsWith(NODE_MODULES)) return "runtime";
	const name = packageName(packageOf(path));
	if (name === "@earendil-works/p4") return "p4";
	return name.startsWith("@earendil-works/") ? "earendil" : "third-party";
}

/**
 * A package folder in node_modules: a name (with its scope), then any nested `node_modules/<name>`, followed by more
 * path. The longest such prefix of a path is its package.
 */
const PACKAGE_FOLDER = /^(?:@[^/]+\/)?[^/@][^/]*(?:\/node_modules\/(?:@[^/]+\/)?[^/@][^/]*)*(?=\/)/;

/** The folder of the package holding `path`, or "-": a file right in node_modules or in a scope's folder has none. */
function packageOf(path: string): string {
	if (!path.startsWith(NODE_MODULES)) return "-";
	return PACKAGE_FOLDER.exec(path.slice(NODE_MODULES.length))?.[0] ?? "-";
}

/** A package folder's name: its last one or two parts. */
function packageName(folder: string): string {
	return /(?:@[^/]+\/)?[^/]+$/.exec(folder)?.[0] ?? folder;
}

/** The first word of a thin Mach-O file, read big-endian: 32- and 64-bit, either byte order. */
const THIN_MAGICS = new Set([0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe]);

/** A universal file's first word: 32- and 64-bit headers. */
const FAT_MAGICS = new Set([0xcafebabe, 0xcafebabf]);

function kindOf(path: string, bytes: Buffer): Kind {
	const magic = bytes.length >= 8 ? bytes.readUInt32BE(0) : 0;
	if (THIN_MAGICS.has(magic)) return "mach-o";
	// Java's class files share the universal magic; their next word is a version (45 or more), a universal file's its
	// slice count.
	if (FAT_MAGICS.has(magic) && bytes.readUInt32BE(4) < 45) return "mach-o";
	if (magic === 0x7f454c46) return "elf";
	if (magic === 0x0061736d) return "wasm";
	if (isPe(bytes)) return "pe";
	const name = basename(path).toLowerCase();
	if (/\.(?:js|mjs|cjs|jsx)$/.test(name)) return "js";
	if (name.endsWith(".map")) return "map";
	if (/\.d\.[mc]?ts$/.test(name)) return "d.ts";
	if (/\.(?:ts|tsx|mts|cts)$/.test(name)) return "ts";
	if (name.endsWith(".json")) return "json";
	if (/\.(?:md|markdown|txt|html)$/.test(name) || /^(?:readme|changelog|history|license|licence|notice)/.test(name)) {
		return "doc";
	}
	if (/\.(?:css|scss)$/.test(name)) return "css";
	if (/\.(?:woff2?|ttf|otf)$/.test(name)) return "font";
	if (/\.(?:png|jpe?g|gif|svg|icns|webp|car)$/.test(name)) return "image";
	return "other";
}

/** Whether the bytes are a PE file: `MZ`, and at the offset in its header, `PE\0\0`. */
function isPe(bytes: Buffer): boolean {
	if (bytes.length < 0x40 || bytes.toString("latin1", 0, 2) !== "MZ") return false;
	const header = bytes.readUInt32LE(0x3c);
	return header + 4 <= bytes.length && bytes.readUInt32BE(header) === 0x50450000;
}

/**
 * The rows of a native file. ELF and PE files are pinned by their bytes: one row, their sha256. A Mach-O file gets a
 * row per architecture, with the code outside its signature and the signature as codesign shows it; one lipo cannot
 * read is a failure.
 */
function nativeOf(path: string, full: string, format: NativeFormat, bytes: Buffer, failures: string[]): NativeCode[] {
	const none = { identifier: "-", team: "-", authority: "-", flags: "-", entitlements: "-", timestamp: "-" };
	const whole = [{ path, format, arch: "-", code: sha256(bytes), ...none }];
	if (format !== "mach-o") return whole;
	const slices = slicesOf(full, bytes);
	if (slices === undefined) {
		failures.push(`${path} is native code (mach-o) that lipo cannot read`);
		return whole;
	}
	return [...slices].map(([arch, slice]) => ({
		path,
		format,
		arch,
		code: codeOutsideSignature(slice),
		...signatureOf(full, arch),
	}));
}

/**
 * Each architecture of a Mach-O file with its bytes, as lipo names and extracts them (a thin file is its one slice),
 * in the file's order; undefined when lipo cannot read the file.
 */
function slicesOf(full: string, bytes: Buffer): Map<string, Buffer> | undefined {
	const archs = run("lipo", ["-archs", full])?.trim().split(/\s+/);
	if (archs === undefined) return undefined;
	if (THIN_MAGICS.has(bytes.readUInt32BE(0))) return new Map([[archs[0]!, bytes]]);
	const folder = mkdtempSync(join(tmpdir(), "contents-"));
	try {
		const slices = new Map<string, Buffer>();
		for (const arch of archs) {
			const output = join(folder, arch);
			if (run("lipo", [full, "-thin", arch, "-output", output]) === undefined) return undefined;
			slices.set(arch, readFileSync(output));
		}
		return slices;
	} finally {
		rmSync(folder, { recursive: true, force: true });
	}
}

/**
 * The sha256 of a 64-bit Mach-O slice before its code signature, with the three fields a signature changes zeroed (the
 * signature's size, __LINKEDIT's vmsize and filesize): equal for two signatures of one build, whoever signed, so a diff
 * tells new code from a new signature. A file signed where the other was not differs: signing adds a load command. Any
 * other slice, or one whose header it cannot follow, is hashed whole: a diff then says "new code", never "the same
 * code" wrongly.
 */
function codeOutsideSignature(slice: Buffer): string {
	if (slice.length < 32 || slice.readUInt32LE(0) !== 0xfeedfacf) return sha256(slice);
	const commands = slice.readUInt32LE(16);
	const header = Buffer.from(slice.subarray(0, 32 + slice.readUInt32LE(20)));
	let end = slice.length;
	for (let index = 0, at = 32; index < commands; index++) {
		if (at + 8 > header.length) return sha256(slice);
		const command = header.readUInt32LE(at);
		const size = header.readUInt32LE(at + 4);
		const signature = command === 0x1d; // LC_CODE_SIGNATURE
		const linkedit =
			command === 0x19 && header.toString("latin1", at + 8, at + 24).replace(/\0+$/, "") === "__LINKEDIT"; // LC_SEGMENT_64
		// Each command lies within the header and holds the fields read of it (a command under 8 bytes would also never
		// move the walk on); a header that breaks this is hashed whole.
		if (size < 8 || at + size > header.length || (signature && size < 16) || (linkedit && size < 72)) {
			return sha256(slice);
		}
		if (signature) {
			// Where the signature starts, and its size.
			end = header.readUInt32LE(at + 8);
			header.writeUInt32LE(0, at + 12);
		} else if (linkedit) {
			// The segment's vmsize and filesize.
			header.writeBigUInt64LE(0n, at + 32);
			header.writeBigUInt64LE(0n, at + 48);
		}
		at += size;
	}
	if (end < header.length || end > slice.length) return sha256(slice);
	return createHash("sha256").update(header).update(slice.subarray(header.length, end)).digest("hex");
}

/** One architecture's signature as codesign shows it; "-" for what it lacks, "unsigned" without one. */
function signatureOf(full: string, arch: string): Omit<NativeCode, "path" | "format" | "arch" | "code"> {
	const shown = spawnSync("codesign", ["-dvv", "--arch", arch, full], { encoding: "utf8" });
	if (shown.status !== 0) {
		return { identifier: "unsigned", team: "-", authority: "-", flags: "-", entitlements: "-", timestamp: "-" };
	}
	const details = shown.stderr;
	const value = (name: string): string => oneLine(new RegExp(`^${name}=(.*)$`, "m").exec(details)?.[1] ?? "-");
	return {
		identifier: value("Identifier"),
		team: value("TeamIdentifier"),
		authority: value("Authority"),
		flags: oneLine(/^CodeDirectory .*flags=[^(]*\(([^)]*)\)/m.exec(details)?.[1] ?? "-"),
		entitlements: entitlementsOf(full, arch),
		timestamp: value("Timestamp"),
	};
}

/** A signed architecture's entitlements with their values, in key order; "-" for none, "unreadable" if codesign fails. */
function entitlementsOf(full: string, arch: string): string {
	const xml = run("codesign", ["-d", "--entitlements", "-", "--xml", "--arch", arch, full]);
	if (xml === undefined) return "unreadable";
	if (xml.trim() === "") return "-";
	const values = parsed(run("plutil", ["-convert", "json", "-o", "-", "-"], xml) ?? "");
	if (typeof values !== "object" || values === null) return "unreadable";
	const keys = Object.keys(values).sort();
	const said = keys.map((key) => `${key}=${JSON.stringify(member(values, key))}`);
	return keys.length === 0 ? "-" : oneLine(said.join(","));
}

/** What a command printed, or undefined when it failed. */
function run(command: string, args: readonly string[], input?: string): string | undefined {
	const done = spawnSync(command, args, { encoding: "utf8", input });
	return done.status === 0 ? done.stdout : undefined;
}

/** A JSON text's value, or undefined when it is none: the app's files are input, never trusted to parse. */
function parsed(text: string): unknown {
	try {
		return JSON.parse(text.replace(/^\uFEFF/, ""));
	} catch {
		return undefined;
	}
}

/** A member of a value read from a file: undefined unless the value is an object holding it. */
function member(value: unknown, name: string): unknown {
	return typeof value === "object" && value !== null ? (value as Record<string, unknown>)[name] : undefined;
}

/** A string member of a value read from a file, on one line; "-" when it is no string. */
function field(value: unknown, name: string): string {
	const found = member(value, name);
	return typeof found === "string" && found !== "" ? oneLine(found) : "-";
}

/** Text on one line: control characters (tabs and line breaks among them) become spaces. */
function oneLine(text: string): string {
	// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it replaces.
	return text.replace(/[\x00-\x1f\x7f]/g, " ");
}

function totalsOf(entries: readonly Entry[]): Totals {
	return { bytes: entries.reduce((sum, { size }) => sum + size, 0), files: entries.length };
}

function componentTotals(entries: readonly Entry[]): Record<Component, Totals> {
	const totals = Object.fromEntries(COMPONENTS.map((name) => [name, { bytes: 0, files: 0 }])) as Record<
		Component,
		{ bytes: number; files: number }
	>;
	for (const { component, size } of entries) {
		totals[component].bytes += size;
		totals[component].files += 1;
	}
	return totals;
}

/** A budget: at most `bytes` and `files` (scripts/payload-budget.txt). */
type Budget = { readonly name: string; readonly bytes: number; readonly files: number };

/** The budgets of the file at `path`: one for each component and one for the total, none twice. */
async function budgetsOf(path: string): Promise<Budget[]> {
	const budgets: Budget[] = [];
	for (const line of (await readFile(path, "utf8")).split("\n")) {
		if (line === "" || line.startsWith("#")) continue;
		const match = /^(\S+)\s+(\d+(?:\.\d+)?)\s+(\d+)$/.exec(line);
		if (match === null || (match[1] !== "total" && !COMPONENTS.includes(match[1] as Component))) {
			throw new Error(`${path}: not a budget: ${line}`);
		}
		if (budgets.some(({ name }) => name === match[1])) throw new Error(`${path}: ${match[1]} has two budgets`);
		budgets.push({ name: match[1]!, bytes: Number(match[2]) * 1e6, files: Number(match[3]) });
	}
	const missing = [...COMPONENTS, "total"].filter((name) => !budgets.some((budget) => budget.name === name));
	if (missing.length > 0) throw new Error(`${path}: no budget for ${missing.join(", ")}`);
	return budgets;
}

/** The budgets the totals exceed, said. */
function overBudget(budgets: readonly Budget[], components: Record<Component, Totals>, total: Totals): string[] {
	const over: string[] = [];
	for (const budget of budgets) {
		const found = budget.name === "total" ? total : components[budget.name as Component];
		if (found.bytes > budget.bytes || found.files > budget.files) {
			over.push(
				`${budget.name} is ${mb(found.bytes)} in ${found.files} files, over its budget of ${mb(budget.bytes)} in ` +
					`${budget.files} files (scripts/payload-budget.txt: raise it in the change that means the growth)`,
			);
		}
	}
	return over;
}

/** Every version the lock at `path` holds of each package name. */
async function lockedVersions(path: string): Promise<Map<string, Set<string>>> {
	const entries = member(parsed(await readFile(path, "utf8")), "packages");
	if (typeof entries !== "object" || entries === null) throw new Error(`${path} is no package-lock.json`);
	const locked = new Map<string, Set<string>>();
	for (const [key, value] of Object.entries(entries)) {
		const at = key.lastIndexOf("node_modules/");
		const version = field(value, "version");
		if (at < 0 || version === "-") continue;
		const name = key.slice(at + "node_modules/".length);
		locked.set(name, (locked.get(name) ?? new Set()).add(version));
	}
	return locked;
}

/**
 * The packages of the payload's node_modules, with the version of their package.json (read only when the walk found
 * it as a file, never through a link) and whether the lock holds it.
 */
async function packagesOf(
	app: string,
	entries: readonly Entry[],
	locked: ReadonlyMap<string, ReadonlySet<string>>,
): Promise<Package[]> {
	const sizes = new Map<string, { files: number; bytes: number }>();
	for (const { package: folder, size } of entries) {
		if (folder === "-") continue;
		const found = sizes.get(folder) ?? { files: 0, bytes: 0 };
		found.files += 1;
		found.bytes += size;
		sizes.set(folder, found);
	}
	const files = new Set(entries.filter(({ kind }) => kind !== "link").map(({ path }) => path));
	const packages: Package[] = [];
	for (const [folder, { files: count, bytes }] of sizes) {
		const manifest = `${NODE_MODULES}${folder}/package.json`;
		const version = files.has(manifest) ? field(parsed(await readFile(join(app, manifest), "utf8")), "version") : "-";
		const name = packageName(folder);
		const state: Locked = name.startsWith("@earendil-works/")
			? "workspace"
			: locked.get(name)?.has(version)
				? "yes"
				: "no";
		packages.push({ folder, name, version, locked: state, files: count, bytes });
	}
	return packages.sort((a, b) => byBytes(a.folder, b.folder));
}

/** runtime/build.json's fields, read only when the walk found it as a file. */
async function buildOf(app: string, entries: readonly Entry[]): Promise<Build> {
	const path = `${RUNTIME}build.json`;
	const found = entries.some((entry) => entry.path === path && entry.kind !== "link");
	const value = found ? parsed(await readFile(join(app, path), "utf8")) : undefined;
	return { commit: field(value, "commit"), committedAt: field(value, "committedAt"), node: field(value, "node") };
}

function sha256(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}

/** A TSV file of the rows: every cell is one line already (a checked path, or text through `oneLine`). */
function tsv<Row extends Record<string, unknown>>(
	rows: readonly Row[],
	columns: readonly (keyof Row & string)[],
): string {
	const lines = [columns.join("\t"), ...rows.map((row) => columns.map((column) => String(row[column])).join("\t"))];
	return `${lines.join("\n")}\n`;
}

function mb(bytes: number): string {
	return `${(bytes / 1e6).toFixed(2)} MB`;
}

/** A change of size with its sign. */
function deltaMb(bytes: number): string {
	return `${bytes >= 0 ? "+" : "−"}${mb(Math.abs(bytes))}`;
}

/** A change of count with its sign. */
function delta(count: number): string {
	return count >= 0 ? `+${count}` : `−${-count}`;
}

/** summary.md: the report for people. */
function summary(
	result: Report,
	entries: readonly Entry[],
	packages: readonly Package[],
	natives: readonly NativeCode[],
	drift: readonly Package[],
): string {
	const lines = [`## Pi.app ${result.build.commit}`, ""];
	const sizes = [`${result.total.files} files`, `${mb(result.total.bytes)} uncompressed`];
	if (result.dmgBytes !== null) sizes.push(`Pi.dmg ${mb(result.dmgBytes)}`);
	if (result.zipBytes !== null) sizes.push(`Pi.zip ${mb(result.zipBytes)}`);
	lines.push(`${sizes.join(", ")}; signed by team ${result.team}; Node ${result.build.node}.`, "");
	if (result.failures.length > 0) {
		lines.push("**Failed:**", "", ...result.failures.map((failure) => `- ${failure}`), "");
	}
	if (result.notices.length > 0) lines.push(...result.notices.map((notice) => `Note: ${notice}.`), "");
	lines.push("| Component | Size | Files |", "| -- | --: | --: |");
	for (const name of COMPONENTS) {
		const { bytes, files } = result.components[name];
		lines.push(`| ${name} | ${mb(bytes)} | ${files} |`);
	}
	lines.push(`| total | ${mb(result.total.bytes)} | ${result.total.files} |`, "");
	lines.push(
		"Native code:",
		"",
		"| File | Arch | Code | Identifier | Team | Flags | Entitlements |",
		"| -- | -- | -- | -- | -- | -- | -- |",
	);
	for (const native of natives) {
		lines.push(
			`| ${shortPath(native.path)} | ${native.arch} | ${native.code.slice(0, 12)} | ${native.identifier} | ` +
				`${native.team} | ${native.flags} | ${native.entitlements} |`,
		);
	}
	const wasm = entries.filter(({ kind }) => kind === "wasm");
	const listed = wasm.map(({ path, size }) => `${shortPath(path)} (${mb(size)})`).join(", ");
	lines.push("", `WebAssembly: ${listed || "none"}.`, "");
	lines.push("Largest packages:", "", "| Package | Version | Size | Files |", "| -- | -- | --: | --: |");
	for (const { folder, version, bytes, files } of [...packages].sort((a, b) => b.bytes - a.bytes).slice(0, 20)) {
		lines.push(`| ${folder} | ${version} | ${mb(bytes)} | ${files} |`);
	}
	const kinds = new Map<Kind, Totals>();
	for (const { kind, size, package: folder } of entries) {
		if (folder === "-") continue;
		const found = kinds.get(kind) ?? { bytes: 0, files: 0 };
		kinds.set(kind, { bytes: found.bytes + size, files: found.files + 1 });
	}
	lines.push("", "node_modules by kind of file:", "", "| Kind | Size | Files |", "| -- | --: | --: |");
	for (const [kind, { bytes, files }] of [...kinds].sort((a, b) => b[1].bytes - a[1].bytes)) {
		lines.push(`| ${kind} | ${mb(bytes)} | ${files} |`);
	}
	if (drift.length > 0) {
		lines.push("", `<details><summary>${drift.length} packages at versions the lock does not hold</summary>`, "");
		lines.push(...drift.map(({ folder, version }) => `- ${folder} ${version}`), "", "</details>");
	}
	return `${lines.join("\n")}\n`;
}

/** A path of the app with the payload's long prefixes shortened. */
function shortPath(path: string): string {
	return path.replace(NODE_MODULES, "node_modules/").replace(RUNTIME, "runtime/");
}

/** Thresholds of the diff's warnings. */
const GROWTH_BYTES = 1e6;

const GROWTH_SHARE = 0.1;

const GROWTH_FILES = 500;

const FILE_COUNT_SHARE = 0.05;

/** A row read back from a TSV file of the columns `Columns`: a cell for each. */
type Row<Columns extends readonly string[]> = Readonly<Record<Columns[number], string>>;

type FileRow = Row<typeof FILE_COLUMNS>;

type PackageRow = Row<typeof PACKAGE_COLUMNS>;

type NativeRow = Row<typeof NATIVE_COLUMNS>;

/** A report as a diff reads it. */
type Loaded = {
	readonly report: Report;
	readonly files: ReadonlyMap<string, FileRow>;
	readonly packages: ReadonlyMap<string, PackageRow>;
	readonly natives: ReadonlyMap<string, NativeRow>;
};

/**
 * A diff's warning: rank 0 for native code, signatures and wasm, 1 for packages, 2 for sizes. They print in rank order:
 * GitHub shows only a step's first few annotations.
 */
type Warning = { readonly rank: 0 | 1 | 2; readonly text: string };

/** Writes `current`/diff.md, comparing the report in `previous` with the one in `current`, and prints its warnings. */
async function diff(previous: string, current: string): Promise<void> {
	const before = await load(previous);
	const after = await load(current);
	const warnings: Warning[] = [];
	const from = before.report.build.commit;
	const to = after.report.build.commit;
	const repository = process.env.GITHUB_REPOSITORY ?? "earendil-works/pi";
	const table = ["| | Before | Now | Change |", "| -- | --: | --: | --: |"];
	const row = (name: string, was: Totals, now: Totals): string =>
		`| ${name} | ${mb(was.bytes)}, ${was.files} files | ${mb(now.bytes)}, ${now.files} files | ` +
		`${deltaMb(now.bytes - was.bytes)}, ${delta(now.files - was.files)} files |`;
	for (const name of COMPONENTS) {
		const was = before.report.components[name];
		const now = after.report.components[name];
		table.push(row(name, was, now));
		const bytes = Math.abs(now.bytes - was.bytes);
		if (
			(bytes > GROWTH_BYTES && bytes > GROWTH_SHARE * was.bytes) ||
			Math.abs(now.files - was.files) > GROWTH_FILES
		) {
			const text = `${name} changed by ${deltaMb(now.bytes - was.bytes)} and ${delta(now.files - was.files)} files`;
			warnings.push({ rank: 2, text });
		}
	}
	table.push(row("total", before.report.total, after.report.total));
	for (const [name, was, now] of [
		["Pi.dmg", before.report.dmgBytes, after.report.dmgBytes],
		["Pi.zip", before.report.zipBytes, after.report.zipBytes],
	] as const) {
		if (was !== null && now !== null) table.push(`| ${name} | ${mb(was)} | ${mb(now)} | ${deltaMb(now - was)} |`);
	}
	const files = after.report.total.files - before.report.total.files;
	if (Math.abs(files) > FILE_COUNT_SHARE * before.report.total.files) {
		warnings.push({
			rank: 2,
			text: `the file count changed by ${delta(files)} (${before.report.total.files} before)`,
		});
	}
	const sections = [
		...nativeChanges(before, after, warnings),
		"",
		...packageChanges(before, after, warnings),
		"",
		...fileChanges(before, after, warnings),
	];
	const ordered = [...warnings].sort((a, b) => a.rank - b.rank).map(({ text }) => text);
	const text = [
		`## Changes since ${from.slice(0, 9)}`,
		"",
		`[${from.slice(0, 9)}...${to.slice(0, 9)}](https://github.com/${repository}/compare/${from}...${to})`,
		"",
		...(ordered.length > 0
			? ["**Look at:**", "", ...ordered.map((warning) => `- ${warning}`)]
			: ["Nothing to look at."]),
		"",
		...table,
		"",
		...sections,
	];
	await writeFile(join(current, "diff.md"), `${text.join("\n")}\n`);
	for (const warning of ordered) console.log(`::warning title=Pi.app changed since ${from.slice(0, 9)}::${warning}`);
	console.log(`contents: diff against ${from.slice(0, 9)}: ${ordered.length} warnings`);
}

/** A report folder's files, refused unless each has the shape `report` writes. */
async function load(folder: string): Promise<Loaded> {
	return {
		report: reportOf(parsed(await readFile(join(folder, "report.json"), "utf8")), folder),
		files: await rows(join(folder, "files.tsv"), FILE_COLUMNS, ["size"], (row) => row.path),
		packages: await rows(join(folder, "packages.tsv"), PACKAGE_COLUMNS, ["files", "bytes"], (row) => row.folder),
		natives: await rows(join(folder, "native.tsv"), NATIVE_COLUMNS, [], (row) => `${row.path}\t${row.arch}`),
	};
}

/** report.json's value with the fields a diff reads, each of its type; text on one line. */
function reportOf(value: unknown, folder: string): Report {
	const refuse = (why: string): never => {
		throw new Error(`${folder}/report.json ${why}`);
	};
	if (member(value, "format") !== FORMAT) return refuse(`is not a report of format ${FORMAT}`);
	const count = (found: unknown, name: string): number =>
		typeof found === "number" && Number.isSafeInteger(found) && found >= 0 ? found : refuse(`has no count ${name}`);
	const totals = (found: unknown, name: string): Totals => ({
		bytes: count(member(found, "bytes"), `${name}.bytes`),
		files: count(member(found, "files"), `${name}.files`),
	});
	const optional = (name: string): number | null => {
		const found = member(value, name);
		return found === null ? null : count(found, name);
	};
	const build = member(value, "build");
	const components = member(value, "components");
	return {
		format: FORMAT,
		build: { commit: field(build, "commit"), committedAt: field(build, "committedAt"), node: field(build, "node") },
		team: field(value, "team"),
		dmgBytes: optional("dmgBytes"),
		zipBytes: optional("zipBytes"),
		total: totals(member(value, "total"), "total"),
		components: Object.fromEntries(
			COMPONENTS.map((name) => [name, totals(member(components, name), name)]),
		) as Record<Component, Totals>,
		failures: [],
		notices: [],
	};
}

/**
 * A TSV file's rows by the key `keyOf` gives, refused unless its header is `columns`, each line has a cell for each,
 * the `counts` columns hold counts and no key comes twice.
 */
async function rows<Columns extends readonly string[]>(
	path: string,
	columns: Columns,
	counts: readonly Columns[number][],
	keyOf: (row: Row<Columns>) => string,
): Promise<Map<string, Row<Columns>>> {
	const [header, ...lines] = (await readFile(path, "utf8")).split("\n").filter((line) => line !== "");
	if (header !== columns.join("\t")) throw new Error(`${path} has not the columns ${columns.join(", ")}`);
	const found = new Map<string, Row<Columns>>();
	for (const [index, line] of lines.entries()) {
		const cells = line.split("\t");
		if (cells.length !== columns.length) throw new Error(`${path}: line ${index + 2} is not a row of it`);
		// A cell for each column: the check above.
		const row = Object.fromEntries(columns.map((column, at) => [column, cells[at]])) as Row<Columns>;
		if (counts.some((column) => !/^\d+$/.test(row[column]))) {
			throw new Error(`${path}: line ${index + 2} is not a row of it`);
		}
		const key = keyOf(row);
		if (found.has(key)) throw new Error(`${path}: line ${index + 2} repeats a row`);
		found.set(key, row);
	}
	return found;
}

/** Whether a Team ID is one: an app signed ad hoc or not at all has none. */
function isTeam(team: string): boolean {
	return /^[A-Z0-9]{10}$/.test(team);
}

function nativeChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const lines: string[] = [];
	const was = before.report.team;
	const now = after.report.team;
	if (isTeam(was) && isTeam(now) && was !== now) {
		warnings.push({ rank: 0, text: `the app's team changed: ${was} → ${now}` });
	}
	// Signatures compare within one team: a release against an ad hoc build, or across a change of team, differs in
	// each file.
	const sameTeam = was === now;
	for (const [key, row] of after.natives) {
		const old = before.natives.get(key);
		const name = `${shortPath(row.path)} (${row.arch})`;
		if (old === undefined) {
			lines.push(`- added ${name}`);
			warnings.push({ rank: 0, text: `native code added: ${name}` });
			continue;
		}
		const changed = (["identifier", "team", "authority", "flags", "entitlements"] as const).filter(
			(column) => old[column] !== row[column],
		);
		if (sameTeam && changed.length > 0) {
			const said = changed.map((column) => `${column} ${old[column]} → ${row[column]}`).join("; ");
			lines.push(`- ${name}: signature changed: ${said}`);
			warnings.push({ rank: 0, text: `${name}'s signature changed: ${said}` });
		}
		const same = old.code === row.code;
		lines.push(`- ${name}: ${same ? "the same code" : "new code"}`);
		if (!same && sameVersion(before, after, row.path)) {
			warnings.push({ rank: 0, text: `native code changed in a package at the same version: ${name}` });
		}
	}
	for (const [key, row] of before.natives) {
		if (after.natives.has(key)) continue;
		lines.push(`- removed ${shortPath(row.path)} (${row.arch})`);
		warnings.push({ rank: 0, text: `native code removed: ${shortPath(row.path)} (${row.arch})` });
	}
	return ["Native code (its bytes outside the signature):", "", ...lines];
}

/** Whether the file at `path` belongs to a third-party package at the same version in both reports. */
function sameVersion(before: Loaded, after: Loaded, path: string): boolean {
	const now = after.files.get(path);
	if (now === undefined || now.component !== "third-party" || now.package === "-") return false;
	const version = after.packages.get(now.package)?.version;
	return version !== undefined && version !== "-" && before.packages.get(now.package)?.version === version;
}

/** At most `limit` names of a list, and how many more. */
function firstNames(names: readonly string[], limit = 8): string {
	return names.length <= limit
		? names.join(", ")
		: `${names.slice(0, limit).join(", ")} and ${names.length - limit} more`;
}

function packageChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const lines: string[] = [];
	const added: string[] = [];
	const removed: string[] = [];
	const majors: string[] = [];
	const drifted: string[] = [];
	for (const [folder, now] of after.packages) {
		const was = before.packages.get(folder);
		if (now.locked === "no" && was?.locked !== "no") drifted.push(`${folder} ${now.version}`);
		if (was === undefined) {
			lines.push(`- added ${folder} ${now.version} (${mb(Number(now.bytes))}, ${now.files} files)`);
			added.push(`${folder} ${now.version}`);
		} else if (was.version !== now.version) {
			const major = was.version.split(".")[0] !== now.version.split(".")[0];
			lines.push(`- ${folder} ${was.version} → ${now.version}${major ? " (major)" : ""}`);
			if (major) majors.push(`${folder} ${was.version} → ${now.version}`);
		}
	}
	for (const [folder, was] of before.packages) {
		if (after.packages.has(folder)) continue;
		lines.push(`- removed ${folder} ${was.version} (${mb(Number(was.bytes))}, ${was.files} files)`);
		removed.push(`${folder} ${was.version}`);
	}
	for (const [list, said] of [
		[added, "added"],
		[removed, "removed"],
		[majors, "at another major version"],
		[drifted, "newly at versions the lock does not hold"],
	] as const) {
		if (list.length > 0) warnings.push({ rank: 1, text: `${list.length} packages ${said}: ${firstNames(list)}` });
	}
	return ["Packages:", "", ...(lines.length > 0 ? lines : ["- no package added, removed or at another version"])];
}

function fileChanges(before: Loaded, after: Loaded, warnings: Warning[]): string[] {
	const added = [...after.files.values()].filter(({ path }) => !before.files.has(path));
	const removed = [...before.files.values()].filter(({ path }) => !after.files.has(path));
	const resigned = new Set([...after.files.keys()].filter((path) => signedAgain(before, after, path)));
	const changed = [...after.files.values()].filter(({ path, sha256: hash, mode }) => {
		const was = before.files.get(path);
		return was !== undefined && (was.sha256 !== hash || was.mode !== mode) && !resigned.has(path);
	});
	const wasm = (files: Loaded["files"]): Set<string> =>
		new Set([...files.values()].filter(({ kind }) => kind === "wasm").map(({ path }) => path));
	const wasmBefore = wasm(before.files);
	const wasmAfter = wasm(after.files);
	for (const path of wasmAfter) {
		if (!wasmBefore.has(path)) warnings.push({ rank: 0, text: `wasm added: ${shortPath(path)}` });
		else if (before.files.get(path)!.sha256 !== after.files.get(path)!.sha256 && sameVersion(before, after, path)) {
			warnings.push({ rank: 0, text: `wasm changed in a package at the same version: ${shortPath(path)}` });
		}
	}
	for (const path of wasmBefore) {
		if (!wasmAfter.has(path)) warnings.push({ rank: 0, text: `wasm removed: ${shortPath(path)}` });
	}
	return [
		`Files: ${added.length} added, ${removed.length} removed, ${changed.length} changed (content or mode); ` +
			`${resigned.size} native files only signed again.`,
		"",
		...grouped("Added", added),
		...grouped("Removed", removed),
		...grouped("Changed", changed),
	];
}

/**
 * Whether the native file at `path` was only signed again: other bytes, the same mode, the same architectures, each
 * with the same code. Each release signs anew, so this is no change to look at.
 */
function signedAgain(before: Loaded, after: Loaded, path: string): boolean {
	const was = before.files.get(path);
	const now = after.files.get(path)!;
	if (was === undefined || was.sha256 === now.sha256 || was.mode !== now.mode) return false;
	const slices = (natives: Loaded["natives"]): Map<string, string> =>
		new Map([...natives.values()].filter((row) => row.path === path).map((row) => [row.arch, row.code]));
	const old = slices(before.natives);
	const current = slices(after.natives);
	return current.size > 0 && current.size === old.size && [...current].every(([arch, code]) => old.get(arch) === code);
}

/** Files grouped by their package, or by their folder outside node_modules: the largest groups first. */
function grouped(title: string, files: readonly FileRow[]): string[] {
	if (files.length === 0) return [];
	const groups = new Map<string, Totals>();
	for (const { path, package: folder, size } of files) {
		const group = folder !== "-" ? `node_modules/${folder}` : shortPath(dirname(path));
		const found = groups.get(group) ?? { bytes: 0, files: 0 };
		groups.set(group, { bytes: found.bytes + Number(size), files: found.files + 1 });
	}
	const sorted = [...groups].sort((a, b) => b[1].bytes - a[1].bytes || b[1].files - a[1].files);
	const lines = [`<details><summary>${title}: ${files.length} files in ${groups.size} places</summary>`, ""];
	lines.push(
		...sorted.slice(0, 40).map(([group, { bytes, files: count }]) => `- ${group}: ${count} files, ${mb(bytes)}`),
	);
	if (sorted.length > 40) lines.push(`- and ${sorted.length - 40} more places`);
	return [...lines, "", "</details>", ""];
}

// Last, so every declaration above is initialized when a command runs.
const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		dmg: { type: "string" },
		zip: { type: "string" },
		budget: { type: "string", default: join(SCRIPTS, "payload-budget.txt") },
		lock: { type: "string", default: join(SCRIPTS, "..", "..", "..", "package-lock.json") },
	},
});
const [command, first, second] = positionals;
try {
	if (command === "report" && first !== undefined && second !== undefined && positionals.length === 3) {
		process.exitCode = await report(first, second, values);
	} else if (command === "diff" && first !== undefined && second !== undefined && positionals.length === 3) {
		await diff(first, second);
	} else {
		console.error(
			"usage: contents.ts report <Pi.app> <out> [--dmg <file>] [--zip <file>] [--budget <file>] [--lock <file>]\n" +
				"       contents.ts diff <previous out> <out>",
		);
		process.exitCode = 2;
	}
} catch (error) {
	// One line: a message may quote a path, and a line break in it would start a workflow command of its own. A report
	// that cannot be made fails the job; a diff that cannot be made is contents.sh's warning.
	const message = oneLine(error instanceof Error ? error.message : String(error));
	console.log(command === "report" ? `::error title=Pi.app's contents::contents: ${message}` : `contents: ${message}`);
	process.exitCode = 1;
}
