// One read-only release per run, shared by the command's two jobs and the tests of what ships. No previous build.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { cp, mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { promisify } from "node:util";
import { buildRelease, REPOSITORY, ROAM } from "../scripts/build-release.ts";
import { eventually } from "./until.ts";

let building: Promise<string> | undefined;
let own: string | undefined;

after(async () => {
	if (own !== undefined) await rm(own, { recursive: true, force: true });
});

/** The package as `npm pack` lists it, with a fresh `dist/`. Tests never edit it. */
export function packed(): Promise<string> {
	building ??= release();
	return building;
}

async function release(): Promise<string> {
	const job = process.env.PI_ROAM_TEST_JOB;
	if (job === undefined) {
		own = await mkdtemp(join(ROAM, ".packed-page-"));
		return pack(join(own, "package"));
	}
	// The runner removes its private folder after the last job. Only the job that made this directory
	// builds; the others must not see a partial package, even when the build fails.
	const dir = join(dirname(job), "release");
	const pkg = join(dir, "apps", "roam");
	const ready = join(dir, "ready");
	const failed = join(dir, "failed");
	if ((await mkdir(dir, { recursive: true })) === undefined) {
		await eventually(() => existsSync(ready) || existsSync(failed), Boolean);
		if (existsSync(failed)) throw new Error("another job failed to build the packed release");
		return pkg;
	}
	try {
		// Resolve dependencies as in the checkout, the package's own name through its own exports.
		await mkdir(pkg, { recursive: true });
		for (const [source, target] of [
			[REPOSITORY, dir],
			[ROAM, pkg],
		] as const) {
			const modules = join(source, "node_modules");
			if (existsSync(modules)) await symlink(modules, join(target, "node_modules"), "junction");
		}
		await pack(pkg);
		await mkdir(ready);
		return pkg;
	} catch (error) {
		await mkdir(failed);
		throw error;
	}
}

async function pack(pkg: string): Promise<string> {
	await buildRelease(join(pkg, "dist"));
	const listed = await promisify(execFile)("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
		cwd: ROAM,
		timeout: 120_000,
	});
	const [{ files }] = JSON.parse(listed.stdout) as [{ files: readonly { readonly path: string }[] }];
	for (const { path } of files) {
		if (path.split("/")[0] !== "dist") await cp(join(ROAM, path), join(pkg, path));
	}
	return pkg;
}
