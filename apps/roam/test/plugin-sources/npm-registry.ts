// An npm registry of a test's own (`npmRegistry`), which the npm of this process and its server asks from then on: Pi
// Roam's releases from the packages kept in the checkout, and packages a test writes. What was asked of it can be read,
// and it can go away and come back, as a network does.

import { execFile } from "node:child_process";
import { mkdir, readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { PI_ROAM_PACKAGE } from "../../src/plugin-sources/versions.ts";
import { haveReleased, RELEASED } from "../released-package.ts";
import { write } from "./sources-server.ts";

const run = promisify(execFile);

/** A registry (see the file's head). */
export type NpmRegistry = {
	/** The tarballs asked for, `<name>@<version>` each, in order. */
	readonly asked: readonly string[];
	/** Serves a package made of `files` (its `package.json` among them: name and version). */
	publish(files: Readonly<Record<string, string>>): Promise<void>;
	/** Lists `version` of Pi Roam alone, whose tarball can't be had. */
	announce(version: string): void;
	/** No registry answers from now, until `up`. */
	down(): void;
	up(): void;
	close(): Promise<void>;
};

/** A registry with Pi Roam's `releases`; `temp` makes its folders. Sets npm's environment of this process until closed. */
export async function npmRegistry(releases: readonly string[], temp: () => Promise<string>): Promise<NpmRegistry> {
	const dir = await temp();
	const asked: string[] = [];
	/** Each package's versions, by name: its manifest and tarball. */
	const packages = new Map<string, Map<string, { readonly manifest: object; readonly tarball: string | undefined }>>();
	const serve = async (folder: string, names: readonly string[]) => {
		// Without what Pi Roam itself depends on: npm asks for that of every version a plugin names, installed or not.
		const { dependencies: _left, ...manifest } = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
		const tarball = join(dir, `${manifest.name}-${manifest.version}.tgz`);
		await mkdir(dirname(tarball), { recursive: true });
		await run("tar", ["-czf", tarball, "-C", dirname(folder), ...names]);
		const versions = packages.get(manifest.name) ?? new Map();
		packages.set(manifest.name, versions.set(manifest.version, { manifest, tarball }));
	};
	await haveReleased(...releases);
	for (const version of releases)
		await serve(
			join(RELEASED, version),
			["package.json", "dist/plugins"].map((name) => `${version}/${name}`),
		);

	const server = createServer(async (request, response) => {
		const [name, version] = decodeURIComponent(request.url!.slice(1)).split("/-/");
		const found = packages.get(name!);
		if (found === undefined) return response.writeHead(404).end("{}");
		if (version !== undefined) {
			asked.push(`${name}@${version}`);
			const { tarball } = found.get(version)!;
			return tarball === undefined ? response.writeHead(404).end("{}") : response.end(await readFile(tarball));
		}
		const at = (each: string) => `http://127.0.0.1:${port}/${encodeURIComponent(name!)}/-/${each}`;
		const versions = [...found].map(([each, { manifest }]) => [each, { ...manifest, dist: { tarball: at(each) } }]);
		response.setHeader("content-type", "application/json");
		response.end(
			JSON.stringify({
				name,
				"dist-tags": { latest: [...found.keys()].at(-1) },
				versions: Object.fromEntries(versions),
			}),
		);
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const { port } = server.address() as AddressInfo;
	const before = { ...process.env };
	const up = () => {
		process.env.npm_config_registry = `http://127.0.0.1:${port}`;
	};
	up();
	// Its own cache: another test's registry may have had this one's port.
	process.env.npm_config_cache = join(dir, "cache");
	process.env.npm_config_fetch_retries = "0";
	return {
		asked,
		publish: async (files) => {
			const folder = join(await temp(), "package");
			await write(folder, files);
			await serve(folder, ["package"]);
		},
		announce: (version) => {
			const manifest = { name: PI_ROAM_PACKAGE, version };
			packages.set(PI_ROAM_PACKAGE, new Map([[version, { manifest, tarball: undefined }]]));
		},
		down: () => {
			// Nothing listens on port 1.
			process.env.npm_config_registry = "http://127.0.0.1:1";
		},
		up,
		close: async () => {
			for (const name of ["npm_config_registry", "npm_config_cache", "npm_config_fetch_retries"])
				if (before[name] === undefined) delete process.env[name];
				else process.env[name] = before[name];
			server.closeAllConnections();
			await new Promise((resolve) => server.close(resolve));
		},
	};
}

/** Pi Roam's package, as npm names it. */
export const PI_ROAM = (version: string) => `${PI_ROAM_PACKAGE}@${version}`;
