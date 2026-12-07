import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getWindowsJobHelperPath } from "../src/config.ts";
import { type ProcessTree, spawnProcessTree } from "../src/utils/shell.ts";

// The usable-helper check runs once per process, so these tests have their own file: security software can quarantine
// or block pi-job.exe after that check passed. Commands must then run without it instead of failing, and a failure
// caused by one command must not turn the helper off for the next.
describe.skipIf(process.platform !== "win32")("spawnProcessTree when pi-job.exe becomes unusable", () => {
	let packageDir: string;
	let helper: string;
	let original: string;

	beforeAll(() => {
		original = getWindowsJobHelperPath();
		packageDir = mkdtempSync(join(tmpdir(), "pi-job-unusable-later-"));
		const prebuilds = join(packageDir, "native", "win32", "prebuilds", `win32-${process.arch}`);
		mkdirSync(prebuilds, { recursive: true });
		helper = join(prebuilds, "pi-job.exe");
		copyFileSync(original, helper);
	});

	afterAll(() => {
		rmSync(packageDir, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
	});

	function run(code: number, cwd?: string): ProcessTree {
		return spawnProcessTree(process.execPath, ["-e", `process.exit(${code})`], {
			cwd,
			stdio: "ignore",
			windowsHide: true,
		});
	}

	// Security software can hold a just-written or just-run executable for a moment.
	async function restore(): Promise<void> {
		for (let attempt = 0; ; attempt++) {
			try {
				copyFileSync(original, helper);
				return;
			} catch (error) {
				if (attempt >= 50 || (error as NodeJS.ErrnoException).code !== "EBUSY") throw error;
				await new Promise((resolve) => setTimeout(resolve, 100));
			}
		}
	}

	async function expectExit(tree: ProcessTree, code: number, spawnfile: string): Promise<void> {
		expect(tree.child.spawnfile).toBe(spawnfile);
		expect(await new Promise((resolve) => tree.child.once("exit", resolve))).toBe(code);
	}

	it("runs commands directly while the helper is missing or blocked, and keeps it after a command's own failure", async () => {
		// Stubbed in the test: the config unstubs environment variables before each test.
		vi.stubEnv("PI_PACKAGE_DIR", packageDir);
		await expectExit(run(4), 4, helper);

		// Quarantined after the first check: checked again for every command.
		rmSync(helper);
		await expectExit(run(5), 5, process.execPath);
		await restore();
		await expectExit(run(6), 6, helper);

		// A working directory that does not exist fails this command only.
		const failed = run(7, join(packageDir, "missing"));
		expect(await new Promise((resolve) => failed.child.once("error", resolve))).toMatchObject({ code: "ENOENT" });
		await expectExit(run(8), 8, helper);

		// Present but not runnable: Windows refuses it synchronously (spawn UNKNOWN), and it is not used again.
		writeFileSync(helper, "not an executable");
		await expectExit(run(9), 9, process.execPath);
		await restore();
		await expectExit(run(10), 10, process.execPath);
	});
});
