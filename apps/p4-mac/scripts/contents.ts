// The contents report of a packaged Pi.app and its diff against an earlier one (ERNDL-1089): what a release holds, file
// by file, checked against the release's rules, and what changed since the nightly before it.
//
//   node scripts/contents.ts report <Pi.app> <out> [--dmg <Pi.dmg>] [--zip <Pi.zip>] [--budget <file>] [--lock <file>]
//   node scripts/contents.ts diff <previous out> <out>
//
// `report` writes into <out>, which must not exist:
//   files.tsv      every file and link: path, kind, component, package, size, mode, sha256 (a link: its target)
//   packages.tsv   every package in the payload's node_modules: its folder there, name, version, files, bytes
//   native.tsv     every native file (Mach-O, ELF, PE) and architecture: its code's sha256 outside any signature, and
//                  for Mach-O its signature (identifier, team, authority, flags, entitlements, timestamp)
//   report.json    the build (runtime/build.json), the totals, each component's bytes and files, failures, warnings
//   summary.md     all of it for people
// It fails (exit 1, after writing everything) when a rule fails:
//   - native code that no list pins: the app's executable, scripts/payload-code.txt, the files of
//     scripts/pi-env-daemons.txt and scripts/sparkle-files.txt. sign-app.sh refuses unlisted Mach-O files already; ELF
//     and PE files elsewhere than pi-env's bin/ it does not see;
//   - a file named like a key or a credential (.env, .npmrc, .pem, .p12, .p8, .key, id_rsa, …), or holding text shaped
//     like a private key or a token (AWS, GitHub, Anthropic, OpenAI, Slack, npm, Stripe, Google). Only the file and the
//     kind of secret are printed, never the match: CI's logs are public;
//   - a component over its budget (scripts/payload-budget.txt).
// It warns on third-party packages at versions the checkout's package-lock.json does not hold: release:p4:local installs
// p4's tarball without a lock, so npm resolves them on the day of the build.
//
// `diff` writes <out>/diff.md, comparing the two reports, and warns (exit 0) on what a person should look at: a component
// that grew or shrank by more than 1 MB and 10 %, or by more than 500 files; the file count moving by more than 5 %; a
// package added or removed, or at another major version; native code or wasm added or removed; a native file whose
// signature (identifier, team, flags, entitlements) changed between two releases of the same team.
//
// Warnings and failures print as GitHub's workflow commands (`::warning::`, `::error::`), which CI shows on the run.

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat, mkdir, readdir, readFile, readlink, stat, writeFile } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

/** What a file is: native code and wasm by their bytes, the rest by name. */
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

/** The parts of the app that budgets and diffs count apart. */
const COMPONENTS = ["app", "sparkle", "runtime", "node", "daemons", "p4", "earendil", "third-party"] as const;

type Component = (typeof COMPONENTS)[number];

/** A file or a link of the app. */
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

/** A package of the payload's node_modules. */
type Package = {
	readonly folder: string;
	readonly name: string;
	readonly version: string;
	readonly files: number;
	readonly bytes: number;
};

/** One architecture of a native file. */
type Native = {
	readonly path: string;
	readonly format: "mach-o" | "elf" | "pe";
	readonly arch: string;
	/** The sha256 of its code outside any code signature: equal across signatures of the same build. */
	readonly code: string;
	readonly identifier: string;
	readonly team: string;
	readonly authority: string;
	readonly flags: string;
	readonly entitlements: string;
	readonly timestamp: string;
};

type Totals = { readonly bytes: number; readonly files: number };

/** report.json: the small, structured part of a report. */
type Report = {
	readonly format: typeof FORMAT;
	readonly build: Readonly<Record<string, string>>;
	/** The app's own Team ID, or "not set" (ad hoc). */
	readonly team: string;
	readonly dmgBytes: number | null;
	readonly zipBytes: number | null;
	readonly total: Totals;
	readonly components: Readonly<Record<Component, Totals>>;
	readonly failures: readonly string[];
	readonly warnings: readonly string[];
};

/** The version of the report's files: a diff refuses another, so an old nightly's report is never misread. */
const FORMAT = 1;

const SCRIPTS = dirname(fileURLToPath(import.meta.url));

const RUNTIME = "Contents/Resources/runtime/";

const NODE_MODULES = `${RUNTIME}p4/node_modules/`;

const PI_ENV = `${NODE_MODULES}@earendil-works/pi-env/`;

const SPARKLE = "Contents/Frameworks/Sparkle.framework/";

/** What `report` reads besides the app: the DMG and zip it shipped in, the budgets and the checkout's lock. */
type ReportOptions = { readonly dmg?: string; readonly zip?: string; readonly budget: string; readonly lock: string };

/** Writes the report of the app at `app` into `out` and answers the exit code: 1 when a rule failed. */
async function report(app: string, out: string, options: ReportOptions): Promise<number> {
	if (existsSync(out)) throw new Error(`contents: ${out} exists`);
	const failures: string[] = [];
	const warnings: string[] = [];
	const entries: Entry[] = [];
	const natives: Native[] = [];
	const pinned = await pinnedNatives();
	for (const path of await walk(app)) {
		const full = join(app, path);
		const info = await lstat(full);
		if (/[\t\n\r]/.test(path))
			throw new Error(`contents: a path holds a tab or a line break: ${JSON.stringify(path)}`);
		const component = componentOf(path);
		const mode = (info.mode & 0o7777).toString(8);
		if (info.isSymbolicLink()) {
			const target = await readlink(full);
			entries.push({ path, kind: "link", component, package: "-", size: 0, mode, sha256: target });
			continue;
		}
		if (!info.isFile()) throw new Error(`contents: ${path} is neither a file, a folder nor a link`);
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
			natives.push(...nativeOf(path, full, kind, bytes));
			if (!pinned.has(path)) failures.push(`${path} is native code (${kind}) that no list pins`);
		} else if (kind !== "wasm" && kind !== "font" && kind !== "image") {
			const secret = secretIn(bytes);
			if (secret !== undefined) failures.push(`${path} holds text shaped like ${secret}`);
		}
		if (FORBIDDEN.test(basename(path))) failures.push(`${path} is named like a key or a credential`);
	}
	const total = totalsOf(entries);
	const components = componentTotals(entries);
	failures.push(...(await overBudget(components, total, options.budget)));
	const packages = await packagesOf(app, entries);
	const drift = await driftFrom(packages, options.lock);
	if (drift.length > 0) {
		warnings.push(
			`${drift.length} third-party packages are at versions ${basename(options.lock)} does not hold (lock drift; see summary.md)`,
		);
	}
	const build = await buildOf(app);
	const team = natives.find(({ path }) => path === "Contents/MacOS/Pi")?.team ?? "not set";
	const result: Report = {
		format: FORMAT,
		build,
		team,
		dmgBytes: options.dmg === undefined ? null : (await stat(options.dmg)).size,
		zipBytes: options.zip === undefined ? null : (await stat(options.zip)).size,
		total,
		components,
		failures,
		warnings,
	};
	await mkdir(out, { recursive: true });
	await writeFile(
		join(out, "files.tsv"),
		tsv(entries, ["path", "kind", "component", "package", "size", "mode", "sha256"]),
	);
	await writeFile(join(out, "packages.tsv"), tsv(packages, ["folder", "name", "version", "files", "bytes"]));
	await writeFile(
		join(out, "native.tsv"),
		tsv(natives, [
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
		]),
	);
	await writeFile(join(out, "report.json"), `${JSON.stringify(result, null, "\t")}\n`);
	await writeFile(join(out, "summary.md"), summary(result, entries, packages, natives, drift));
	for (const failure of failures) console.log(`::error title=Pi.app's contents::${failure}`);
	for (const warning of warnings) console.log(`::warning title=Pi.app's contents::${warning}`);
	console.log(
		`contents: ${total.files} files, ${mb(total.bytes)}; ${failures.length} failures, ${warnings.length} warnings`,
	);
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

/** The folder of the package holding `path`, from the payload's node_modules (nested packages included), or "-". */
function packageOf(path: string): string {
	if (!path.startsWith(NODE_MODULES)) return "-";
	const parts = path.slice(NODE_MODULES.length).split("/");
	let end = 0;
	for (let at = 0; at < parts.length - 1; ) {
		end = parts[at]!.startsWith("@") ? at + 2 : at + 1;
		if (parts[end] !== "node_modules" || end + 1 >= parts.length - 1) break;
		at = end + 1;
	}
	return end === 0 ? "-" : parts.slice(0, end).join("/");
}

/** A package folder's name: its last one or two parts. */
function packageName(folder: string): string {
	const parts = folder.split("/");
	const last = parts.at(-1)!;
	return parts.length > 1 && parts.at(-2)!.startsWith("@") ? `${parts.at(-2)}/${last}` : last;
}

function kindOf(path: string, bytes: Buffer): Kind {
	if (machOArchs(bytes) !== undefined) return "mach-o";
	if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x7f454c46) return "elf";
	if (peMachine(bytes) !== undefined) return "pe";
	if (bytes.length >= 4 && bytes.readUInt32BE(0) === 0x0061736d) return "wasm";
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

const MH_MAGIC_64 = 0xfeedfacf;

const FAT_MAGIC = 0xcafebabe;

/** The architectures of a Mach-O file and where each slice lies, or undefined for another file. */
function machOArchs(bytes: Buffer): { readonly arch: string; readonly slice: Buffer }[] | undefined {
	if (bytes.length < 32) return undefined;
	if (bytes.readUInt32LE(0) === MH_MAGIC_64)
		return [{ arch: archOf(bytes.readUInt32LE(4), bytes.readUInt32LE(8)), slice: bytes }];
	// Java's class files share the magic; their next word is a version (45 or more), a universal file's its count.
	if (bytes.readUInt32BE(0) !== FAT_MAGIC) return undefined;
	const count = bytes.readUInt32BE(4);
	if (count === 0 || count > 20 || bytes.length < 8 + count * 20) return undefined;
	const slices = [];
	for (let index = 0; index < count; index++) {
		const at = 8 + index * 20;
		const offset = bytes.readUInt32BE(at + 8);
		const size = bytes.readUInt32BE(at + 12);
		if (offset + size > bytes.length) return undefined;
		slices.push({
			arch: archOf(bytes.readUInt32BE(at), bytes.readUInt32BE(at + 4)),
			slice: bytes.subarray(offset, offset + size),
		});
	}
	return slices;
}

function archOf(cpu: number, subtype: number): string {
	if (cpu === 0x0100000c) return (subtype & 0xff) === 2 ? "arm64e" : "arm64";
	if (cpu === 0x01000007) return "x86_64";
	return `cpu-${cpu.toString(16)}`;
}

/** A PE file's machine, or undefined for another file. */
function peMachine(bytes: Buffer): number | undefined {
	if (bytes.length < 0x40 || bytes.toString("latin1", 0, 2) !== "MZ") return undefined;
	const header = bytes.readUInt32LE(0x3c);
	if (header + 6 > bytes.length || bytes.readUInt32BE(header) !== 0x50450000) return undefined;
	return bytes.readUInt16LE(header + 4);
}

/** The rows of a native file, one per architecture, with its Mach-O signature as codesign shows it. */
function nativeOf(path: string, full: string, format: Native["format"], bytes: Buffer): Native[] {
	const unsigned = { identifier: "-", team: "-", authority: "-", flags: "-", entitlements: "-", timestamp: "-" };
	if (format === "elf") {
		const machine = bytes.readUInt16LE(18);
		const arch = machine === 62 ? "x86_64" : machine === 183 ? "arm64" : `machine-${machine}`;
		return [{ path, format, arch, code: sha256(bytes), ...unsigned }];
	}
	if (format === "pe") {
		const machine = peMachine(bytes)!;
		const arch = machine === 0x8664 ? "x86_64" : machine === 0xaa64 ? "arm64" : `machine-${machine.toString(16)}`;
		return [{ path, format, arch, code: sha256(bytes), ...unsigned }];
	}
	return machOArchs(bytes)!.map(({ arch, slice }) => ({
		path,
		format,
		arch,
		code: codeOutsideSignature(slice),
		...signatureOf(full, arch),
	}));
}

const LC_SEGMENT_64 = 0x19;

const LC_CODE_SIGNATURE = 0x1d;

/**
 * The sha256 of a thin Mach-O file's bytes before its code signature, with the three fields a signature changes zeroed
 * (the signature's size, __LINKEDIT's vmsize and filesize): equal for two signatures of the same build, so a diff tells
 * new code from a new signature. A file signed where the other was not differs (signing adds a load command).
 */
function codeOutsideSignature(slice: Buffer): string {
	if (slice.readUInt32LE(0) !== MH_MAGIC_64) return sha256(slice);
	const commands = slice.readUInt32LE(16);
	const header = Buffer.from(slice.subarray(0, 32 + slice.readUInt32LE(20)));
	let end = slice.length;
	for (let index = 0, at = 32; index < commands && at + 8 <= header.length; index++) {
		const command = header.readUInt32LE(at);
		if (command === LC_CODE_SIGNATURE) {
			end = header.readUInt32LE(at + 8);
			header.writeUInt32LE(0, at + 12);
		} else if (
			command === LC_SEGMENT_64 &&
			header.toString("latin1", at + 8, at + 24).replace(/\0+$/, "") === "__LINKEDIT"
		) {
			header.writeBigUInt64LE(0n, at + 32);
			header.writeBigUInt64LE(0n, at + 48);
		}
		at += header.readUInt32LE(at + 4);
	}
	return createHash("sha256").update(header).update(slice.subarray(header.length, end)).digest("hex");
}

/** One architecture's signature as codesign shows it; "-" for what it lacks. */
function signatureOf(full: string, arch: string): Omit<Native, "path" | "format" | "arch" | "code"> {
	const shown = spawnSync("codesign", ["-dvv", "--arch", arch, full], { encoding: "utf8" });
	const details = `${shown.stdout}${shown.stderr}`;
	const field = (name: string): string => new RegExp(`^${name}=(.*)$`, "m").exec(details)?.[1] ?? "-";
	const signed = shown.status === 0;
	const entitlements = spawnSync("codesign", ["-d", "--entitlements", "-", "--xml", "--arch", arch, full], {
		encoding: "utf8",
	});
	const keys = signed ? [...entitlements.stdout.matchAll(/<key>([^<]+)<\/key>/g)].map((match) => match[1]!) : [];
	return {
		identifier: signed ? field("Identifier") : "unsigned",
		team: signed ? field("TeamIdentifier") : "-",
		authority: field("Authority"),
		flags: /^CodeDirectory .*flags=[^(]*\(([^)]*)\)/m.exec(details)?.[1] ?? "-",
		entitlements: keys.length > 0 ? keys.sort().join(",") : "-",
		timestamp: field("Timestamp"),
	};
}

/** Names of files that hold keys or credentials. */
const FORBIDDEN =
	/^(?:\.env(?:\..+)?|\.npmrc|\.netrc|\.pypirc|id_(?:rsa|dsa|ecdsa|ed25519)|.+\.(?:pem|p12|pfx|p8|key|keychain|keychain-db|mobileprovision))$/i;

/** Text shaped like a key or a token, by what it would be. */
const SECRETS: readonly { readonly name: string; readonly pattern: RegExp }[] = [
	{ name: "a private key", pattern: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----\r?\n[A-Za-z0-9+/=]{40}/g },
	// AWS's documentation uses AKIAIOSFODNN7EXAMPLE, which its SDKs ship in their docs.
	{ name: "an AWS access key", pattern: /\b(?:AKIA|ASIA)(?![0-9A-Z]{9}EXAMPLE)[0-9A-Z]{16}\b/g },
	{ name: "a GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g },
	{ name: "an Anthropic key", pattern: /\bsk-ant-(?:api|admin)\d\d-[A-Za-z0-9_-]{80,}/g },
	{ name: "an OpenAI key", pattern: /\bsk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,}/g },
	{ name: "a Slack token", pattern: /\bxox[abposr]-\d{6,}-[A-Za-z0-9-]{10,}/g },
	{ name: "an npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
	{ name: "a Stripe key", pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
	{ name: "a Google API key", pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g },
];

/** What secret the bytes seem to hold, or undefined. */
function secretIn(bytes: Buffer): string | undefined {
	const text = bytes.toString("latin1");
	for (const { name, pattern } of SECRETS) {
		pattern.lastIndex = 0;
		if (pattern.test(text)) return name;
	}
	return undefined;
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

/** The budgets of the file at `path`. */
async function budgetsOf(path: string): Promise<Budget[]> {
	const budgets: Budget[] = [];
	for (const line of (await readFile(path, "utf8")).split("\n")) {
		if (line === "" || line.startsWith("#")) continue;
		const match = /^(\S+)\s+(\d+(?:\.\d+)?)\s+(\d+)$/.exec(line);
		if (match === null || (match[1] !== "total" && !COMPONENTS.includes(match[1] as Component))) {
			throw new Error(`contents: ${path}: not a budget: ${line}`);
		}
		budgets.push({ name: match[1]!, bytes: Number(match[2]) * 1e6, files: Number(match[3]) });
	}
	return budgets;
}

/** The budgets the totals exceed, said. */
async function overBudget(components: Record<Component, Totals>, total: Totals, path: string): Promise<string[]> {
	const over: string[] = [];
	for (const budget of await budgetsOf(path)) {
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

/** The packages of the payload's node_modules, with their versions from their package.json. */
async function packagesOf(app: string, entries: readonly Entry[]): Promise<Package[]> {
	const sizes = new Map<string, { files: number; bytes: number }>();
	for (const { package: folder, size } of entries) {
		if (folder === "-") continue;
		const found = sizes.get(folder) ?? { files: 0, bytes: 0 };
		found.files += 1;
		found.bytes += size;
		sizes.set(folder, found);
	}
	const packages: Package[] = [];
	for (const [folder, { files, bytes }] of sizes) {
		const manifest = join(app, NODE_MODULES, folder, "package.json");
		const version = existsSync(manifest) ? String(JSON.parse(await readFile(manifest, "utf8")).version ?? "-") : "-";
		packages.push({ folder, name: packageName(folder), version, files, bytes });
	}
	return packages.sort((a, b) => byBytes(a.folder, b.folder));
}

/** The third-party packages at versions the lock at `path` does not hold for their name. */
async function driftFrom(packages: readonly Package[], path: string): Promise<Package[]> {
	const lock = JSON.parse(await readFile(path, "utf8")) as { packages?: Record<string, { version?: string }> };
	const locked = new Map<string, Set<string>>();
	for (const [key, { version }] of Object.entries(lock.packages ?? {})) {
		const at = key.lastIndexOf("node_modules/");
		if (at < 0 || version === undefined) continue;
		const name = key.slice(at + "node_modules/".length);
		locked.set(name, (locked.get(name) ?? new Set()).add(version));
	}
	return packages.filter(
		({ name, version }) => !name.startsWith("@earendil-works/") && !(locked.get(name)?.has(version) ?? false),
	);
}

async function buildOf(app: string): Promise<Record<string, string>> {
	const path = join(app, RUNTIME, "build.json");
	return existsSync(path) ? (JSON.parse(await readFile(path, "utf8")) as Record<string, string>) : {};
}

function sha256(bytes: Buffer): string {
	return createHash("sha256").update(bytes).digest("hex");
}

function tsv<Row extends Record<string, unknown>>(
	rows: readonly Row[],
	columns: readonly (keyof Row & string)[],
): string {
	return (
		[columns.join("\t"), ...rows.map((row) => columns.map((column) => String(row[column])).join("\t"))].join("\n") +
		"\n"
	);
}

function mb(bytes: number): string {
	return `${(bytes / 1e6).toFixed(2)} MB`;
}

function signedMb(bytes: number): string {
	return `${bytes >= 0 ? "+" : "−"}${mb(Math.abs(bytes))}`;
}

function signed(count: number): string {
	return count >= 0 ? `+${count}` : `−${-count}`;
}

/** summary.md: the report for people. */
function summary(
	result: Report,
	entries: readonly Entry[],
	packages: readonly Package[],
	natives: readonly Native[],
	drift: readonly Package[],
): string {
	const lines = [`## Pi.app ${result.build.commit ?? "(no build.json)"}`, ""];
	const sizes = [`${result.total.files} files`, `${mb(result.total.bytes)} uncompressed`];
	if (result.dmgBytes !== null) sizes.push(`Pi.dmg ${mb(result.dmgBytes)}`);
	if (result.zipBytes !== null) sizes.push(`Pi.zip ${mb(result.zipBytes)}`);
	lines.push(`${sizes.join(", ")}; signed by team ${result.team}; Node ${result.build.node ?? "?"}.`, "");
	if (result.failures.length > 0)
		lines.push("**Failed:**", "", ...result.failures.map((failure) => `- ${failure}`), "");
	if (result.warnings.length > 0)
		lines.push("**Warnings:**", "", ...result.warnings.map((warning) => `- ${warning}`), "");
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
			`| ${shortPath(native.path)} | ${native.arch} | ${native.code.slice(0, 12)} | ${native.identifier} | ${native.team} | ` +
				`${native.flags} | ${native.entitlements} |`,
		);
	}
	const wasm = entries.filter(({ kind }) => kind === "wasm");
	lines.push(
		"",
		`WebAssembly: ${wasm.map(({ path, size }) => `${shortPath(path)} (${mb(size)})`).join(", ") || "none"}.`,
		"",
	);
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

/** The parts of a report a diff reads. */
type Loaded = {
	readonly report: Report;
	readonly files: Map<string, Record<string, string>>;
	readonly packages: Map<string, Record<string, string>>;
	readonly natives: Map<string, Record<string, string>>;
};

/** Writes `current`/diff.md, comparing the report in `previous` with the one in `current`, and prints its warnings. */
async function diff(previous: string, current: string): Promise<void> {
	const before = await load(previous);
	const after = await load(current);
	const warnings: string[] = [];
	const from = before.report.build.commit ?? "?";
	const to = after.report.build.commit ?? "?";
	const repository = process.env.GITHUB_REPOSITORY ?? "earendil-works/pi";
	const lines = [
		`## Changes since ${from.slice(0, 9)}`,
		"",
		`[${from.slice(0, 9)}...${to.slice(0, 9)}](https://github.com/${repository}/compare/${from}...${to})`,
		"",
		"| | Before | Now | Change |",
		"| -- | --: | --: | --: |",
	];
	const row = (name: string, was: Totals, now: Totals): string =>
		`| ${name} | ${mb(was.bytes)}, ${was.files} files | ${mb(now.bytes)}, ${now.files} files | ` +
		`${signedMb(now.bytes - was.bytes)}, ${signed(now.files - was.files)} files |`;
	for (const name of COMPONENTS) {
		const was = before.report.components[name];
		const now = after.report.components[name];
		lines.push(row(name, was, now));
		const bytes = Math.abs(now.bytes - was.bytes);
		if (
			(bytes > GROWTH_BYTES && bytes > GROWTH_SHARE * was.bytes) ||
			Math.abs(now.files - was.files) > GROWTH_FILES
		) {
			warnings.push(
				`${name} changed by ${signedMb(now.bytes - was.bytes)} and ${signed(now.files - was.files)} files`,
			);
		}
	}
	lines.push(row("total", before.report.total, after.report.total));
	for (const [name, was, now] of [
		["Pi.dmg", before.report.dmgBytes, after.report.dmgBytes],
		["Pi.zip", before.report.zipBytes, after.report.zipBytes],
	] as const) {
		if (was !== null && now !== null) lines.push(`| ${name} | ${mb(was)} | ${mb(now)} | ${signedMb(now - was)} |`);
	}
	const files = after.report.total.files - before.report.total.files;
	if (Math.abs(files) > FILE_COUNT_SHARE * before.report.total.files) {
		warnings.push(`the app holds ${signed(files)} files (${before.report.total.files} before)`);
	}
	lines.push("", ...packageChanges(before, after, warnings), "", ...nativeChanges(before, after, warnings));
	lines.push("", ...fileChanges(before, after, warnings));
	const text = [
		...lines.slice(0, 4),
		...(warnings.length > 0
			? ["**Look at:**", "", ...warnings.map((warning) => `- ${warning}`), ""]
			: ["Nothing to look at.", ""]),
		...lines.slice(4),
	];
	await writeFile(join(current, "diff.md"), `${text.join("\n")}\n`);
	for (const warning of warnings) console.log(`::warning title=Pi.app changed since ${from.slice(0, 9)}::${warning}`);
	console.log(`contents: diff against ${from.slice(0, 9)}: ${warnings.length} warnings`);
}

/** A report folder's files, refused when they are of another format. */
async function load(folder: string): Promise<Loaded> {
	const report = JSON.parse(await readFile(join(folder, "report.json"), "utf8")) as Report;
	if (report.format !== FORMAT)
		throw new Error(`contents: ${folder} holds a report of format ${report.format}, not ${FORMAT}`);
	return {
		report,
		files: await rows(join(folder, "files.tsv"), (row) => row.path!),
		packages: await rows(join(folder, "packages.tsv"), (row) => row.folder!),
		natives: await rows(join(folder, "native.tsv"), (row) => `${row.path}\t${row.arch}`),
	};
}

/** A TSV file's rows by the key `keyOf` gives. */
async function rows(
	path: string,
	keyOf: (row: Record<string, string>) => string,
): Promise<Map<string, Record<string, string>>> {
	const [header, ...lines] = (await readFile(path, "utf8")).split("\n").filter((line) => line !== "");
	const columns = header!.split("\t");
	const found = new Map<string, Record<string, string>>();
	for (const line of lines) {
		const cells = line.split("\t");
		const row = Object.fromEntries(columns.map((column, index) => [column, cells[index] ?? ""]));
		found.set(keyOf(row), row);
	}
	return found;
}

function packageChanges(before: Loaded, after: Loaded, warnings: string[]): string[] {
	const lines: string[] = [];
	for (const [folder, now] of after.packages) {
		const was = before.packages.get(folder);
		if (was === undefined) {
			lines.push(`- added ${folder} ${now.version} (${mb(Number(now.bytes))}, ${now.files} files)`);
			warnings.push(`package added: ${folder} ${now.version}`);
		} else if (was.version !== now.version) {
			const major = was.version!.split(".")[0] !== now.version!.split(".")[0];
			lines.push(`- ${folder} ${was.version} → ${now.version}${major ? " (major)" : ""}`);
			if (major) warnings.push(`package ${folder} moved to another major version: ${was.version} → ${now.version}`);
		}
	}
	for (const [folder, was] of before.packages) {
		if (!after.packages.has(folder)) {
			lines.push(`- removed ${folder} ${was.version} (${mb(Number(was.bytes))}, ${was.files} files)`);
			warnings.push(`package removed: ${folder} ${was.version}`);
		}
	}
	return ["Packages:", "", ...(lines.length > 0 ? lines : ["- no package added, removed or at another version"])];
}

function nativeChanges(before: Loaded, after: Loaded, warnings: string[]): string[] {
	const lines: string[] = [];
	// Two releases of one team compare their signatures; an ad hoc build against a release would differ in each.
	const sameTeam = before.report.team === after.report.team;
	for (const [key, now] of after.natives) {
		const was = before.natives.get(key);
		const name = `${shortPath(now.path!)} (${now.arch})`;
		if (was === undefined) {
			lines.push(`- added ${name}`);
			warnings.push(`native code added: ${name}`);
			continue;
		}
		const changed = (["identifier", "team", "flags", "entitlements"] as const).filter(
			(field) => was[field] !== now[field],
		);
		if (sameTeam && changed.length > 0) {
			const said = changed.map((field) => `${field} ${was[field]} → ${now[field]}`).join("; ");
			lines.push(`- ${name}: signature changed: ${said}`);
			warnings.push(`${name}'s signature changed: ${said}`);
		}
		lines.push(`- ${name}: ${was.code === now.code ? "the same code" : "new code"}`);
	}
	for (const [key, was] of before.natives) {
		if (!after.natives.has(key)) {
			lines.push(`- removed ${shortPath(was.path!)} (${was.arch})`);
			warnings.push(`native code removed: ${shortPath(was.path!)} (${was.arch})`);
		}
	}
	return ["Native code (its bytes outside the signature):", "", ...lines];
}

function fileChanges(before: Loaded, after: Loaded, warnings: string[]): string[] {
	const added = [...after.files.values()].filter(({ path }) => !before.files.has(path!));
	const removed = [...before.files.values()].filter(({ path }) => !after.files.has(path!));
	// Native files whose every architecture kept its code were only signed again: each release signs anew.
	const resigned = new Set(
		[...after.natives.values()].map(({ path }) => path!).filter((path) => sameCode(before, after, path)),
	);
	const changed = [...after.files.values()].filter(({ path, sha256: hash, mode }) => {
		const was = before.files.get(path!);
		return was !== undefined && (was.sha256 !== hash || was.mode !== mode) && !resigned.has(path!);
	});
	for (const [rowsOf, verb] of [
		[added, "added"],
		[removed, "removed"],
	] as const) {
		for (const { path } of rowsOf.filter(({ kind }) => kind === "wasm"))
			warnings.push(`wasm ${verb}: ${shortPath(path!)}`);
	}
	return [
		`Files: ${added.length} added, ${removed.length} removed, ${changed.length} changed (content or mode); ` +
			`${resigned.size} native files signed again with the same code.`,
		"",
		...grouped("Added", added),
		...grouped("Removed", removed),
		...grouped("Changed", changed),
	];
}

/** Whether every architecture of the native file at `path` has the same code in both reports. */
function sameCode(before: Loaded, after: Loaded, path: string): boolean {
	const now = [...after.natives.values()].filter((row) => row.path === path);
	return now.every((row) => before.natives.get(`${path}\t${row.arch}`)?.code === row.code);
}

/** Files grouped by their package, or by their folder outside node_modules: the largest groups first. */
function grouped(title: string, files: readonly Record<string, string>[]): string[] {
	if (files.length === 0) return [];
	const groups = new Map<string, Totals>();
	for (const { path, package: folder, size } of files) {
		const group = folder !== "-" ? `node_modules/${folder}` : shortPath(dirname(path!));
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
