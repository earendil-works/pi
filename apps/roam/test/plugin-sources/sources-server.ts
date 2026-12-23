// What the plugin-source tests on a real server share: folders of their own, plugin repositories written or served by
// git, a server with no built-in plugin and its sources, and the sources' list followed until it holds.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { BACKGROUND_CONTEXT as context, type FollowAttach } from "@earendil-works/pi-roam/v1";
import {
	type PluginSources,
	ServerRuntime,
	type SourcesListing,
	type Staged,
	type StageResult,
} from "@earendil-works/pi-roam/v1/server";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns } from "../support.ts";

/** How long a fixture's git command may take: a local repository answers at once. */
const GIT_MS = 30_000;

/** A file's temporary folders: `temp()` makes one (its real path), `clean()` removes them all. */
export function folders(): { temp(): Promise<string>; clean(): Promise<void> } {
	const made: string[] = [];
	return {
		temp: async () => {
			const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-sources-")));
			made.push(dir);
			return dir;
		},
		clean: async () => {
			for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
		},
	};
}

/** Writes `files` under `dir`. */
export async function write(dir: string, files: Readonly<Record<string, string>>): Promise<void> {
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
}

/** A one-plugin repository's files: `plugin.json` naming `name` at `version`, and a server facet; no dependencies. */
export function plugin(name: string, version = "1.0.0"): Record<string, string> {
	return {
		"plugin.json": JSON.stringify({ name, version, title: name, description: `The ${name} plugin.` }),
		"server.ts": 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
	};
}

/** A server with no built-in plugin (on `dataDir` when given); its plugin sources. */
export async function serveSources(
	dataDir?: string,
): Promise<{ readonly server: TestServer; readonly sources: PluginSources }> {
	const server = await testServer(
		{ leaveOut: onlyBuiltIns(), bases: "installed", ...(dataDir === undefined ? {} : { dataDir }) },
		context,
	);
	return { server, sources: await sourcesOf(server) };
}

/** `server`'s plugin sources. */
export async function sourcesOf(server: TestServer): Promise<PluginSources> {
	return (await server.host.registry(ServerRuntime, context)).value.plugins.sources;
}

/** The first value of `attach` that `holds`: followed until then. */
export function followed<T>(attach: FollowAttach<T>, holds: (value: T) => boolean): Promise<T> {
	return new Promise((resolve, reject) => {
		let detach: (() => void) | undefined;
		let done = false;
		const check = (value: T) => {
			if (done || !holds(value)) return;
			done = true;
			detach?.();
			resolve(value);
		};
		attach(
			{
				advance: (call) => {
					// A followed value of `attach`'s type.
					if (call.kind === "value") check(call.value as T);
				},
				end: () => reject(new Error("the followed value ended")),
			},
			context,
		).then((attached) => {
			detach = attached?.detach;
			if (done) detach?.();
			else if (attached !== undefined) check(attached.value);
		}, reject);
	});
}

/** A ready list of the sources. */
export type ReadyListing = Extract<SourcesListing, { kind: "ready" }>;

/** The sources' list once it is ready and `holds` (every ready list when not given). */
export async function listing(
	sources: PluginSources,
	holds: (list: ReadyListing) => boolean = () => true,
): Promise<ReadyListing> {
	return (await followed(sources.listed, (list) => list.kind === "ready" && holds(list))) as ReadyListing;
}

/** `result` as staged, failing the test otherwise. */
export function staged(result: StageResult): Staged {
	assert.equal(result.kind, "staged", result.kind === "staged" ? "" : result.why);
	return result as Staged;
}

/**
 * A git repository holding `files` on branch `main`, served as `https://git.test/acme/<name>`: git's `insteadOf`
 * (through `GIT_CONFIG_*` in this process's environment, which the server's commands inherit) maps it to a local bare
 * repository. `commit` adds a commit on `main`; `head` is its commit now; `unreachable` takes the remote away.
 */
export async function gitRepository(
	name: string,
	files: Readonly<Record<string, string>>,
	temp: () => Promise<string>,
): Promise<{
	readonly source: string;
	commit(more: Readonly<Record<string, string>>): Promise<void>;
	head(): string;
	/** Maps the address to a repository that isn't there from now: the remote unreachable. */
	unreachable(): void;
	/** Maps the address to `url` from now (a server of the test's own). */
	servedAt(url: string): void;
}> {
	const work = await temp();
	const git = (...args: string[]) =>
		execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], {
			cwd: work,
			encoding: "utf8",
			timeout: GIT_MS,
		}).trim();
	git("init", "--quiet", "--initial-branch=main");
	await write(work, files);
	git("add", "--all");
	git("commit", "--quiet", "--message", "one");
	const served = await temp();
	execFileSync("git", ["clone", "--quiet", "--bare", work, join(served, name)], { timeout: GIT_MS });
	const index = Number(process.env.GIT_CONFIG_COUNT ?? "0");
	process.env[`GIT_CONFIG_KEY_${index}`] = `url.file://${join(served, name)}.insteadOf`;
	process.env[`GIT_CONFIG_VALUE_${index}`] = `https://git.test/acme/${name}`;
	process.env.GIT_CONFIG_COUNT = String(index + 1);
	const servedAt = (url: string) => {
		process.env[`GIT_CONFIG_KEY_${index}`] = `url.${url}.insteadOf`;
	};
	return {
		source: `git:git.test/acme/${name}`,
		commit: async (more) => {
			await write(work, more);
			git("add", "--all");
			git("commit", "--quiet", "--message", "more");
			git("push", "--quiet", "--force", join(served, name), "refs/heads/main");
		},
		head: () => git("rev-parse", "HEAD"),
		unreachable: () => servedAt(`file://${join(served, `${name}-gone`)}`),
		servedAt,
	};
}
