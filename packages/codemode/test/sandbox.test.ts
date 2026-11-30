import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	CodemodeSandbox,
	type CodemodeSandboxBase,
	type CodemodeSandboxBaseOptions,
	type CodemodeTool,
	InlineCodemodeSandbox,
	RemoteCodemodeSandbox,
} from "../src/index.ts";
import { MAX_OUTPUT_CHARS, MAX_OUTPUT_ITEMS } from "../src/limits.ts";
import { inProcessRemote } from "./remote-support.ts";

/**
 * What crosses between the host and the VM (values, output, calls, store writes, aborts, deadlines) is tested against
 * each place a VM can run: a worker thread, the calling thread, and a remote served in process that structured-clones
 * every message, as Workers RPC would. What only the VM decides (formatting, checks, frozen built-ins) runs inline.
 */
const BACKENDS: Record<string, (options: CodemodeSandboxBaseOptions) => CodemodeSandboxBase> = {
	worker: (options) => new CodemodeSandbox(options),
	inline: (options) => new InlineCodemodeSandbox(options),
	remote: (options) => {
		const { remote } = inProcessRemote({ maxInterruptBudget: 1e8 });
		return new RemoteCodemodeSandbox({ ...options, remote: () => remote });
	},
};

let backend = "worker";
const sandboxes: CodemodeSandboxBase[] = [];

function newSandbox(options: CodemodeSandboxBaseOptions = {}): CodemodeSandboxBase {
	const sandbox = BACKENDS[backend](options);
	sandboxes.push(sandbox);
	return sandbox;
}

function createSandbox(tools: CodemodeTool[] = [], timeoutMs = 10_000): CodemodeSandboxBase {
	return newSandbox({ tools, timeoutMs });
}

afterEach(async () => {
	await Promise.all(sandboxes.splice(0).map((sandbox) => sandbox.close()));
});

const echo: CodemodeTool = { name: "echo", execute: (args) => args };

// Base64 of the leading bytes of each format. image() only inspects the signature.
const PNG = "iVBORw0KGgo=";
const JPEG = "/9j/4A==";
const GIF = "R0lGODlh";
const WEBP = "UklGRgAAAABXRUJQ";

describe.each(Object.keys(BACKENDS))("%s backend", (name) => {
	beforeEach(() => {
		backend = name;
	});

	describe("results and output", () => {
		it("returns the script's return value after a JSON round trip", async () => {
			const sandbox = createSandbox();
			expect(await sandbox.execute("return { a: 1, b: [true, 'x'], d: new Date(0) }")).toMatchObject({
				ok: true,
				value: { a: 1, b: [true, "x"], d: "1970-01-01T00:00:00.000Z" },
				output: [],
				calls: [],
			});
			expect(await sandbox.execute("")).toMatchObject({ ok: true, value: undefined });
			expect(await sandbox.execute("return 10n")).toMatchObject({
				ok: false,
				error: { kind: "script", name: "TypeError" },
			});
		});

		it("points an error of text(), image(), or store() at the script's line, caught or not", async () => {
			const sandbox = createSandbox();
			const caught = await sandbox.execute(`function f() {
				store("big", 1n);
			}
			try { f(); } catch (error) { return error.stack; }`);
			expect(caught).toMatchObject({ ok: true, value: expect.stringMatching(/^ {4}at f \(codemode\.js:2:\d+\)\n/) });
			const uncaught = await sandbox.execute(`function f() {
				image("https://example.com/x.png");
			}
			f();`);
			expect(uncaught).toMatchObject({
				ok: false,
				error: {
					kind: "script",
					stack: expect.stringMatching(/^TypeError: remote image URLs .*\n {4}at f \(codemode\.js:2:\d+\)\n/),
				},
			});
		});

		it("keeps local time in UTC, whatever the host's time zone", async () => {
			const saved = process.env.TZ;
			process.env.TZ = "Europe/Vienna";
			try {
				const sandbox = createSandbox();
				// July: Vienna is two hours ahead then, one in January; the script sees UTC both times.
				const result = await sandbox.execute(`const july = new Date(Date.UTC(2026, 6, 1, 12));
					return [july.getHours(), july.getTimezoneOffset(), new Date(2026, 0, 15).getTimezoneOffset(),
						new Date("2026-07-01T12:00:00").toISOString(), july.toString()];`);
				expect(result).toMatchObject({
					ok: true,
					value: [12, 0, 0, "2026-07-01T12:00:00.000Z", expect.stringContaining("12:00:00 GMT+0000")],
				});
			} finally {
				if (saved === undefined) delete process.env.TZ;
				else process.env.TZ = saved;
			}
		});

		it("collects text(), image(), and console output in order", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(`
				console.log("hello", 1, { a: 1 });
				text({ json: true });
				text(undefined);
				text(7);
				image("data:image/png;base64,${PNG}");
				image({ image_url: "data:image/jpeg;base64,${JPEG}" });
				image({ type: "image", data: "${GIF}", mimeType: "image/gif" });
				image("data:image/png;base64,${WEBP}");
				image({ type: "image", data: "${PNG}" });
				return null;
			`);
			expect(result.ok).toBe(true);
			expect(result.output).toEqual([
				{ type: "text", text: 'hello 1 {"a":1}', console: true },
				{ type: "text", text: '{"json":true}' },
				{ type: "text", text: "undefined" },
				{ type: "text", text: "7" },
				{ type: "image", data: PNG, mimeType: "image/png" },
				{ type: "image", data: JPEG, mimeType: "image/jpeg" },
				{ type: "image", data: GIF, mimeType: "image/gif" },
				// The MIME type comes from the data, not from the declared type.
				{ type: "image", data: WEBP, mimeType: "image/webp" },
				{ type: "image", data: PNG, mimeType: "image/png" },
			]);
		});

		// https://github.com/earendil-works/pi/issues/10215
		it("accepts wrapped and large base64 image data", async () => {
			const sandbox = createSandbox();
			const large = `iVBORw0KGgoA${"QUJD".repeat(256 * 1024)}`;
			const result = await sandbox.execute(`
				image("data:image/png;base64,iVBORw0K\\r\\nGgo=\\n");
				image("data:image/png;base64,${large}");
			`);
			expect(result.ok).toBe(true);
			expect(result.output).toEqual([
				{ type: "image", data: PNG, mimeType: "image/png" },
				{ type: "image", data: large, mimeType: "image/png" },
			]);
		});

		it("ends the script successfully on exit(), keeping output and store writes", async () => {
			const sandbox = createSandbox([echo]);
			const result = await sandbox.execute(`
				text("before");
				store("k", 1);
				await tools.echo(1);
				try { exit(); } catch {}
				text("after");
				return "unreachable";
			`);
			expect(result).toMatchObject({
				ok: true,
				value: undefined,
				output: [{ type: "text", text: "before" }],
				storeWrites: { set: { k: 1 }, delete: [] },
			});
		});

		it("keeps output produced before a failure", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute('text("partial");\nthrow new Error("boom")');
			expect(result).toMatchObject({ ok: false, output: [{ type: "text", text: "partial" }] });
		});

		it("reads the store and reports writes", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(
				`
				const seen = load("counter");
				store("counter", seen + 1);
				store("list", [1, { a: null }]);
				store("old", undefined);
				return [seen, load("counter"), load("missing"), load("old")];
			`,
				{ store: { counter: 41, old: "x" } },
			);
			expect(result).toMatchObject({
				ok: true,
				// undefined array elements become null in the JSON round trip of the return value.
				value: [41, 42, null, null],
				storeWrites: { set: { counter: 42, list: [1, { a: null }] }, delete: ["old"] },
			});
		});
	});

	describe("tools", () => {
		it("exposes tools as async functions and records calls", async () => {
			const seen: unknown[] = [];
			const sandbox = createSandbox([
				{
					name: "add",
					execute: (args) => {
						seen.push(args);
						const { a, b } = args as { a: number; b: number };
						return { sum: a + b };
					},
				},
			]);
			const result = await sandbox.execute(`
				const first = await tools.add({ a: 1, b: 2 });
				const second = await tools.add({ a: first.sum, b: 10 });
				return second.sum;
			`);
			expect(result).toMatchObject({ ok: true, value: 13 });
			expect(seen).toEqual([
				{ a: 1, b: 2 },
				{ a: 3, b: 10 },
			]);
			expect(result.calls.map((call) => [call.name, call.status])).toEqual([
				["add", "ok"],
				["add", "ok"],
			]);
			expect(result.calls.every((call) => call.durationMs >= 0)).toBe(true);
		});

		it("names tools by normalized identifier and own name, lists them in order, and runs calls concurrently", async () => {
			const sandbox = createSandbox([
				{ name: "my-tool", description: "Dashes", execute: () => "dash" },
				{ name: "my_tool", description: "Shadowed", execute: () => "underscore" },
				{ name: "mcp__docs__search", execute: () => "mcp" },
				{ name: "delay", execute: (args) => new Promise((resolve) => setTimeout(() => resolve(args), 20)) },
			]);
			const result = await sandbox.execute(`
				try { ALL_TOOLS.push({}); } catch {}
				return {
					keys: Object.keys(tools),
					all: ALL_TOOLS.map((tool) => tool.name + ": " + tool.description),
					calls: await Promise.all([tools.delay(1), tools.delay(2), tools.my_tool(), tools["my-tool"](), tools.mcp__docs__search()]),
				};
			`);
			expect(result).toMatchObject({
				ok: true,
				value: {
					keys: ["my_tool", "my-tool", "mcp__docs__search", "delay"],
					all: ["my_tool: Dashes", "mcp__docs__search: ", "delay: "],
					calls: [1, 2, "dash", "dash", "mcp"],
				},
			});
		});

		it("passes undefined arguments and results through", async () => {
			const sandbox = createSandbox([{ name: "noop", execute: (args) => args }]);
			const result = await sandbox.execute("return [await tools.noop(), await tools.noop(null)]");
			expect(result).toMatchObject({ ok: true, value: [null, null] });
		});

		it("turns tool errors into catchable Errors in the script", async () => {
			const sandbox = createSandbox([
				{
					name: "fail",
					execute: () => {
						throw new Error("tool exploded");
					},
				},
			]);
			const result = await sandbox.execute(`
				try {
					await tools.fail();
					return "no error";
				} catch (error) {
					return { isError: error instanceof Error, message: error.message };
				}
			`);
			expect(result).toMatchObject({ ok: true, value: { isError: true, message: "tool exploded" } });
			expect(result.calls).toMatchObject([{ name: "fail", status: "error" }]);
		});

		it("cancels calls the script does not await when it returns, and never runs those it just made", async () => {
			const started: string[] = [];
			let aborted = false;
			const sandbox = createSandbox([
				echo,
				{
					name: "slow",
					execute: (args, { signal }) => {
						started.push(String(args));
						return new Promise((_resolve, reject) => {
							signal.addEventListener("abort", () => {
								aborted = true;
								reject(new Error("aborted"));
							});
						});
					},
				},
			]);
			const result = await sandbox.execute(
				"tools.slow('running'); await tools.echo(1); tools.slow('late'); return 'early'",
			);
			expect(result).toMatchObject({ ok: true, value: "early" });
			expect(result.calls).toMatchObject([
				{ name: "slow", status: "cancelled" },
				{ name: "echo", status: "ok" },
				{ name: "slow", status: "cancelled" },
			]);
			// The call running when the script ended was aborted; the one made in its last step never started.
			expect(started).toEqual(["running"]);
			expect(aborted).toBe(true);
		});

		it("names close matches when a script reads a tool that does not exist", async () => {
			const sandbox = newSandbox({
				tools: [echo, { name: "web-search", execute: () => "" }],
				missingToolHint: "ALL_TOOLS lists every tool; searchTools(query) finds tools by topic.",
			});
			const attempt = async (expression: string) => {
				const result = await sandbox.execute(`return ${expression};`);
				return result.ok ? result.value : result.error.message;
			};
			expect(await attempt("tools.Echo")).toBe(
				'tools.Echo does not exist. Did you mean tools.echo? ALL_TOOLS lists every tool; searchTools(query) finds tools by topic. Check for a member with "Echo" in tools.',
			);
			expect(await attempt("tools.websearch")).toContain("Did you mean tools.web_search?");
			expect(await attempt("tools.nothing")).toContain("Available: echo, web_search.");
			expect(
				await attempt("['echo' in tools, 'nothing' in tools, JSON.stringify(tools), String(tools.toString)]"),
			).toEqual([true, false, "{}", "undefined"]);
			expect(await sandbox.execute("return await tools.missing()")).toMatchObject({
				ok: false,
				error: { kind: "script", name: "TypeError" },
			});
		});
	});

	describe("modules", () => {
		it("imports a module's tools by name and as a namespace, each call reaching its module's tool", async () => {
			const tool = (name: string, from: string): CodemodeTool => ({ name, execute: (args) => `${from} ${args}` });
			const sandbox = newSandbox({
				tools: [tool("search", "tools")],
				modules: [
					{ specifier: "@mcp/github", tools: [tool("search", "github"), tool("get-pr", "github")] },
					{ specifier: "@mcp/linear", tools: [tool("search", "linear")] },
				],
			});
			const result = await sandbox.execute(`
				import { search, get_pr } from "@mcp/github";
				import * as linear from "@mcp/linear";
				return [await search(1), await get_pr(2), await linear.search(3), await tools.search(4),
					Object.keys(linear), Object.keys(tools), ALL_TOOLS.map((tool) => tool.name)];
			`);
			// A module's tools are not on `tools`, nor in ALL_TOOLS.
			expect(result).toMatchObject({
				ok: true,
				value: ["github 1", "github 2", "linear 3", "tools 4", ["search"], ["search"], ["search"]],
			});
			expect(result.calls.map(({ name, module }) => [name, module])).toEqual([
				["search", "@mcp/github"],
				["get-pr", "@mcp/github"],
				["search", "@mcp/linear"],
				["search", undefined],
			]);
		});
	});

	describe("globals", () => {
		it("exposes globals as top-level functions without recording them as calls", async () => {
			const seen: unknown[] = [];
			const sandbox = newSandbox({
				tools: [echo],
				globals: [{ name: "attach", execute: (args) => void seen.push(args) }],
			});
			const result = await sandbox.execute(`
				await attach({ ref: 1 });
				attach("not awaited");
				return [typeof attach, typeof globalThis.attach, await tools.echo(2)];
			`);
			expect(result).toMatchObject({ ok: true, value: ["function", "function", 2] });
			expect(result.calls.map((call) => call.name)).toEqual(["echo"]);
			// An unawaited call made before the script waits again runs like any other.
			expect(seen).toEqual([{ ref: 1 }, "not awaited"]);
		});

		it("groups namespaced globals and spreads arguments on request", async () => {
			const seen: unknown[] = [];
			const sandbox = newSandbox({
				globals: [
					{ name: "models.list", spread: true, execute: (args) => void seen.push(args) },
					{ name: "models.first", execute: (args) => args },
				],
			});
			const result = await sandbox.execute(`
				await models.list("classifier", undefined, 3);
				await models.list();
				return await models.first("a", "ignored");
			`);
			expect(result).toMatchObject({ ok: true, value: "a" });
			// undefined array elements become null in the JSON round trip.
			expect(seen).toEqual([["classifier", null, 3], []]);
		});
	});

	describe("limits and lifetime", () => {
		it("ends a synchronous and a microtask-spinning infinite loop on timeout", async () => {
			const sandbox = createSandbox();
			const started = performance.now();
			const results = await Promise.all(
				["while (true) {}", "while (true) await null"].map((code) => sandbox.execute(code, { timeoutMs: 200 })),
			);
			for (const result of results) expect(result).toMatchObject({ ok: false, error: { kind: "timeout" } });
			expect(performance.now() - started).toBeLessThan(5_000);
		});

		it("runs without a deadline when timeoutMs is Infinity", async () => {
			const sandbox = createSandbox([
				{ name: "wait", execute: () => new Promise((r) => setTimeout(() => r("late"), 50)) },
			]);
			const result = await sandbox.execute("return await tools.wait()", { timeoutMs: Number.POSITIVE_INFINITY });
			expect(result).toMatchObject({ ok: true, value: "late" });
		});

		it("fails a script that waits on a promise nothing can settle", async () => {
			const sandbox = createSandbox([{ name: "echo", execute: (args) => args }]);
			const result = await sandbox.execute("await tools.echo(1); await new Promise(() => {}); return 'never'", {
				timeoutMs: Number.POSITIVE_INFINITY,
			});
			expect(result).toMatchObject({
				ok: false,
				error: { kind: "script", message: expect.stringContaining("can never settle") },
			});
			// Returning while a call is still pending is not a stall.
			const returned = await sandbox.execute("tools.echo(2); return 'early'", {
				timeoutMs: Number.POSITIVE_INFINITY,
			});
			expect(returned).toMatchObject({ ok: true, value: "early" });
		});

		it("aborts via signal and cancels in-flight calls", async () => {
			const controller = new AbortController();
			let toolSignal: AbortSignal | undefined;
			// Resolves on each call, so the test waits for the worker instead of a fixed delay.
			let called: () => void = () => {};
			const nextCall = () =>
				new Promise<void>((resolve) => {
					called = resolve;
				});
			const sandbox = createSandbox([
				{
					name: "hang",
					execute: (_args, { signal }) => {
						toolSignal = signal;
						called();
						return new Promise(() => {});
					},
				},
			]);
			const firstCall = nextCall();
			const promise = sandbox.execute("await tools.hang(); return 'never'");
			await firstCall;
			controller.abort(new Error("user cancelled"));
			expect(toolSignal?.aborted).toBe(false);
			const result = await sandbox.execute("await tools.hang()", { signal: controller.signal });
			expect(result).toMatchObject({ ok: false, error: { kind: "aborted", message: "user cancelled" } });

			const second = new AbortController();
			const secondCall = nextCall();
			const pending = sandbox.execute("await tools.hang(); return 'never'", { signal: second.signal });
			await secondCall;
			second.abort();
			const aborted = await pending;
			expect(aborted).toMatchObject({ ok: false, error: { kind: "aborted" } });
			expect(aborted.calls).toMatchObject([{ name: "hang", status: "cancelled" }]);
			expect(toolSignal?.aborted).toBe(true);

			await sandbox.close();
			expect(await promise).toMatchObject({ ok: false, error: { kind: "aborted", message: "Sandbox closed" } });
			await expect(sandbox.execute("return 1")).rejects.toThrow(/closed/);
		});

		// #10283: the host keeps all output, so a script that prints in a loop must not grow it without bound.
		it("fails a script whose output passes the limits, even if it catches the error", async () => {
			const sandbox = createSandbox();
			for (const print of ["text(s)", "console.log(s)", 'image("data:image/png;base64," + p)']) {
				const result = await sandbox.execute(`
					const s = "x".repeat(1 << 20);
					const p = "iVBORw0KGgoA" + "A".repeat(1 << 20);
					for (;;) { try { ${print}; } catch {} }
				`);
				expect(result).toMatchObject({
					ok: false,
					error: {
						kind: "script",
						name: "RangeError",
						message: expect.stringContaining("script output exceeded"),
					},
				});
				const chars = result.output.reduce(
					(sum, item) => sum + (item.type === "text" ? item.text.length : item.data.length),
					0,
				);
				expect(chars).toBeLessThanOrEqual(MAX_OUTPUT_CHARS);
				expect(chars).toBeGreaterThan(MAX_OUTPUT_CHARS - (2 << 20));
			}

			const empty = await sandbox.execute(`for (;;) text("");`);
			expect(empty).toMatchObject({ ok: false, error: { name: "RangeError" } });
			expect(empty.output).toHaveLength(MAX_OUTPUT_ITEMS);
		}, 20_000);

		it("runs executions in parallel without sharing state", async () => {
			const sandbox = createSandbox();
			const results = await Promise.all([
				sandbox.execute("globalThis.shared = 'a'; await null; return globalThis.shared"),
				sandbox.execute("globalThis.shared = 'b'; await null; return globalThis.shared"),
				sandbox.execute("return typeof globalThis.shared"),
			]);
			expect(results.map((result) => (result.ok ? result.value : result.error))).toEqual(["a", "b", "undefined"]);
		});
	});
});

describe("inline backend", () => {
	beforeEach(() => {
		backend = "inline";
	});

	describe("script execution", () => {
		it("runs TypeScript with top-level await", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(
				"interface Point { x: number }\nconst point: Point = { x: await Promise.resolve(41) };\nreturn (point.x as number) + 1;",
			);
			expect(result).toMatchObject({ ok: true, value: 42 });
		});

		// #11901
		it("prints non-finite numbers in console output, text(), and thrown values alike", async () => {
			const sandbox = createSandbox();
			const logged = await sandbox.execute('console.log("avg", 0 / 0, 1 / 0, -1 / 0, { a: 1 }); text(0 / 0);');
			expect(logged.output).toEqual([
				{ type: "text", text: 'avg NaN Infinity -Infinity {"a":1}', console: true },
				{ type: "text", text: "NaN" },
			]);
			const thrown = await sandbox.execute("throw NaN");
			expect(thrown).toMatchObject({ ok: false, error: { kind: "script", message: "NaN" } });
		});

		it("rejects invalid text() and image() arguments", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(`
				const errors = [];
				const cyclic = {};
				cyclic.self = cyclic;
				for (const run of [
					() => image(""),
					() => image("https://example.com/a.png"),
					() => image("data:image/png,raw"),
					() => image({ type: "text", text: "x" }),
					() => image({ type: "image", data: "" }),
					() => image(42),
					() => image("data:image/png;base64,AAAA!"),
					() => image("data:image/png;base64,AAAAA"),
					() => image("data:image/png;base64,AA=A"),
					() => image("data:image/png;base64,"),
					() => image("data:image/png;base64,AAAA\\n[Output truncated]"),
					() => image({ type: "image", data: "AAAA!", mimeType: "image/png" }),
					() => image("data:image/png;base64,AAAA"),
					() => image("data:image/png;base64,QUJD"),
					() => image("data:image/jpeg;base64,/9j/9w=="),
					() => text(cyclic),
				]) {
					try { run(); errors.push("no error"); } catch (error) { errors.push(error.name + ": " + error.message); }
				}
				return errors;
			`);
			expect(result.ok).toBe(true);
			if (!result.ok) return;
			expect(result.output).toEqual([]);
			expect(result.value).toEqual([
				'TypeError: image expects a non-empty image URL string, an object with image_url, or an image block { type: "image", data, mimeType }',
				"TypeError: remote image URLs are not supported in tool outputs. Pass a base64 data URI instead",
				"TypeError: invalid image output. Pass a base64 data URI instead",
				'TypeError: image only accepts image blocks, got "text"',
				"TypeError: image expected image block data",
				'TypeError: image expects a non-empty image URL string, an object with image_url, or an image block { type: "image", data, mimeType }',
				...Array(6).fill(
					"TypeError: invalid image output. The image data is not valid base64 (truncated or corrupted?)",
				),
				...Array(3).fill("TypeError: invalid image output. The image data is not a PNG, JPEG, GIF, or WebP image"),
				expect.stringMatching(/^TypeError: .*cyclic/),
			]);
		});

		it("reports syntax errors, thrown values, and stacks with the script's line numbers, as V8 prints them", async () => {
			const sandbox = createSandbox();
			const syntax = await sandbox.execute("const a = 1;\nconst b = ;\nreturn a");
			expect(syntax).toMatchObject({
				ok: false,
				error: { kind: "script", name: "SyntaxError", stack: expect.stringMatching(/codemode\.js:2/) },
			});
			const thrown = await sandbox.execute("console.error(new Error('inner'));\nthrow new TypeError('outer')");
			expect(thrown).toMatchObject({
				ok: false,
				error: {
					kind: "script",
					name: "TypeError",
					message: "outer",
					stack: expect.stringMatching(/^TypeError: outer\n {4}at .*codemode\.js:2/),
				},
				output: [
					{ type: "text", text: expect.stringMatching(/^Error: inner\n {4}at .*codemode\.js:1/), console: true },
				],
			});
			expect(await sandbox.execute("throw { code: 7 }")).toMatchObject({
				ok: false,
				error: { kind: "script", message: '{"code":7}' },
			});
			expect(await sandbox.execute("const error = new Error('x'); error.message = 42; throw error;")).toMatchObject({
				ok: false,
				error: { kind: "script", name: "Error", message: "42" },
			});
		});

		it("turns deep recursion into a catchable RangeError", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(`
				let depth = 0;
				function dive() { depth++; dive(); }
				try { dive(); } catch (error) { return [error.name, depth > 1000]; }
			`);
			expect(result).toMatchObject({ ok: true, value: ["RangeError", true] });
		});
	});

	describe("store and load", () => {
		it("returns copies, so mutating a loaded value does not change the store", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(
				`const value = load("obj"); value.a = 2; const kept = { b: 1 }; store("kept", kept); kept.b = 2;
				return [load("obj").a, load("kept").b];`,
				{ store: { obj: { a: 1 } } },
			);
			expect(result).toMatchObject({ ok: true, value: [1, 1], storeWrites: { set: { kept: { b: 1 } } } });
		});

		it("rejects invalid keys, values JSON cannot hold, and oversized writes, and explains them", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(`
				const attempt = (fn) => { try { fn(); return "ok"; } catch (error) { return error.name + ": " + error.message; } };
				return [
					attempt(() => store(1, "x")),
					attempt(() => load({})),
					attempt(() => store("fn", () => 1)),
					attempt(() => store("big", 1n)),
					attempt(() => store("img", "x".repeat(300 * 1024))),
					attempt(() => { for (let i = 0; i < 8; i++) store("k" + i, "x".repeat(200 * 1024)); }),
				];
			`);
			expect(result).toMatchObject({
				ok: true,
				value: [
					expect.stringMatching(/^TypeError/),
					expect.stringMatching(/^TypeError/),
					'TypeError: store("fn") value is not JSON-serializable',
					// The reason, without the host's stack.
					expect.stringMatching(
						/^TypeError: store\("big"\) value is not JSON-serializable: TypeError: [^\n]*BigInt[^\n]*$/,
					),
					expect.stringMatching(
						/^RangeError: store\("img"\) value has 307202 characters of JSON.*Show images with image\(\)/,
					),
					expect.stringMatching(/^RangeError: store is full/),
				],
			});
		});
	});

	describe("globals", () => {
		it("lists and freezes the members of a namespace, and names them when a script reads one that does not exist", async () => {
			const execute = () => undefined;
			const sandbox = newSandbox({
				globals: [
					{ name: "models.classify", execute },
					{ name: "models.generateImages", execute },
				],
			});
			const result = await sandbox.execute(
				'try { models.extra = 1; } catch {} return [Object.keys(models), "extra" in models];',
			);
			expect(result).toMatchObject({ ok: true, value: [["classify", "generateImages"], false] });
			expect(await sandbox.execute("await models.generateImage();")).toMatchObject({
				ok: false,
				error: {
					message:
						'models.generateImage does not exist. Did you mean models.generateImages? Check for a member with "generateImage" in models.',
				},
			});
		});

		it("reports an unknown module or export as a SyntaxError at its position", async () => {
			const sandbox = newSandbox({ modules: [{ specifier: "@mcp/github", tools: [echo] }] });
			expect(await sandbox.execute('import { x } from "@mcp/nope";')).toMatchObject({
				ok: false,
				error: {
					kind: "script",
					name: "SyntaxError",
					message: "Cannot find module '@mcp/nope'",
					stack: expect.stringMatching(/codemode\.js:1:19$/),
				},
			});
			expect(await sandbox.execute('import { nope } from "@mcp/github";')).toMatchObject({
				ok: false,
				error: { kind: "script", name: "SyntaxError", message: expect.stringContaining("nope") },
			});
		});

		it("rejects invalid module specifiers and tools given twice in a module", () => {
			const execute = () => undefined;
			const module = (specifier: string, names = ["a"]) => ({
				specifier,
				tools: names.map((name) => ({ name, execute })),
			});
			const globals = [{ name: "models.list", execute }];
			for (const specifier of ["", "tools", "console", "text", "models"]) {
				expect(() => newSandbox({ globals, modules: [module(specifier)] }), specifier).toThrow(
					/Invalid module specifier/,
				);
			}
			expect(() => newSandbox({ modules: [module("@a"), module("@a")] })).toThrow(/given twice/);
			expect(() => newSandbox({ modules: [module("@a", ["x", "x"])] })).toThrow(/"x" is given twice in module "@a"/);
			// The same tool name in two modules and on `tools` is fine.
			expect(() =>
				newSandbox({ tools: [{ name: "a", execute }], modules: [module("@a"), module("@b")] }),
			).not.toThrow();
		});

		it("rejects invalid and reserved global names", () => {
			const execute = () => undefined;
			for (const name of "a.b.c a. .a tools.x store.x a.not-valid not-valid tools console store load".split(" ")) {
				expect(() => newSandbox({ globals: [{ name, execute }] }), name).toThrow(/Invalid global/);
			}
			expect(() =>
				newSandbox({
					globals: [
						{ name: "models", execute },
						{ name: "models.list", execute },
					],
				}),
			).toThrow(/conflicts with the namespace/);
		});
	});

	describe("escape hatches", () => {
		it("has no host globals, and keeps eval, Function, and import inside the VM", async () => {
			// Code generation is allowed: it can only produce more code in the same wasm instance.
			const sandbox = createSandbox([echo]);
			const result = await sandbox.execute(`
				let imported = "imported";
				try { await import("node:fs"); } catch (error) { imported = error.constructor.name; }
				return [
					[typeof process, typeof require, typeof module, typeof setTimeout, typeof fetch, typeof WebAssembly,
						typeof std, typeof os, typeof globalThis.constructor],
					eval("typeof process"),
					new Function("return typeof process")(),
					tools.echo.constructor("return typeof require")(),
					(async () => {}).constructor("return typeof setTimeout")() instanceof Promise,
					imported,
				];
			`);
			expect(result).toMatchObject({
				ok: true,
				value: [
					[...Array(8).fill("undefined"), "function"],
					"undefined",
					"undefined",
					"undefined",
					true,
					expect.not.stringMatching(/^imported$/),
				],
			});
		});

		// #10444: patched built-ins must not corrupt what crosses to the host. Scripts are strict, so a patch throws.
		it("refuses patches to built-ins, built-in globals, tools, and console, and to intrinsics only instances reach", async () => {
			const sandbox = createSandbox([echo]);
			const result = await sandbox.execute(`
				const refused = [];
				for (const patch of [
					() => { Array.prototype.toJSON = () => null; },
					() => { Object.prototype.toJSON = () => 5; },
					() => { Promise.prototype.then = () => {}; },
					() => { Map.prototype.get = () => undefined; },
					() => { Error.prototype.name = "Patched"; },
					() => { tools.echo = () => "nope"; },
					() => { tools.extra = () => "nope"; },
					() => { globalThis.tools = null; },
					() => { console.log = () => {}; },
				]) {
					try { patch(); refused.push(false); } catch (error) { refused.push(error instanceof TypeError); }
				}
				const intrinsics = [
					Object.getPrototypeOf(function* () {}).prototype,
					Object.getPrototypeOf(async function () {}),
					Object.getPrototypeOf(Int8Array).prototype,
					Object.getPrototypeOf([][Symbol.iterator]()),
					Object.getPrototypeOf(Object.getPrototypeOf([][Symbol.iterator]())),
					Object.getPrototypeOf(new Map()[Symbol.iterator]()),
					Object.getPrototypeOf(/a/[Symbol.matchAll]("")),
				];
				store("k", [1]);
				return [refused, intrinsics.every((object) => Object.isFrozen(object)), await tools.echo([2]),
					JSON.stringify({ a: 1 }), Error.prototype.name, "extra" in tools];
			`);
			expect(result).toMatchObject({
				ok: true,
				value: [Array(9).fill(true), true, [2], '{"a":1}', "Error", false],
				storeWrites: { set: { k: [1] } },
			});
		});

		it("still lets instances override properties of frozen prototypes", async () => {
			const sandbox = createSandbox();
			const result = await sandbox.execute(`
				const object = {};
				object.toString = () => "custom";
				function Legacy() {}
				Legacy.prototype = Object.create(Error.prototype);
				Legacy.prototype.constructor = Legacy;
				const bare = new Error();
				bare.message = "set later";
				class MyError extends Error {
					constructor(message) {
						super(message);
						this.name = "MyError";
					}
				}
				return [String(object), new Legacy().constructor === Legacy, bare.message, new MyError("x").name];
			`);
			expect(result).toMatchObject({ ok: true, value: ["custom", true, "set later", "MyError"] });
		});
	});
});
