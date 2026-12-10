// `pi-env paths`, and where the agent keeps its files (docs/agent.md, "Files"): the platform's directories, or
// `~/.pi/env` on a machine enrolled there. A temporary home: nothing of the real home is read or written.

import { spawn } from "node:child_process";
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
const expected = envPathsOn(process.platform, env, home);

function cli(args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
	return new Promise((done) => {
		const child = spawn(daemon, args, { env, stdio: ["ignore", "pipe", "pipe"] });
		let stdout = "";
		let stderr = "";
		child.stdout.on("data", (chunk: Buffer) => {
			stdout += chunk.toString("utf8");
		});
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		child.on("close", (code) => done({ code: code ?? -1, stdout, stderr }));
	});
}

describe.skipIf(process.platform === "win32")("pi-env paths", () => {
	it("prints the platform's directories, or the one --state directory", async () => {
		const json = await cli(["paths", "--json"]);
		expect(json.code, json.stderr).toBe(0);
		expect(JSON.parse(json.stdout)).toEqual(expected);
		const lines = await cli(["paths"]);
		expect(lines.stdout).toBe(`data   ${expected.data}\nstate  ${expected.state}\ntools  ${expected.tools}\n`);
		const one = join(home, "one");
		expect(JSON.parse((await cli(["paths", "--state", one, "--json"])).stdout)).toEqual({
			data: one,
			state: one,
			tools: expected.tools,
		});
		expect(existsSync(expected.data)).toBe(false);
	});
});

describe.skipIf(process.platform === "win32")("a machine enrolled in ~/.pi/env", () => {
	it("keeps every file there, as if --state ~/.pi/env were given", async () => {
		const old = join(home, ".pi", "env");
		mkdirSync(old, { recursive: true });
		const config = { gateway: "https://radius.example", serverId: "s", organizationId: "o", principalId: "p" };
		writeFileSync(join(old, "agent.json"), JSON.stringify(config));
		writeFileSync(
			join(old, "credentials.json"),
			JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }),
		);
		try {
			expect(JSON.parse((await cli(["paths", "--json"])).stdout)).toEqual({
				data: old,
				state: old,
				tools: expected.tools,
			});
			const status = await cli(["status"]);
			expect(status.code, status.stderr).toBe(0);
			expect(JSON.parse(status.stdout)).toMatchObject({
				enrolled: true,
				dataDir: old,
				stateDir: old,
				serverId: "s",
			});
			expect(existsSync(expected.data)).toBe(false);
		} finally {
			rmSync(join(home, ".pi"), { recursive: true, force: true });
		}
	});
});
