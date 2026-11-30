import { afterEach, describe, expect, it, vi } from "vitest";
import { CodemodeSandbox, InlineCodemodeSandbox, loadQuickJSWasm } from "../src/index.ts";

afterEach(() => {
	vi.restoreAllMocks();
});

describe("names of earlier versions", () => {
	it("loads the module with loadQuickJSWasm(), without a warning", async () => {
		const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
		const sandbox = new CodemodeSandbox({ wasm: loadQuickJSWasm() });
		await loadQuickJSWasm();
		try {
			expect(await sandbox.execute("return 1 + 1")).toMatchObject({ ok: true, value: 2 });
		} finally {
			await sandbox.close();
		}
		expect(warn).not.toHaveBeenCalled();
	});
});

describe("the deprecated sandbox API", () => {
	it("registers and unregisters tools between executions", async () => {
		vi.spyOn(process, "emitWarning").mockImplementation(() => {});
		const sandbox = new CodemodeSandbox();
		const echo = { name: "echo", execute: (args: unknown) => args };
		sandbox.registerTool(echo);
		expect(() => sandbox.registerTool(echo)).toThrow(/already registered/);
		expect(sandbox.tools.map((tool) => tool.name)).toEqual(["echo"]);
		try {
			expect(await sandbox.execute("return await tools.echo('a')")).toMatchObject({ ok: true, value: "a" });
			expect(sandbox.unregisterTool("echo")).toBe(true);
			expect(await sandbox.execute("return 'echo' in tools")).toMatchObject({ ok: true, value: false });
		} finally {
			await sandbox.close();
		}
	});
});

describe("QuickJS's module given as `wasm`", () => {
	/** The smallest module that looks like QuickJS's: it exports `JS_GetVersion`. */
	const quickjsLike = new WebAssembly.Module(
		new Uint8Array([
			0x00,
			0x61,
			0x73,
			0x6d,
			0x01,
			0x00,
			0x00,
			0x00,
			0x01,
			0x04,
			0x01,
			0x60,
			0x00,
			0x00,
			0x03,
			0x02,
			0x01,
			0x00,
			0x07,
			0x11,
			0x01,
			0x0d,
			...new TextEncoder().encode("JS_GetVersion"),
			0x00,
			0x00,
			0x0a,
			0x04,
			0x01,
			0x02,
			0x00,
			0x0b,
		]),
	);

	it("runs on djs's own module instead, warning once", async () => {
		const warn = vi.spyOn(process, "emitWarning").mockImplementation(() => {});
		for (const sandbox of [
			new CodemodeSandbox({ wasm: quickjsLike }),
			new InlineCodemodeSandbox({ wasm: quickjsLike }),
		]) {
			try {
				expect(await sandbox.execute("return 1 + 1")).toMatchObject({ ok: true, value: 2 });
			} finally {
				await sandbox.close();
			}
		}
		const messages = warn.mock.calls.map(([message]) => String(message));
		expect(messages.filter((message) => /QuickJS's module.*djs's own module/.test(message))).toHaveLength(1);
	});
});
