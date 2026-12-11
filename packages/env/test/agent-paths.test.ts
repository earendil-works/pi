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

/**
 * The environment of every run: the temporary home, and XDG variables pointing into it, which pi-env follows nowhere
 * (docs/paths.md): its folders are the defaults below the home.
 */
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

/** A machine enrolled in `dir`: `~/.pi/env` or the platform's data directory. */
function enrollIn(dir: string): void {
	mkdirSync(dir, { recursive: true });
	const config = { gateway: "https://radius.example", serverId: "s", organizationId: "o", principalId: "p" };
	writeFileSync(join(dir, "agent.json"), JSON.stringify(config));
	writeFileSync(
		join(dir, "credentials.json"),
		JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }),
	);
}

describe.skipIf(process.platform === "win32")("where the agent keeps its files", () => {
	const one = join(home, "one");
	const cases: readonly {
		readonly name: string;
		readonly args: readonly string[];
		readonly enrolledIn: readonly string[];
		readonly data: string;
		readonly state: string;
	}[] = [
		{ name: "a new machine: the platform's directories", args: [], enrolledIn: [], ...platform },
		{ name: "--state: that one directory", args: ["--state", one], enrolledIn: [], data: one, state: one },
		{
			name: "a machine enrolled in ~/.pi/env: that one directory",
			args: [],
			enrolledIn: [old],
			data: old,
			state: old,
		},
		// An older pi-env enrolling in ~/.pi/env later never moves the machine off its enrollment.
		{
			name: "a machine enrolled in both: the platform's directories",
			args: [],
			enrolledIn: [platform.data, old],
			...platform,
		},
	];
	for (const { name, args, enrolledIn, data, state } of cases)
		it(name, () => {
			for (const dir of enrolledIn) enrollIn(dir);
			try {
				const enrolled = enrolledIn.length > 0;
				expect(cli(["paths", "--json", ...args])).toEqual({ data, state, tools: platform.tools });
				expect(cli(["status", ...args])).toMatchObject({ enrolled, dataDir: data, stateDir: state });
				if (!enrolledIn.includes(platform.data)) {
					expect(existsSync(platform.data), "nothing is made in the platform's directories").toBe(false);
				}
			} finally {
				for (const dir of [join(home, ".pi"), platform.data, platform.state]) {
					rmSync(dir, { recursive: true, force: true });
				}
			}
		});

	it("prints one line per directory without --json", () => {
		const run = spawnSync(daemon, ["paths"], { env, encoding: "utf8" });
		expect(run.stdout).toBe(`data   ${platform.data}\nstate  ${platform.state}\ntools  ${platform.tools}\n`);
	});

	it("warns of each XDG variable it does not follow, on Linux and Android only, and not with --state", () => {
		const warned = (args: string[]) => spawnSync(daemon, args, { env, encoding: "utf8" }).stderr;
		if (process.platform === "darwin") {
			expect(warned(["paths"]), "macOS reads no variable").toBe("");
			return;
		}
		expect(warned(["paths"])).toBe(
			[
				`pi-env: warning: XDG_DATA_HOME is ${env.XDG_DATA_HOME}, but pi-env keeps its files below ${join(home, ".local", "share")} whatever it says, so that every shell and service finds them`,
				`pi-env: warning: XDG_STATE_HOME is ${env.XDG_STATE_HOME}, but pi-env keeps its files below ${join(home, ".local", "state")} whatever it says, so that every shell and service finds them`,
				"",
			].join("\n"),
		);
		expect(warned(["paths", "--state", join(home, "one")]), "no variable places a --state directory").toBe("");
	});
});
