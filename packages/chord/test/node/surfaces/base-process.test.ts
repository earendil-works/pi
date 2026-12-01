// Tests of the base child (`base-process.ts`): an answer sent just before the child exits reaches a parent busy at that
// moment (ERNDL-1243 round 2, must 8: "ended without an answer" for a valid scan), a failure comes back as esbuild's
// error, a child that ends without answering rejects (round 1), the context's abort before the start forks nothing,
// and its abort while the child works kills the child.

import { readdirSync, readFileSync } from "node:fs";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { inBaseChild } from "../../../src/node/surfaces/base-process.ts";
import { holdPipe, readerHolds, untilHeld } from "../pipes.ts";

/** A directory with a one-line valid entry. */
async function entry(text = "export const v = 1;\n"): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "chord-base-child-"));
	await writeFile(join(dir, "entry.mjs"), text);
	return join(dir, "entry.mjs");
}

describe("the answer", () => {
	it("reaches a parent busy while the child answers and exits", async () => {
		const file = await entry();
		for (let round = 0; round < 6; round++) {
			const scanning = inBaseChild({ kind: "scan", entry: file, conditions: [] }, [], context);
			// Busy past the child's answer and exit: both are read only after this.
			const until = Date.now() + 800;
			while (Date.now() < until) {}
			expect(await scanning).toMatchObject({ kind: "scanned" });
		}
	}, 60_000);

	it("carries esbuild's failure as data", async () => {
		const file = await entry("export const broken = ;\n");
		const answer = await inBaseChild({ kind: "scan", entry: file, conditions: [] }, [], context);
		expect(answer).toMatchObject({ kind: "failed", message: expect.stringMatching(/Unexpected ";"/) });
	});
});

describe.skipIf(process.platform !== "linux")("a child without an answer", () => {
	it("rejects when the child ends without answering", async () => {
		const dir = await mkdtemp(join(tmpdir(), "chord-base-child-"));
		await writeFile(join(dir, "a.mjs"), 'import "./held.mjs";\n');
		const held = holdPipe(join(dir, "held.mjs"));
		const scanning = inBaseChild({ kind: "scan", entry: join(dir, "a.mjs"), conditions: [] }, [], context);
		await untilHeld(join(dir, "held.mjs"));
		for (const pid of baseChildren()) process.kill(pid, "SIGKILL");
		await expect(scanning).rejects.toThrow(/ended without an answer/);
		held.close();
	}, 20_000);
});

/** The base children of this process (Linux: their `/proc` entries). */
function baseChildren(): number[] {
	const pids: number[] = [];
	for (const pid of readdirSync("/proc")) {
		if (!/^\d+$/.test(pid)) continue;
		try {
			const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
			const parent = Number(stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1]);
			if (parent === process.pid && readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("base-child")) {
				pids.push(Number(pid));
			}
		} catch {
			// Gone meanwhile.
		}
	}
	return pids;
}

describe("the context", () => {
	it("aborted before the start: rejects at once, nothing forked", async () => {
		const controller = new AbortController();
		controller.abort(new Error("cancel Apply"));
		const file = await entry();
		await expect(
			inBaseChild({ kind: "scan", entry: file, conditions: [] }, [], withAbortSignal(controller.signal, context)),
		).rejects.toThrow("cancel Apply");
	});

	it.skipIf(process.platform !== "linux")(
		"aborted while the child reads: rejects with the abort, the child killed (ERNDL-1243 round 2, must 3)",
		async () => {
			const dir = await mkdtemp(join(tmpdir(), "chord-base-child-"));
			await writeFile(join(dir, "a.mjs"), 'import "./held.mjs";\n');
			const held = holdPipe(join(dir, "held.mjs"));
			const controller = new AbortController();
			const scanning = inBaseChild(
				{ kind: "scan", entry: join(dir, "a.mjs"), conditions: [] },
				[],
				withAbortSignal(controller.signal, context),
			);
			await untilHeld(join(dir, "held.mjs"));
			controller.abort(new Error("cancel Apply"));
			await expect(scanning).rejects.toThrow("cancel Apply");
			await vi.waitFor(() => expect(readerHolds(join(dir, "held.mjs"))).toBe(false), { timeout: 5_000 });
			held.close();
		},
		20_000,
	);
});
