import type * as childProcess from "node:child_process";
import { tmpdir } from "node:os";
import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ spawn: vi.fn() }));

vi.mock("child_process", async (importOriginal) => ({
	...(await importOriginal<typeof childProcess>()),
	spawn: mocks.spawn,
}));

vi.mock("../src/utils/tools-manager.ts", () => ({
	ensureTool: async () => "rg",
}));

import type { ExtensionToolContext } from "../src/core/extensions/types.ts";
import { createGrepToolDefinition } from "../src/core/tools/grep.ts";

describe("grep abort before ripgrep starts", () => {
	it("does not start ripgrep after an abort while it looks up the path's spellings", async () => {
		const controller = new AbortController();
		const def = createGrepToolDefinition(tmpdir(), {
			operations: {
				isDirectory: async () => {
					controller.abort();
					throw Object.assign(new Error("missing"), { code: "ENOENT" });
				},
			},
		});
		await expect(
			def.execute("call-1", { pattern: "a", path: "meeting\u3000notes" }, controller.signal, undefined, {
				cwd: tmpdir(),
			} as ExtensionToolContext),
		).rejects.toThrow("Operation aborted");
		expect(mocks.spawn).not.toHaveBeenCalled();
	});
});
