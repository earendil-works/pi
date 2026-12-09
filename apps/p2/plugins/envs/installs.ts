// The machines p2 installed `pi-env agent` on over SSH: for each SSH environment, the host it reached (`target`) and the
// Radius server ID its install enrolled. Installing on that host again re-enrolls that machine only (radius-machines.ts
// `installAgent`), whatever the host says its agent is; an environment pointed at another host gets a new machine.
// `<data>/radius-installs.json`, in the private data directory.

import { join } from "node:path";
import { compile, obj, str } from "@earendil-works/pi-schema";
import { record } from "@p2/app/v1";
import { LockedFile, optionalText } from "@p2/app/v1/node";
import { RADIUS_SERVER_ID } from "./schema.ts";

/** An install: the SSH target it reached (`user@host:port`) and the server ID it enrolled. */
export type Install = { readonly target: string; readonly server: string };

const InstallsSchema = compile(record(obj({ target: str(), server: str({ pattern: RADIUS_SERVER_ID }) })));

/** The server ID p2's last install on SSH environment `name` enrolled, if it reached `target` as now. */
export async function installedServer(directory: string, name: string, target: string): Promise<string | undefined> {
	const installs = parse(await optionalText(installsPath(directory)));
	const install = Object.hasOwn(installs, name) ? installs[name] : undefined;
	return install?.target === target ? install.server : undefined;
}

/** Records the install on SSH environment `name` (`undefined`: forgets it). */
export async function recordInstall(directory: string, name: string, install: Install | undefined): Promise<void> {
	const file = new LockedFile(installsPath(directory));
	try {
		await file.withLockAsync(async (current) => {
			const installs = parse(current);
			if (install === undefined) {
				if (!Object.hasOwn(installs, name)) return { result: undefined };
				delete installs[name];
			} else installs[name] = install;
			return { result: undefined, next: `${JSON.stringify(installs, null, 2)}\n` };
		});
	} finally {
		await file.close();
	}
}

function installsPath(directory: string): string {
	return join(directory, "radius-installs.json");
}

/** The file's records; an empty, missing or damaged file has none (an install then enrolls a new machine). */
function parse(text: string | undefined): Record<string, Install> {
	if (!text?.trim()) return {};
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return {};
	}
	// The file is read back from disk: checked as any stored input.
	return InstallsSchema.check(value) ? value : {};
}
