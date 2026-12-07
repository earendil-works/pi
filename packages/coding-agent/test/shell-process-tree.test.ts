import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { accessSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { getWindowsJobHelperPath } from "../src/config.ts";
import { spawnProcessTree } from "../src/utils/shell.ts";

// A command that starts a background node process, prints its pid, and then exits or keeps running. On Unix the
// background process must not be detached (setsid would move it out of the process group). On Windows it must be:
// libuv puts non-detached children into a job of the command's own that kills them when the command exits, which
// shells such as Git Bash do not do. Detached Windows processes still stay in pi's job object.
function backgroundScript(then: "exit 3" | "stay"): string {
	return [
		'const { spawn } = require("node:child_process");',
		'const options = { stdio: "ignore", detached: process.platform === "win32" };',
		'const background = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], options);',
		"background.unref();",
		'process.stdout.write(background.pid + "\\n");',
		then === "exit 3" ? "process.exit(3);" : "setInterval(() => {}, 1000);",
	].join("\n");
}

function isAlive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

async function waitUntil(condition: () => boolean, timeoutMs = 10_000): Promise<boolean> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (condition()) return true;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	return condition();
}

function readFirstLine(child: ChildProcess): Promise<string> {
	return new Promise((resolve, reject) => {
		let output = "";
		child.stdout?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
			const newline = output.indexOf("\n");
			if (newline >= 0) resolve(output.slice(0, newline).trim());
		});
		child.once("error", reject);
		// Does nothing after a line arrived; before that, the child ended without printing one.
		child.once("exit", (code) => reject(new Error(`exited with code ${code} before printing a line`)));
	});
}

function countProcesses(imagePrefix: string): number {
	const output = execFileSync("tasklist", ["/FI", `IMAGENAME eq ${imagePrefix}*`, "/NH"], { encoding: "utf8" });
	return output.split(/\r?\n/).filter((line) => line.toLowerCase().startsWith(imagePrefix)).length;
}

// existsSync rejects app execution aliases such as the Store's pwsh.exe (nodejs/node#36790).
function aliasExists(path: string): boolean {
	try {
		accessSync(path);
		return true;
	} catch {
		return false;
	}
}

function waitForExit(child: ChildProcess): Promise<number | null> {
	return new Promise((resolve) => child.once("exit", (code) => resolve(code)));
}

describe("spawnProcessTree", () => {
	it("passes arguments through unchanged and reports the command's exit code", async () => {
		const args = ["a b", 'q"uote', "trailing\\", "", "%PATH%"];
		const tree = spawnProcessTree(
			process.execPath,
			["-e", "process.stdout.write(JSON.stringify(process.argv.slice(1))); process.exit(7)", ...args],
			{ stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
		);
		let output = "";
		tree.child.stdout?.on("data", (chunk: Buffer) => {
			output += chunk.toString();
		});
		expect(await waitForExit(tree.child)).toBe(7);
		expect(JSON.parse(output)).toEqual(args);
	});

	// #11613: Windows could not kill background processes once the shell had exited.
	it("leaves background processes running after the command exits and kills them later", async () => {
		const tree = spawnProcessTree(process.execPath, ["-e", backgroundScript("exit 3")], {
			stdio: ["ignore", "pipe", "ignore"],
			windowsHide: true,
		});
		const exit = waitForExit(tree.child);
		const backgroundPid = Number(await readFirstLine(tree.child));
		expect(await exit).toBe(3);
		await new Promise((resolve) => setTimeout(resolve, 300));
		expect(isAlive(backgroundPid)).toBe(true);

		tree.kill();
		expect(await waitUntil(() => !isAlive(backgroundPid))).toBe(true);
	});

	it("keeps a holder running from the temp directory while background processes run", async () => {
		const tree = spawnProcessTree(process.execPath, ["-e", backgroundScript("exit 3")], {
			stdio: ["ignore", "pipe", "ignore"],
			windowsHide: true,
		});
		const exit = waitForExit(tree.child);
		const backgroundPid = Number(await readFirstLine(tree.child));
		await exit;
		if (process.platform === "win32") {
			// A holder running from the installed pi-job.exe would keep pi's installation from being replaced.
			expect(await waitUntil(() => countProcesses("pi-job-holder") > 0)).toBe(true);
		}
		tree.kill();
		expect(await waitUntil(() => !isAlive(backgroundPid))).toBe(true);
	});

	it("kills the command and its background processes while the command runs", async () => {
		const tree = spawnProcessTree(process.execPath, ["-e", backgroundScript("stay")], {
			stdio: ["ignore", "pipe", "ignore"],
			windowsHide: true,
		});
		const exit = waitForExit(tree.child);
		const backgroundPid = Number(await readFirstLine(tree.child));
		expect(isAlive(backgroundPid)).toBe(true);

		tree.kill();
		await exit;
		expect(await waitUntil(() => !isAlive(backgroundPid))).toBe(true);
	});

	// Windows starts the children of a Store (MSIX) app outside every job unless pi-job keeps them in the app's
	// package environment. Both cases: while the Store's pwsh runs, and after it exited.
	const storePwsh = `${process.env.LOCALAPPDATA}\\Microsoft\\WindowsApps\\pwsh.exe`;
	it.skipIf(process.platform !== "win32" || !aliasExists(storePwsh)).each([
		["while it runs", "Start-Sleep 30", storePwsh],
		["after it exited", "exit 0", storePwsh],
		// A shellPath may use forward slashes.
		["after it exited, started by a path with forward slashes", "exit 0", storePwsh.replaceAll("\\", "/")],
	])(
		"kills what the Store's pwsh started %s",
		async (_when, then, shell) => {
			const command = [
				"$p = Start-Process -NoNewWindow -PassThru -RedirectStandardOutput NUL ping -ArgumentList '-n','60','127.0.0.1'",
				"[Console]::Out.WriteLine($p.Id)",
				then,
			].join("; ");
			const tree = spawnProcessTree(shell, ["-NoProfile", "-NonInteractive", "-Command", command], {
				stdio: ["ignore", "pipe", "ignore"],
				windowsHide: true,
			});
			const exit = waitForExit(tree.child);
			const pingPid = Number(await readFirstLine(tree.child));
			try {
				expect(isAlive(pingPid)).toBe(true);
				if (then === "exit 0") await exit;

				tree.kill();
				await exit;
				expect(await waitUntil(() => !isAlive(pingPid))).toBe(true);
			} finally {
				if (isAlive(pingPid)) process.kill(pingPid);
			}
		},
		20_000,
	);

	// A background process that redirected its own output must not keep pi's pipes open: pi would wait for it, and a
	// timeout would kill it although the command succeeded. Node's direct spawn passes the shell its standard
	// handles only, so pi-job must as well.
	const gitBash = `${process.env.ProgramFiles}\\Git\\bin\\bash.exe`;
	it.skipIf(process.platform !== "win32" || !aliasExists(gitBash))(
		"closes pi's pipes when only a redirected background process is left",
		async () => {
			const tree = spawnProcessTree(gitBash, ["-c", "sleep 5 </dev/null >/dev/null 2>&1 & echo started"], {
				stdio: ["ignore", "pipe", "pipe"],
				windowsHide: true,
			});
			tree.child.stdout?.resume();
			tree.child.stderr?.resume();
			const closed = new Promise<boolean>((resolve) => tree.child.once("close", () => resolve(true)));
			try {
				expect(await Promise.race([closed, new Promise((resolve) => setTimeout(() => resolve(false), 3000))])).toBe(
					true,
				);
			} finally {
				tree.kill();
			}
		},
		10_000,
	);
});

describe.skipIf(process.platform !== "win32")("pi-job.exe", () => {
	it("runs the command without a job when the job name is taken", async () => {
		const helper = getWindowsJobHelperPath();
		const name = `pi-test-${process.pid}-taken`;
		// The command prints a line once it runs, which is after pi-job put it in the job.
		const first = spawn(
			helper,
			["run", name, process.execPath, "-e", "console.log('ready'); setInterval(() => {}, 1000)"],
			{ stdio: ["ignore", "pipe", "ignore"], windowsHide: true },
		);
		try {
			expect(await readFirstLine(first)).toBe("ready");
			const second = spawn(helper, ["run", name, process.execPath, "-e", "process.exit(4)"], {
				stdio: "ignore",
				windowsHide: true,
			});
			expect(await waitForExit(second)).toBe(4);
		} finally {
			// Exits with 1 when the job is already gone; the test's own assertion reports why.
			spawnSync(helper, ["terminate", name]);
			if (first.exitCode === null) await waitForExit(first);
		}
	});
});
