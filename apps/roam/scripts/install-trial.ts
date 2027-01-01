// A trial of the command-line install on this machine (docs/install.md "On disk"), before any installer exists: this
// machine's pieces from a channel folder `install-pieces.ts` wrote, checked against its manifest and unpacked into the
// install's layout with the links the installer makes, and `pi-roam` as a link to `current/bin/pi-roam` on a bare
// `PATH`. Then: the Pi Roam piece holds nothing of one platform and only its own links, which reach the build's Node
// piece (esbuild) and pi-env (the daemons); the launcher starts Pi Roam on the build's Node, which applies (esbuild
// builds the page), forks a session's worker (the test probe), says its build and restarts; it installs a plugin from git
// with the one it requires from npm, each with a dependency, by the Node piece's npm (no other is on that `PATH`; git and
// the registry of `@trial` are stand-ins on this machine); none of Pi Roam's processes
// has `PI_ROAM_PI_ENV_DAEMONS`, `ESBUILD_BINARY_PATH` or `LD_LIBRARY_PATH`, which would reach the agent's commands; and
// Pi Roam's release test passes on its Node. Run from the repository root, which must be built (the release test needs
// it, as `release:roam:local` does):
//   npm run pieces:roam:trial -- --pieces /tmp/pi-roam-pieces --out /tmp/pi-roam-trial

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	cp,
	lstat,
	mkdir,
	mkdtemp,
	readdir,
	readFile,
	readlink,
	realpath,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { askServer } from "../src/local-socket.ts";
import { nodeNpm } from "../src/plugin-sources/commands.ts";
import { bounded, boundedOutput } from "./bounded.ts";
import { REPOSITORY, ROAM } from "./build-release.ts";
import { type Manifest, nativeFile, type Piece, POSIX_NODE_PLATFORMS } from "./install-pieces.ts";
import { realOf, within } from "./release-local.ts";

const USAGE = `Usage: npm run pieces:roam:trial -- --pieces <dir> --out <dir>

  --pieces <dir>   A channel folder of install-pieces.ts: manifest.json and files/
  --out <dir>      Where the trial installs, outside the repository: missing or empty; kept afterwards`;

/** The links of the Pi Roam piece, by their paths in the build's folder, and what they name. */
const PIECE_LINKS = new Map([
	["node_modules/@earendil-works/pi-env/bin", "../../../pi-env"],
	...POSIX_NODE_PLATFORMS.map((platform) => [
		`node_modules/@esbuild/${platform}/bin/esbuild`,
		"../../../../node/bin/esbuild",
	]),
] as [string, string][]);

/** The variables Pi Roam must not leave in its processes' environment: the agent's commands inherit it. */
const OWN_VARIABLES = ["PI_ROAM_PI_ENV_DAEMONS", "ESBUILD_BINARY_PATH", "LD_LIBRARY_PATH"];

/** The checked piece's file in the channel folder `pieces`: its size and SHA-256 as the manifest gives them. */
async function checked(pieces: string, piece: Piece): Promise<string> {
	const file = join(pieces, "files", piece.file);
	const bytes = await readFile(file);
	if (bytes.length !== piece.size || createHash("sha256").update(bytes).digest("hex") !== piece.sha256) {
		throw new Error(`install-trial: ${piece.file} is not the manifest's`);
	}
	return file;
}

/** Unpacks the archive `file` into `folder` as the installer does (`tar -xzf`). */
async function unpack(file: string, folder: string): Promise<void> {
	await mkdir(folder, { recursive: true });
	await bounded("tar", ["-xzf", file, "-C", folder], { seconds: 300 });
}

/** The build folder's links and files, by paths relative to it, without following a link. */
async function contents(folder: string, path = ""): Promise<{ links: Map<string, string>; files: string[] }> {
	const found = { links: new Map<string, string>(), files: [] as string[] };
	for (const name of await readdir(join(folder, path))) {
		const at = path === "" ? name : `${path}/${name}`;
		const entry = await lstat(join(folder, at));
		if (entry.isSymbolicLink()) found.links.set(at, await readlink(join(folder, at)));
		else if (entry.isDirectory()) {
			const inner = await contents(folder, at);
			for (const [link, target] of inner.links) found.links.set(link, target);
			found.files.push(...inner.files);
		} else found.files.push(at);
	}
	return found;
}

/** Fails with `message` unless `condition` holds. */
function check(condition: boolean, message: string): void {
	if (!condition) throw new Error(`install-trial: ${message}`);
}

/** This machine's processes: each one's pid, its parent's and its command line. */
function processes(): { readonly pid: number; readonly parent: number; readonly command: string }[] {
	const listed = execFileSync("ps", ["-A", "-o", "pid=,ppid=,command="], { encoding: "utf8", timeout: 30_000 });
	return listed
		.split("\n")
		.map((line) => /^\s*(\d+)\s+(\d+)\s(.*)$/.exec(line))
		.flatMap((match) =>
			match === null ? [] : [{ pid: Number(match[1]), parent: Number(match[2]), command: match[3]! }],
		);
}

/** The processes `top` started, and theirs, with `top` itself. */
function descendants(top: number): { readonly pid: number; readonly command: string }[] {
	const all = processes();
	const ours = new Set([top]);
	for (let grown = true; grown; ) {
		grown = false;
		for (const { pid, parent } of all) {
			if (ours.has(parent) && !ours.has(pid)) {
				ours.add(pid);
				grown = true;
			}
		}
	}
	return all.filter(({ pid }) => ours.has(pid));
}

/** The process `pid`'s environment as text: `/proc` on Linux, `ps eww` (the command line, then the variables) else. */
async function environmentOf(pid: number): Promise<string> {
	if (process.platform === "linux") return (await readFile(`/proc/${pid}/environ`, "utf8")).split("\0").join("\n");
	return execFileSync("ps", ["eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8", timeout: 30_000 });
}

/** The plugin source the trial installs (`serveTrialPlugins`). */
const GIT_SOURCE = "git:git.test/trial/polls";

/** A plugin whose server imports its one dependency, `@trial/word`: it runs only once npm installed that. */
function plugin(name: string, pkg: string, requires: Readonly<Record<string, unknown>>): Record<string, string> {
	return {
		"package.json": JSON.stringify({
			name: pkg,
			version: "1.0.0",
			type: "module",
			peerDependencies: { "@earendil-works/pi-roam": "*" },
			dependencies: { "@trial/word": "1.0.0" },
		}),
		"plugin.json": JSON.stringify({ name, version: "1.0.0", title: name, description: "A trial.", ...requires }),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\nexport const trialPlugin = plugin("${name}");\n`,
		"server.ts":
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nimport { word } from "@trial/word";\n' +
			'export default defineFacet(() => {\n\tif (word !== "installed") throw new Error(word);\n});\n',
	};
}

/**
 * Serves, to the npm and git of a person whose home is `home`, what the trial installs: a registry on this machine for
 * the scope `@trial` with the plugin `trial.votes` (`@trial/votes`) and `@trial/word`, and the repository of
 * `GIT_SOURCE`, the plugin `trial.polls`, which requires `trial.votes` from npm. Everything else npm has from its own
 * registry: the Pi Roam the test probe was written for, whose contracts the Pi fetches. Their files go into `folder`.
 */
async function serveTrialPlugins(folder: string, home: string): Promise<Server> {
	const write = async (at: string, files: Readonly<Record<string, string>>): Promise<void> => {
		for (const [path, text] of Object.entries(files)) {
			await mkdir(dirname(join(at, path)), { recursive: true });
			await writeFile(join(at, path), text);
		}
	};
	const packages = new Map<string, { readonly fields: Record<string, unknown>; readonly tarball: Buffer }>();
	for (const [name, files] of [
		["@trial/votes", plugin("trial.votes", "@trial/votes", {})],
		[
			"@trial/word",
			{
				"package.json": JSON.stringify({
					name: "@trial/word",
					version: "1.0.0",
					type: "module",
					exports: "./word.js",
				}),
				"word.js": 'export const word = "installed";\n',
			},
		],
	] as const) {
		const at = join(folder, name);
		await write(join(at, "package"), files);
		await bounded("tar", ["-czf", "package.tgz", "package"], { cwd: at, seconds: 60 });
		packages.set(name, {
			fields: JSON.parse(files["package.json"]!) as Record<string, unknown>,
			tarball: await readFile(join(at, "package.tgz")),
		});
	}
	const server = createServer((request, response) => {
		const [name = "", tarball] = decodeURIComponent(request.url ?? "")
			.slice(1)
			.split("/-/");
		const found = packages.get(name);
		if (found === undefined) {
			response.writeHead(404).end("{}");
		} else if (tarball !== undefined) {
			response.end(found.tarball);
		} else {
			const integrity = `sha512-${createHash("sha512").update(found.tarball).digest("base64")}`;
			const dist = { tarball: `http://${request.headers.host}/${name}/-/package.tgz`, integrity };
			const versions = { "1.0.0": { ...found.fields, dist } };
			response.end(JSON.stringify({ name, "dist-tags": { latest: "1.0.0" }, versions }));
		}
	});
	await new Promise<void>((listening) => server.listen(0, "127.0.0.1", listening));
	await writeFile(
		join(home, ".npmrc"),
		`@trial:registry=http://127.0.0.1:${(server.address() as AddressInfo).port}/\n`,
	);

	const repository = join(folder, "git", "trial", "polls");
	await write(
		repository,
		plugin("trial.polls", "trial-polls", {
			requires: ["trial.votes"],
			requiresFrom: { "trial.votes": { source: "npm:@trial/votes" } },
		}),
	);
	const git = (...args: string[]): Promise<void> =>
		bounded("git", ["-c", "user.name=trial", "-c", "user.email=trial@example.com", ...args], {
			cwd: repository,
			seconds: 60,
		});
	await git("init", "--quiet");
	await git("add", "--all");
	await git("-c", "commit.gpgsign=false", "commit", "--quiet", "--message", "trial");
	await writeFile(join(home, ".gitconfig"), `[url "file://${folder}/git/"]\n\tinsteadOf = https://git.test/\n`);
	return server;
}

if (import.meta.main) {
	const { values } = parseArgs({
		options: { pieces: { type: "string" }, out: { type: "string" }, help: { type: "boolean", default: false } },
	});
	if (values.help || values.pieces === undefined || values.out === undefined) {
		console.log(USAGE);
		process.exit(values.help ? 0 : 2);
	}
	const pieces = resolve(values.pieces);
	const out = await realOf(resolve(values.out));
	const repository = await realpath(REPOSITORY);
	check(!within(repository, out) && !within(out, repository), `${out} must be outside the repository`);
	await mkdir(out, { recursive: true });
	check((await readdir(out)).length === 0, `${out} is not empty`);
	const manifest = JSON.parse(await readFile(join(pieces, "manifest.json"), "utf8")) as Manifest;
	const platform = POSIX_NODE_PLATFORMS.find((candidate) => candidate === `${process.platform}-${process.arch}`);
	check(platform !== undefined, `no Node piece for ${process.platform}-${process.arch}`);
	const nodePiece = manifest.pieces.node[platform!];
	check(nodePiece !== undefined, `the manifest has no Node piece for ${platform}`);

	// The layout of docs/install.md "On disk", as the installer makes it.
	const install = join(out, "install");
	const nodeName = nodePiece!.file.replace(/\.tar\.gz$/, "");
	await unpack(await checked(pieces, nodePiece!), join(install, "node", nodeName));
	for (const piece of Object.values(manifest.pieces.piEnv)) {
		await unpack(await checked(pieces, piece), join(install, "pi-env", manifest.piEnv));
	}
	const build = join(install, "pi-roam", manifest.build);
	await unpack(await checked(pieces, manifest.pieces["pi-roam"]), build);
	const shipped = await contents(build);
	await symlink(`../../node/${nodeName}`, join(build, "node"));
	await symlink(`../../pi-env/${manifest.piEnv}`, join(build, "pi-env"));
	await symlink(`pi-roam/${manifest.build}`, join(install, "current"));
	await mkdir(join(out, "bin"));
	await symlink(join(install, "current", "bin", "pi-roam"), join(out, "bin", "pi-roam"));
	console.log(`install-trial: installed ${manifest.build} (${manifest.sha}) in ${install}`);

	// The Pi Roam piece: its own links only, and nothing of one platform.
	check(shipped.links.size === PIECE_LINKS.size, `the Pi Roam piece's links: ${[...shipped.links.keys()].join(", ")}`);
	for (const [path, target] of PIECE_LINKS)
		check(shipped.links.get(path) === target, `${path} -> ${shipped.links.get(path)}`);
	for (const path of shipped.files) check(!nativeFile(path, await readFile(join(build, path))), `${path} is native`);
	const esbuild = await realpath(join(build, "node_modules", "@esbuild", platform!, "bin", "esbuild"));
	check(esbuild === (await realpath(join(install, "node", nodeName, "bin", "esbuild"))), `esbuild is ${esbuild}`);
	const system = platform!;
	const daemon = join(build, "node_modules", "@earendil-works", "pi-env", "bin", `pi-env-${system}`, "pi-env");
	check((await lstat(await realpath(daemon))).isFile(), `no daemon at ${daemon}`);
	console.log(
		`install-trial: the Pi Roam piece holds ${shipped.files.length} files, none native, and its ${PIECE_LINKS.size} links`,
	);

	// The launcher, as a person runs it: `pi-roam` found on a bare PATH, through its link to `current`. Short paths: a
	// Pi's socket paths must fit macOS's 103 bytes.
	const scratch = await realpath(await mkdtemp(join(process.platform === "darwin" ? "/tmp" : tmpdir(), "p4t-")));
	const env = {
		HOME: join(scratch, "home"),
		PATH: `${join(out, "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`,
		TMPDIR: join(scratch, "tmp"),
	};
	await mkdir(env.HOME);
	await mkdir(env.TMPDIR);
	const trialPlugins = await serveTrialPlugins(join(scratch, "plugins"), env.HOME);
	const pi = join(scratch, "pi");
	await mkdir(pi, { mode: 0o700 });
	await cp(join(ROAM, "test", "plugins", "probe"), join(pi, "plugins", "probe"), { recursive: true });
	// The launcher runs Node by the build's link, Pi Roam then by its real path (`process.execPath`).
	const node = await realpath(join(install, "node", nodeName, "bin", "node"));
	const nodes = [join(build, "node", "bin", "node"), node];
	const piRoam = (...args: string[]): Promise<string> =>
		boundedOutput("pi-roam", [...args, "--dir", pi], { env, seconds: 180 });
	try {
		const started = await piRoam("--port", "0");
		check(/^Pi Roam on /m.test(started), `pi-roam started: ${started}`);
		const status = await piRoam("status");
		const row = (name: string): number | undefined => {
			const value = new RegExp(`^  ${name}\\s+(\\d+)$`, "m").exec(status)?.[1];
			return value === undefined ? undefined : Number(value);
		};
		const server = row("pid");
		check(server !== undefined, `pi-roam status: ${status}`);
		check(row("build") === Number(manifest.build), `pi-roam status names no build ${manifest.build}: ${status}`);
		// A runner with libatomic installed would otherwise pass even if the Node piece needed the system copy.
		if (process.platform === "linux") {
			const library = await realpath(join(build, "node", "lib", "libatomic.so.1"));
			const maps = await readFile(`/proc/${server}/maps`, "utf8");
			check(
				maps.split("\n").some((line) => line.endsWith(` ${library}`)),
				`server did not load ${library}`,
			);
		}
		const top = row("supervisor") ?? server!;
		// Every process of the Pi, checked when first seen: sampled while the apply builds (Chord stops esbuild's
		// service when it is idle) and once a session's worker runs.
		const seen = new Map<number, string>();
		const sample = async (): Promise<void> => {
			for (const { pid, command } of descendants(top)) {
				if (seen.has(pid)) continue;
				// `undefined`: the process ended before its environment was read.
				const environment = await environmentOf(pid).catch(() => undefined);
				if (environment === undefined) continue;
				// Read at all: macOS's `ps` shows nothing of a platform binary's.
				check(environment.includes(`HOME=${env.HOME}`), `${pid}'s environment was not read`);
				const leaked = OWN_VARIABLES.filter((name) => environment.includes(`${name}=`));
				check(leaked.length === 0, `${pid} (${command}) has ${leaked.join(", ")}`);
				check(
					[...nodes, esbuild].some((runs) => command.startsWith(`${runs} `)),
					`${pid} runs ${command}`,
				);
				seen.set(pid, command);
				console.log(`install-trial: ${pid} ${command.slice(0, 160)}`);
			}
		};
		let applying = true;
		const applied = piRoam("apply").finally(() => {
			applying = false;
		});
		while (applying) {
			await sample();
			await sleep(50);
		}
		console.log(`install-trial: pi-roam apply:\n${await applied}`);
		const asked = await askServer(pi, { kind: "command", name: "probe.start" }, 120_000);
		check(asked.kind === "answered" && asked.answer.kind === "answer", `probe.start: ${JSON.stringify(asked)}`);
		await sample();
		const commands = [...seen.values()];
		check(
			commands.some((command) => command.startsWith(`${esbuild} `)),
			"no esbuild service ran from the Node piece",
		);
		check(
			commands.some((command) => command.includes("worker.js")),
			"no session's worker ran",
		);
		console.log(
			`install-trial: ${seen.size} processes on the build's Node and esbuild, none with ${OWN_VARIABLES.join(" or ")}`,
		);
		// The Node piece's own npm, and none on the PATH the Pi has.
		const npm = nodeNpm(node);
		check(npm?.[1] === join(dirname(node), "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), `npm is ${npm}`);
		console.log(`install-trial: pi-roam plugin install:\n${await piRoam("plugin", "install", GIT_SOURCE, "--yes")}`);
		const plugins = await piRoam("plugin", "list");
		for (const name of ["trial.polls", "trial.votes"]) {
			check(
				new RegExp(`^installed\\s+${name.replace(".", "\\.")}\\s+on\\s`, "m").test(plugins),
				`${name}: ${plugins}`,
			);
		}
		const restarted = await piRoam("restart");
		check(/^Pi Roam on /m.test(restarted), `pi-roam restarted: ${restarted}`);
		check((await piRoam("stop")).trim() === "stopped", "pi-roam stop did not stop it");
	} finally {
		await piRoam("stop", "--wait", "1").catch(() => undefined);
		trialPlugins.close();
	}

	// Pi Roam's release test against the build, on its Node, with test:release's flags. Skipped: "under a nested install
	// too" installs the build's package.json again, and the build has none; "`pi-roam plugin new --release`"
	// makes a plugin against a local release's tarballs (`install/package.json` beside them), which the build is not;
	// "forks a session's worker" finds the server's children through /proc, which only Linux has (the worker ran above).
	const skipped = [
		"under a nested install too",
		"own `pi-roam plugin new --release`",
		...(process.platform === "linux" ? [] : ["forks a session's worker"]),
	];
	await bounded(
		node,
		[
			"--conditions=source",
			"--disable-warning=ExperimentalWarning",
			"--test",
			"--test-concurrency=1",
			"--test-timeout=900000",
			"--test-force-exit",
			...skipped.map((name) => `--test-skip-pattern=${name}`),
			"test/release/release.test.ts",
		],
		{
			cwd: ROAM,
			env: {
				...env,
				PATH: `${join(build, "node", "bin")}:/usr/bin:/bin:/usr/sbin:/sbin`,
				PI_ROAM_RELEASE: await realpath(build),
			},
			seconds: 1800,
		},
	);
	await rm(scratch, { recursive: true, force: true });
	console.log(`install-trial: the release test passed against ${build}`);
}
