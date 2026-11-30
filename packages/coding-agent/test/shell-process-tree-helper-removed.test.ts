import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { getWindowsJobHelperPath } from "../src/config.ts";
import { spawnProcessTree } from "../src/utils/shell.ts";

// The usable-helper check runs once per process, so this test has its own file: security software can quarantine
// pi-job.exe after that check passed. Commands must then run without it instead of failing with ENOENT.
describe.skipIf(process.platform !== "win32")("spawnProcessTree after pi-job.exe was removed", () => {
	let packageDir: string;
	let helper: string;

	beforeAll(() => {
		const original = getWindowsJobHelperPath();
		packageDir = mkdtempSync(join(tmpdir(), "pi-job-removed-"));
		const prebuilds = join(packageDir, "native", "win32", "prebuilds", `win32-${process.arch}`);
		mkdirSync(prebuilds, { recursive: true });
		helper = join(prebuilds, "pi-job.exe");
		copyFileSync(original, helper);
	});

	afterAll(() => {
		rmSync(packageDir, { recursive: true, force: true, maxRetries: 50, retryDelay: 100 });
	});

	it("runs later commands directly", async () => {
		// Stubbed in the test: the config unstubs environment variables before each test.
		vi.stubEnv("PI_PACKAGE_DIR", packageDir);
		const first = spawnProcessTree(process.execPath, ["-e", "process.exit(4)"], {
			stdio: "ignore",
			windowsHide: true,
		});
		expect(first.kind).toBe("job");
		expect(await new Promise((resolve) => first.child.once("exit", resolve))).toBe(4);

		rmSync(helper);
		const second = spawnProcessTree(process.execPath, ["-e", "process.exit(5)"], {
			stdio: "ignore",
			windowsHide: true,
		});
		expect(second.kind).toBe("taskkill");
		expect(await new Promise((resolve) => second.child.once("exit", resolve))).toBe(5);
	});
});
