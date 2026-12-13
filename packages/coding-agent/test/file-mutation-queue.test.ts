import { access, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createEditTool } from "../src/core/tools/edit.ts";
import { withFileMutationQueue, withFileMutationQueues } from "../src/core/tools/file-mutation-queue.ts";
import { createWriteTool } from "../src/core/tools/write.ts";

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

function createDeferred(): { promise: Promise<void>; resolve: () => void } {
	let resolve!: () => void;
	const promise = new Promise<void>((promiseResolve) => {
		resolve = promiseResolve;
	});
	return { promise, resolve };
}

async function resolvesWithin(promise: Promise<unknown>, ms: number): Promise<boolean> {
	return Promise.race([promise.then(() => true), delay(ms).then(() => false)]);
}

const tempDirs: string[] = [];

async function createTempDir(): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "pi-file-mutation-queue-"));
	tempDirs.push(dir);
	return dir;
}

afterEach(async () => {
	await Promise.all(tempDirs.splice(0, tempDirs.length).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe("withFileMutationQueue", () => {
	it("serializes operations for the same file", async () => {
		const order: string[] = [];
		const path = "/tmp/file-mutation-queue-same";

		const first = withFileMutationQueue(path, async () => {
			order.push("first:start");
			await delay(30);
			order.push("first:end");
		});
		const second = withFileMutationQueue(path, async () => {
			order.push("second:start");
			order.push("second:end");
		});

		await Promise.all([first, second]);
		expect(order).toEqual(["first:start", "first:end", "second:start", "second:end"]);
	});

	it("allows different files to proceed in parallel", async () => {
		const order: string[] = [];

		await Promise.all([
			withFileMutationQueue("/tmp/file-mutation-queue-a", async () => {
				order.push("a:start");
				await delay(30);
				order.push("a:end");
			}),
			withFileMutationQueue("/tmp/file-mutation-queue-b", async () => {
				order.push("b:start");
				await delay(30);
				order.push("b:end");
			}),
		]);

		expect(order.indexOf("a:start")).toBeLessThan(order.indexOf("a:end"));
		expect(order.indexOf("b:start")).toBeLessThan(order.indexOf("b:end"));
		expect(order.indexOf("b:start")).toBeLessThan(order.indexOf("a:end"));
	});

	it("uses the same queue for symlink aliases", async () => {
		const dir = await createTempDir();
		const targetPath = join(dir, "target.txt");
		const symlinkPath = join(dir, "alias.txt");
		await writeFile(targetPath, "hello\n", "utf8");
		await symlink(targetPath, symlinkPath);

		const order: string[] = [];
		await Promise.all([
			withFileMutationQueue(targetPath, async () => {
				order.push("target:start");
				await delay(30);
				order.push("target:end");
			}),
			withFileMutationQueue(symlinkPath, async () => {
				order.push("alias:start");
				order.push("alias:end");
			}),
		]);

		expect(order).toEqual(["target:start", "target:end", "alias:start", "alias:end"]);
	});

	describe("on Windows", () => {
		const originalPlatform = process.platform;
		const setPlatform = (platform: NodeJS.Platform) =>
			Object.defineProperty(process, "platform", { value: platform, configurable: true });

		afterEach(() => {
			setPlatform(originalPlatform);
		});

		it("uses the same queue for a missing file named in different casing", async () => {
			const dir = await createTempDir();
			setPlatform("win32");

			const order: string[] = [];
			await Promise.all([
				withFileMutationQueue(join(dir, "new.txt"), async () => {
					order.push("lower:start");
					await delay(30);
					order.push("lower:end");
				}),
				withFileMutationQueue(join(dir, "NEW.txt"), async () => {
					order.push("upper:start");
					order.push("upper:end");
				}),
			]);

			expect(order).toEqual(["lower:start", "lower:end", "upper:start", "upper:end"]);
		});
	});
});

describe("built-in edit and write tools", () => {
	it("preserves both parallel edits on the same file", async () => {
		const dir = await createTempDir();
		const filePath = join(dir, "parallel-edit.txt");
		await writeFile(filePath, "alpha\nbeta\ngamma\n", "utf8");

		const editTool = createEditTool(dir, {
			operations: {
				access,
				readFile: async (path) => {
					const buffer = await readFile(path);
					await delay(30);
					return buffer;
				},
				writeFile: async (path, content) => {
					await delay(30);
					await writeFile(path, content, "utf8");
				},
			},
		});

		await Promise.all([
			editTool.execute("call-1", { path: filePath, edits: [{ oldText: "alpha", newText: "ALPHA" }] }),
			editTool.execute("call-2", { path: filePath, edits: [{ oldText: "beta", newText: "BETA" }] }),
		]);

		const content = await readFile(filePath, "utf8");
		expect(content).toBe("ALPHA\nBETA\ngamma\n");
	});

	it("shares the queue between edit and write", async () => {
		const dir = await createTempDir();
		const filePath = join(dir, "mixed.txt");
		await writeFile(filePath, "original\n", "utf8");

		const editTool = createEditTool(dir, {
			operations: {
				access,
				readFile: async (path) => {
					const buffer = await readFile(path);
					await delay(30);
					return buffer;
				},
				writeFile: async (path, content) => {
					await delay(30);
					await writeFile(path, content, "utf8");
				},
			},
		});
		const writeTool = createWriteTool(dir, {
			operations: {
				mkdir: async () => {},
				writeFile: async (path, content) => {
					await delay(10);
					await writeFile(path, content, "utf8");
				},
			},
		});

		const editPromise = editTool.execute("call-1", {
			path: filePath,
			edits: [{ oldText: "original", newText: "edited" }],
		});
		await delay(5);
		const writePromise = writeTool.execute("call-2", {
			path: filePath,
			content: "replacement\n",
		});

		await Promise.all([editPromise, writePromise]);

		const content = await readFile(filePath, "utf8");
		expect(content).toBe("replacement\n");
	});

	it("keeps write queue locked while an aborted write is still in flight", async () => {
		const dir = await createTempDir();
		const filePath = join(dir, "abort-write.txt");
		const firstWriteStarted = createDeferred();
		const finishFirstWrite = createDeferred();
		const secondWriteStarted = createDeferred();
		let firstWriteSettled = false;

		const writeTool = createWriteTool(dir, {
			operations: {
				mkdir: async () => {},
				writeFile: async (path, content) => {
					if (content === "first\n") {
						firstWriteStarted.resolve();
						await finishFirstWrite.promise;
						await writeFile(path, content, "utf8");
						firstWriteSettled = true;
						return;
					}

					if (content === "second\n") {
						expect(firstWriteSettled).toBe(true);
						secondWriteStarted.resolve();
					}
					await writeFile(path, content, "utf8");
				},
			},
		});

		const controller = new AbortController();
		const firstWrite = writeTool.execute("call-1", { path: filePath, content: "first\n" }, controller.signal);
		await firstWriteStarted.promise;
		controller.abort();

		const secondWrite = writeTool.execute("call-2", { path: filePath, content: "second\n" });
		expect(await resolvesWithin(secondWriteStarted.promise, 20)).toBe(false);

		finishFirstWrite.resolve();
		await expect(firstWrite).rejects.toThrow("Operation aborted");
		await secondWrite;

		const content = await readFile(filePath, "utf8");
		expect(content).toBe("second\n");
	});

	it("keeps edit queue locked while an aborted edit write is still in flight", async () => {
		const dir = await createTempDir();
		const filePath = join(dir, "abort-edit.txt");
		await writeFile(filePath, "alpha\nbeta\n", "utf8");
		const firstWriteStarted = createDeferred();
		const finishFirstWrite = createDeferred();
		const secondWriteStarted = createDeferred();
		let firstWriteSettled = false;

		const editTool = createEditTool(dir, {
			operations: {
				access,
				readFile,
				writeFile: async (path, content) => {
					if (content === "ALPHA\nbeta\n") {
						firstWriteStarted.resolve();
						await finishFirstWrite.promise;
						await writeFile(path, content, "utf8");
						firstWriteSettled = true;
						return;
					}

					if (content === "ALPHA\nBETA\n" || content === "alpha\nBETA\n") {
						expect(firstWriteSettled).toBe(true);
						secondWriteStarted.resolve();
					}
					await writeFile(path, content, "utf8");
				},
			},
		});

		const controller = new AbortController();
		const firstEdit = editTool.execute(
			"call-1",
			{ path: filePath, edits: [{ oldText: "alpha", newText: "ALPHA" }] },
			controller.signal,
		);
		await firstWriteStarted.promise;
		controller.abort();

		const secondEdit = editTool.execute("call-2", {
			path: filePath,
			edits: [{ oldText: "beta", newText: "BETA" }],
		});
		expect(await resolvesWithin(secondWriteStarted.promise, 20)).toBe(false);

		finishFirstWrite.resolve();
		await expect(firstEdit).rejects.toThrow("Operation aborted");
		await secondEdit;

		const content = await readFile(filePath, "utf8");
		expect(content).toBe("ALPHA\nBETA\n");
	});

	// An edit looks its file up among the path's spellings inside the queue, so it keeps its place in it.
	describe("an edit and a later write of one file", () => {
		for (const [name, editPath, writePath] of [
			["one spelling", "a.txt", "a.txt"],
			["an edit found by another spelling", "meeting\u3000notes.md", "meeting notes.md"],
		]) {
			it(`stay in request order, with ${name}`, async () => {
				const dir = await createTempDir();
				await writeFile(join(dir, writePath), "before", "utf8");
				const edit = createEditTool(dir).execute("call-1", {
					path: editPath,
					edits: [{ oldText: "before", newText: "after" }],
				});
				const write = createWriteTool(dir).execute("call-2", { path: writePath, content: "before replacement" });
				await Promise.all([edit, write]);
				expect(await readFile(join(dir, writePath), "utf8")).toBe("before replacement");
			});
		}

		it("let another file's mutation run while the edit looks its file up", async () => {
			const dir = await createTempDir();
			await writeFile(join(dir, "meeting notes.md"), "before", "utf8");
			const lookupStarted = createDeferred();
			const finishLookup = createDeferred();
			const edit = createEditTool(dir, {
				operations: {
					access: async (path) => {
						lookupStarted.resolve();
						await finishLookup.promise;
						await access(path);
					},
					readFile: (path) => readFile(path),
					writeFile: (path, content) => writeFile(path, content, "utf8"),
				},
			}).execute("call-1", { path: "meeting\u3000notes.md", edits: [{ oldText: "before", newText: "after" }] });
			await lookupStarted.promise;
			await createWriteTool(dir).execute("call-2", { path: "other.md", content: "other" });
			finishLookup.resolve();
			await edit;
			expect(await readFile(join(dir, "meeting notes.md"), "utf8")).toBe("after");
		});

		for (const [kind, name, prepare] of [
			[
				"a link loop",
				"meeting\u3000notes.md",
				(dir: string) => symlink("meeting notes.md", join(dir, "meeting notes.md")),
			],
			["a name too long", `${"a".repeat(250)} AM.x`, async () => {}],
		] as const) {
			it(`never fail on a spelling that doesn't resolve (${kind}), unused by the lookup`, async () => {
				const dir = await createTempDir();
				await writeFile(join(dir, name), "before", "utf8");
				await prepare(dir);
				await createEditTool(dir).execute("call-1", {
					path: name,
					edits: [{ oldText: "before", newText: "after" }],
				});
				expect(await readFile(join(dir, name), "utf8")).toBe("after");
			});
		}
	});
});

describe("withFileMutationQueues", () => {
	it("orders mutations sharing any path, also after one fails, and runs disjoint ones at once", async () => {
		const dir = await createTempDir();
		const [a, b, c, d] = ["a", "b", "c", "d"].map((name) => join(dir, name));
		const held = createDeferred();
		const order: number[] = [];
		const first = withFileMutationQueues([a, b, a], async () => {
			order.push(1);
			await held.promise;
			throw new Error("first failed");
		});
		const second = withFileMutationQueues([c, b], async () => {
			order.push(2);
		});
		const third = withFileMutationQueues([a, c], async () => {
			order.push(3);
		});
		await withFileMutationQueues([d], async () => {
			order.push(4);
		});
		expect(order).toEqual([1, 4]);
		held.resolve();
		await expect(first).rejects.toThrow("first failed");
		await Promise.all([second, third]);
		expect(order).toEqual([1, 4, 2, 3]);
	});
});
