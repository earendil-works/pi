import { accessSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, win32 } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cacheShellConfig, type ShellConfig } from "../src/utils/shell.ts";

const platformDescriptor = Object.getOwnPropertyDescriptor(process, "platform")!;
let dir: string | undefined;

afterEach(() => {
	Object.defineProperty(process, "platform", platformDescriptor);
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = undefined;
});

function setPlatform(platform: NodeJS.Platform): void {
	Object.defineProperty(process, "platform", { configurable: true, value: platform });
}

/** A lookup that finds `shell` and counts its calls. */
function countingLookup(shell: string) {
	const lookup = {
		calls: 0,
		resolve: (): ShellConfig => {
			lookup.calls++;
			return { shell, args: ["-c"] };
		},
	};
	return lookup;
}

function createShellFile(): string {
	dir = mkdtempSync(join(tmpdir(), "pi-shell-cache-"));
	const shell = join(dir, "shell");
	writeFileSync(shell, "");
	return shell;
}

// The Store (MSIX) PowerShell is an app execution alias: a reparse point that existsSync() rejects but runs.
const msixPwsh = win32.join(
	process.env.LOCALAPPDATA ?? "",
	"Microsoft",
	"WindowsApps",
	"Microsoft.PowerShell_8wekyb3d8bbwe",
	"pwsh.exe",
);
const hasMsixPwsh =
	process.platform === "win32" &&
	(() => {
		try {
			accessSync(msixPwsh);
			return true;
		} catch {
			return false;
		}
	})();

describe("cacheShellConfig on Windows", () => {
	it("looks up once while the found shell exists", () => {
		setPlatform("win32");
		const lookup = countingLookup(createShellFile());
		const resolve = cacheShellConfig(lookup.resolve);

		expect(resolve()).toBe(resolve());
		expect(lookup.calls).toBe(1);
	});

	it("looks up again once the found shell is gone", () => {
		setPlatform("win32");
		const shell = createShellFile();
		const lookup = countingLookup(shell);
		const resolve = cacheShellConfig(lookup.resolve);
		resolve();

		rmSync(shell);
		resolve();
		resolve();
		expect(lookup.calls).toBe(3);
	});

	it("does not keep a failed lookup", () => {
		setPlatform("win32");
		const shell = createShellFile();
		let calls = 0;
		const resolve = cacheShellConfig(() => {
			calls++;
			if (calls === 1) throw new Error("No shell found");
			return { shell, args: ["-c"] };
		});

		expect(() => resolve()).toThrow("No shell found");
		expect(resolve().shell).toBe(shell);
		resolve();
		expect(calls).toBe(2);
	});

	it.runIf(hasMsixPwsh)("keeps a Store (MSIX) PowerShell alias", () => {
		const lookup = countingLookup(msixPwsh);
		const resolve = cacheShellConfig(lookup.resolve);

		resolve();
		resolve();
		expect(lookup.calls).toBe(1);
	});
});

describe("cacheShellConfig elsewhere", () => {
	it.each(["linux", "darwin"] as const)("looks up on every call on %s", (platform) => {
		setPlatform(platform);
		const lookup = countingLookup(createShellFile());
		const resolve = cacheShellConfig(lookup.resolve);

		resolve();
		resolve();
		expect(lookup.calls).toBe(2);
	});
});
