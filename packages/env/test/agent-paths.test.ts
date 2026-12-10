// `pi-env paths` and the move of the old layout (`~/.pi/env`) to the platform's directories (docs/paths.md), with a
// temporary home: nothing of the real home is read or written. The old enrollment records no service (`none`), so no
// service manager is asked anything.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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

describe.skipIf(process.platform === "win32")("the move from ~/.pi/env", () => {
	const old = join(home, ".pi", "env");

	/** An old layout enrolled without a service (`none`) and with no agent running. */
	function oldLayout(): void {
		mkdirSync(join(old, "bin"), { recursive: true });
		const config = {
			gateway: "https://radius.example",
			serverId: "server-1",
			organizationId: "org",
			principalId: "owner",
			publicOrigin: null,
			name: "box",
			service: { kind: "none", name: "pi-env" },
		};
		writeFileSync(join(old, "agent.json"), JSON.stringify(config));
		writeFileSync(
			join(old, "credentials.json"),
			JSON.stringify({ access_token: "a", refresh_token: "r", expires_at: 1 }),
			{ mode: 0o600 },
		);
		writeFileSync(join(old, "forwards.json"), JSON.stringify({ forwards: [] }));
		writeFileSync(join(old, "status.json"), JSON.stringify({ relay: "stopped" }));
		writeFileSync(join(old, "agent.log"), "old log\n");
		writeFileSync(join(old, "bin", "pi-env"), "binary", { mode: 0o755 });
	}

	it("reports the old enrollment and the move's problem when the move fails, as an ordinary status", async () => {
		oldLayout();
		// The data directory cannot be made: a file stands where its parent would be.
		mkdirSync(dirname(dirname(expected.data)), { recursive: true });
		writeFileSync(dirname(expected.data), "");
		try {
			const status = await cli(["status"]);
			expect(status.code, status.stderr).toBe(0);
			const report = JSON.parse(status.stdout) as Record<string, unknown>;
			expect(report).toMatchObject({ enrolled: true, dataDir: old, stateDir: old, serverId: "server-1" });
			expect(report.moveError).toContain(dirname(expected.data));
			expect(existsSync(join(old, "agent.json"))).toBe(true);
		} finally {
			rmSync(dirname(expected.data));
		}
	});

	it("moves the files of the old directory to the data and state directories at the first command", async () => {
		oldLayout();
		const status = await cli(["status"]);
		expect(status.code, status.stderr).toBe(0);
		expect(status.stderr).toContain(`Moved ${old}`);
		expect(status.stderr).toContain("Start the agent from its new place with:");
		expect(JSON.parse(status.stdout)).toMatchObject({
			enrolled: true,
			dataDir: expected.data,
			stateDir: expected.state,
			serverId: "server-1",
			service: { kind: "none", name: "pi-env", state: "stopped" },
			relay: { relay: "stopped" },
		});
		expect(existsSync(old)).toBe(false);
		for (const name of ["agent.json", "credentials.json", "forwards.json"]) {
			expect(existsSync(join(expected.data, name)), name).toBe(true);
		}
		// The old binary would look for its files in ~/.pi/env: the running one takes its place.
		expect(readFileSync(join(expected.data, "bin", "pi-env")).equals(readFileSync(daemon))).toBe(true);
		expect(existsSync(join(expected.data, "moving.json"))).toBe(false);
		expect(readFileSync(join(expected.state, "agent.log"), "utf8")).toBe("old log\n");
		expect(existsSync(join(expected.state, "status.json"))).toBe(true);
		expect(statSync(join(expected.data, "credentials.json")).mode & 0o777).toBe(0o600);
		expect(statSync(expected.data).mode & 0o777).toBe(0o700);
		expect(statSync(expected.state).mode & 0o777).toBe(0o700);

		// Moved once.
		const again = await cli(["status"]);
		expect(again.stderr).not.toContain("Moved");
		expect(JSON.parse(again.stdout)).toMatchObject({ enrolled: true, serverId: "server-1" });
	});
});
