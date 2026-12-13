import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { cacheShellConfig, type ShellConfig } from "../src/utils/shell.ts";

let dir: string | undefined;

afterEach(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
	dir = undefined;
});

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

describe("cacheShellConfig", () => {
	it("looks up once while the found shell exists", () => {
		dir = mkdtempSync(join(tmpdir(), "pi-shell-cache-"));
		const shell = join(dir, "shell");
		writeFileSync(shell, "");
		const lookup = countingLookup(shell);
		const resolve = cacheShellConfig(lookup.resolve);

		expect(resolve().shell).toBe(shell);
		expect(resolve()).toBe(resolve());
		expect(lookup.calls).toBe(1);
	});

	it("looks up again once the found shell is gone", () => {
		dir = mkdtempSync(join(tmpdir(), "pi-shell-cache-"));
		const shell = join(dir, "shell");
		writeFileSync(shell, "");
		const lookup = countingLookup(shell);
		const resolve = cacheShellConfig(lookup.resolve);
		resolve();

		rmSync(shell);
		resolve();
		resolve();
		expect(lookup.calls).toBe(3);
	});

	it("does not keep a failed lookup", () => {
		dir = mkdtempSync(join(tmpdir(), "pi-shell-cache-"));
		const shell = join(dir, "shell");
		writeFileSync(shell, "");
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
});
