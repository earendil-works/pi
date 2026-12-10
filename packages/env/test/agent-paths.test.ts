// `pi-env paths`, and where the agent keeps its files (docs/agent.md, "Files"): the platform's directories, the
// `--state` directory, or `~/.pi/env` on a machine enrolled there. A temporary home: nothing of the real home is read
// or written.

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { envPathsOn } from "../src/paths.ts";
import { daemon } from "./daemon.ts";

const home = mkdtempSync(join(tmpdir(), "pi-env-paths-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));

/** The environment of every run: the temporary home, and the variables that place files pointing into it. */
const env = {
	...process.env,
	HOME: home,
	XDG_DATA_HOME: join(home, "xdg-data"),
	XDG_STATE_HOME: join(home, "xdg-state"),
};
const platform = envPathsOn(process.platform, env, home);
const old = join(home, ".pi", "env");

/** Run the daemon; its stdout parsed as JSON. */
function cli(args: string[]): unknown {
	const run = spawnSync(daemon, args, { env, encoding: "utf8" });
	expect(run.status, run.stderr).toBe(0);
	return JSON.parse(run.stdout);
}

/** A machine enrolled in `~/.pi/env`. */
function enrollInOld(): void {
	mkdirSync(old, { recursive: true });
	const config = { gateway: "https://radius.example", serverId: "s", organizationId: "o", principalId: "p" };
	writeFileSync(join(old, "agent.json"), JSON.stringify(config));
	writeFileSync(
		join(old, "credentials.json"),
		JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }),
	);
}

describe.skipIf(process.platform === "win32")("where the agent keeps its files", () => {
	const one = join(home, "one");
	for (const { name, args, enrolled, data, state } of [
		{ name: "a new machine: the platform's directories", args: [], enrolled: false, ...platform },
		{ name: "--state: that one directory", args: ["--state", one], enrolled: false, data: one, state: one },
		{ name: "a machine enrolled in ~/.pi/env: that one directory", args: [], enrolled: true, data: old, state: old },
	])
		it(name, () => {
			if (enrolled) enrollInOld();
			try {
				expect(cli(["paths", "--json", ...args])).toEqual({ data, state, tools: platform.tools });
				expect(cli(["status", ...args])).toMatchObject({ enrolled, dataDir: data, stateDir: state });
				expect(existsSync(platform.data), "nothing is made in the platform's directories").toBe(false);
			} finally {
				rmSync(join(home, ".pi"), { recursive: true, force: true });
			}
		});

	it("prints one line per directory without --json", () => {
		const run = spawnSync(daemon, ["paths"], { env, encoding: "utf8" });
		expect(run.stdout).toBe(`data   ${platform.data}\nstate  ${platform.state}\ntools  ${platform.tools}\n`);
	});
});
