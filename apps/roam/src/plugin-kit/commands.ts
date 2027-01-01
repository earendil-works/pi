// The bodies of `pi-roam plugin check` and `pi-roam plugin new`, which the command's `pi-roam plugin` dispatch
// (`src/bin.ts`) calls with its arguments: what they print and their exit code, so the dispatch only writes them out.
// `new` checks the folder as typed, makes it absolute, checks the target, then chooses how before anything is written:
// through the running Pi (its control plugin's `plugin-new`: the scaffold and the install as the agents' tool runs
// them), else in its own process (no Pi running, or `--release`), saying how to install it.

import { readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Context } from "@earendil-works/chord/context";
import {
	appendedPath,
	checkValue,
	dashedNameWarning,
	isChordError,
	type JsonValue,
	NewPluginArgs,
} from "@earendil-works/pi-roam/v1";
import type { PiDirs } from "../files.ts";
import type { Reply, ServerAnswer, ServerRequest } from "../local-socket.ts";
import type { PluginPolicy } from "../plugin-policy.ts";
import { shown } from "../plugin-sources/commands.ts";
import { type CheckFinding, checkPluginRepository } from "./check.ts";
import { leafProblem } from "./input.ts";
import { checkPublished } from "./published-check.ts";
import { pluginRootsToAvoid } from "./roots.ts";
import { newTarget, scaffoldPlugin } from "./scaffold.ts";
import type { PiRoamSource } from "./templates.ts";

/** What a command printed and its exit code. */
export type CommandRun = { readonly output: string; readonly code: number };

/** What `pi-roam plugin check` is asked besides the folder. */
export type CheckCommandFlags = {
	readonly json: boolean;
	/** Compares the contract files with the last published version's too (`checkPublished`): npm is asked. */
	readonly published: boolean;
};

/**
 * `pi-roam plugin check [<folder>] [--published] [--json]`: the repository in `folder` (the working folder's by default)
 * checked against Pi Roam `version`, one line per finding (`error  <path>: <text>`) and per package compared, or the
 * findings as JSON; exit 1 on an error.
 */
export async function pluginCheckCommand(
	folder: string,
	{ json, published }: CheckCommandFlags,
	version: string,
	context: Context,
): Promise<CommandRun> {
	const real = await realpath(resolve(folder)).catch(() => undefined);
	if (real === undefined) {
		const text = `${folder} is no folder`;
		return {
			output: json ? `${JSON.stringify([{ level: "error", path: folder, text }])}\n` : `pi-roam: ${text}\n`,
			code: 1,
		};
	}
	const rules = await checkPluginRepository(real, version, context);
	// A repository that breaks the rules may have no package, no plugin or no files to compare.
	const isBroken = rules.some((finding) => finding.level === "error");
	const since = published && !isBroken ? await checkPublished(real, context) : { findings: [], compared: [] };
	const findings = [...rules, ...since.findings];
	const code = findings.some((finding) => finding.level === "error") ? 1 : 0;
	if (json) return { output: `${JSON.stringify(findings)}\n`, code };
	const compared = since.compared.map((text) => `${text}\n`).join("");
	if (findings.length === 0) return { output: `${compared}${real}: no findings\n`, code };
	const isStopped = since.findings.some(({ level }) => level === "error");
	return { output: `${findings.map(line).join("")}${compared}${isStopped ? DECIDE : ""}`, code };
}

/** What an author does who wants a break all the same. */
const DECIDE =
	"An error here stops plugins somebody has installed. If it has to be, or if nobody else uses it: name it under " +
	'"### Breaking Changes" of this version in CHANGELOG.md, and it is a warning. What only your own plugin uses belongs in ' +
	"own.ts, which package.json doesn't export.\n";

/** A finding as the command prints it: its level padded, its path, its text; a published version's may be anybody's. */
function line({ level, path, text }: CheckFinding): string {
	return shown(`${level.padEnd(7)} ${path}: ${text}\n`);
}

/**
 * What `pi-roam plugin new` is asked: the folder as typed, the plugin's name, description and title, a local release.
 */
export type NewCommandArgs = {
	readonly folder: string;
	readonly name: string;
	readonly description: string;
	readonly title?: string;
	/** `--release <release folder>`: depend on that local release's tarballs (`npm run release:roam:local`). */
	readonly release?: string;
};

/** How `pi-roam plugin new` reaches the selected Pi and this machine. */
export type NewCommandPi = {
	/** The selected Pi's folders: its plugin roots and data folder are avoided, its server asked. */
	readonly dirs: PiDirs;
	/** Its data directory, when it has one. */
	readonly dataDir: string | undefined;
	/** This machine's home (`~`) and the command's working folder (a relative folder's). */
	readonly home: string;
	readonly cwd: string;
	/** Pi Roam's own files and version: what an offline scaffold reads its recipe from and depends on. */
	readonly root: string;
	readonly version: string;
	/** Asks the server on `dataDir` within `ms`. */
	ask(dataDir: string, request: ServerRequest, ms: number): Promise<Reply<ServerAnswer>>;
	/** The device policy over plugins as a start reads it (its folders are plugin roots); throws when it can't apply. */
	policy(context: Context): Promise<PluginPolicy>;
};

/** How long the made plugin's install may take: its rollout (a folder source fetches nothing). */
const NEW_MS = 30 * 60_000;

/** How long the status may take. */
const STATUS_MS = 5000;

/**
 * `pi-roam plugin new <folder> --name <name> --description <text> [--title <text>] [--release <release>]`: the
 * repository made and, through a running Pi, installed as a folder source (`made <folder>`, then the install's lines;
 * exit 1 when it failed); with no Pi running, or `--release`, made here (`made <folder>` and how to install it). A
 * reply lost after the request was sent is never taken for no Pi: the folder may have been made, and nothing is asked
 * or written again.
 */
export async function pluginNewCommand(args: NewCommandArgs, pi: NewCommandPi, context: Context): Promise<CommandRun> {
	const leaf = leafProblem(args.folder);
	if (leaf !== undefined) return failed(leaf);
	const folder = args.folder.startsWith("~/")
		? appendedPath(pi.home, args.folder.slice(2))!
		: resolve(pi.cwd, args.folder);
	const request = {
		folder,
		name: args.name,
		description: args.description,
		...(args.title === undefined ? {} : { title: args.title }),
	};
	// A trust boundary: the command line's words.
	const wrong = checkValue(NewPluginArgs, request);
	if (wrong !== undefined) return failed(`not a new plugin: ${wrong}`);
	const checked = request as NewPluginArgs;
	const avoid = await pluginRootsToAvoid(pi.dirs, await pi.policy(context), context);
	const refusal = await newTarget(checked, pi.home, avoid, context).then(
		() => undefined,
		(error: unknown) => (error instanceof Error ? error.message : String(error)),
	);
	if (refusal !== undefined) return failed(refusal);
	if (args.release !== undefined) return offline(checked, await releaseSource(args.release, pi), avoid, pi, context);
	const running = pi.dataDir === undefined ? NOT_RUNNING : await pi.ask(pi.dataDir, { kind: "status" }, STATUS_MS);
	if (running.kind === "none")
		return offline(checked, { kind: "published", root: pi.root, version: pi.version }, avoid, pi, context);
	if (running.kind !== "answered" || running.answer.kind !== "running")
		return failed(
			`the Pi isn't ready (${running.kind === "answered" ? running.answer.kind : running.kind}): try again`,
		);
	const reply = await pi.ask(pi.dataDir!, { kind: "command", name: "plugin-new", args: checked as JsonValue }, NEW_MS);
	if (reply.kind !== "answered") return failed(`no answer from the Pi: the folder may have been made: ${folder}`);
	const { answer } = reply;
	if (answer.kind === "failed") return failed(answer.error);
	if (answer.kind === "unknown") return failed("the Pi has no plugin-new command: its control plugin is off or older");
	if (answer.kind !== "answer") return failed(`the Pi answered ${answer.kind}`);
	// The control plugin's `NewPluginAnswer`, from this install's server on the owner's own socket.
	const made = answer.value as {
		readonly folder: string;
		readonly lines: readonly string[];
		readonly failed: boolean;
	};
	return {
		output: [`made ${made.folder}`, ...made.lines].map((line) => `${line}\n`).join(""),
		code: made.failed ? 1 : 0,
	};
}

/** No Pi to ask: its data directory isn't there. */
const NOT_RUNNING = { kind: "none" } as const;

/** The repository made in this process, against `roam`, with how to install it. */
async function offline(
	request: NewPluginArgs,
	roam: PiRoamSource,
	avoid: readonly string[],
	pi: NewCommandPi,
	context: Context,
): Promise<CommandRun> {
	// A refusal the scaffold meets itself (a race lost to another maker of the folder): a refusal's line, as before it.
	const made = await scaffoldPlugin(request, pi.home, roam, avoid, context).catch((error: unknown) => {
		if (isChordError(error, "invalid")) return error.message;
		throw error;
	});
	if (typeof made === "string") return failed(made);
	const dashed = dashedNameWarning(request.name);
	const lines = [
		`made ${made.folder}`,
		...(dashed === undefined ? [] : [`warning: ${dashed}`]),
		`start the Pi, then: pi-roam plugin install ${made.folder}`,
	];
	return { output: lines.map((line) => `${line}\n`).join(""), code: 0 };
}

/**
 * Pi Roam as the local release in `release` ships it (`npm run release:roam:local`): this command's files and version
 * (the release's own command runs it), its tarball's spec and its workspace packages' as the release's consumer
 * manifest (`install/package.json`) names them, a trust boundary: a file on disk.
 */
async function releaseSource(release: string, pi: NewCommandPi): Promise<PiRoamSource> {
	const path = join(resolve(pi.cwd, release), "install", "package.json");
	const manifest = JSON.parse(await readFile(path, "utf8")) as {
		readonly dependencies?: Readonly<Record<string, unknown>>;
		readonly overrides?: Readonly<Record<string, unknown>>;
	};
	const spec = manifest.dependencies?.["@earendil-works/pi-roam"];
	const overrides = Object.entries(manifest.overrides ?? {});
	if (typeof spec !== "string" || overrides.some(([, override]) => typeof override !== "string"))
		throw new Error(`pi-roam: ${path} is no local release's install: npm run release:roam:local -- --out <folder>`);
	return {
		kind: "release",
		root: pi.root,
		version: pi.version,
		spec,
		overrides: Object.fromEntries(overrides) as Record<string, string>,
	};
}

/** A refusal's run: its line, exit 1. */
function failed(why: string): CommandRun {
	return { output: `pi-roam: ${why}\n`, code: 1 };
}
