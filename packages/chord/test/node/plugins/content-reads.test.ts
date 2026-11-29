// Tests of the watcher's reads (`content-reads.ts`; decision "A base change answers restart needed", D154, D172): what a
// read gives (the bytes' hash, nothing there, something that cannot be what ran: a pipe, a directory), a listing with
// its links' identities, at most 8 descriptors open at once whatever is asked, and a read still waiting when its
// context ends dropped (Astra, round 4, must 5), one under way answering nothing.

import type * as FsPromises from "node:fs/promises";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { ContentReads } from "../../../src/node/plugins/content-reads.ts";
import { makePipe } from "../pipes.ts";
import { tempRoot } from "./support.ts";

/** Opens held until `release`, counted: how many are open at once, how many were asked. */
const opens = vi.hoisted(() => ({ held: false, waiting: [] as (() => void)[], open: 0, most: 0, asked: 0 }));

vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	return {
		...actual,
		open: async (path: string, flags: number) => {
			opens.asked++;
			opens.open++;
			opens.most = Math.max(opens.most, opens.open);
			if (opens.held) await new Promise<void>((resolve) => opens.waiting.push(resolve));
			const handle = await actual.open(path, flags);
			const close = handle.close.bind(handle);
			handle.close = async () => {
				opens.open--;
				return close();
			};
			return handle;
		},
	};
});

/** Lets every held open go on, and stops holding. */
function release(): void {
	opens.held = false;
	for (const resolve of opens.waiting.splice(0)) resolve();
}

describe("what a read gives", () => {
	it("tells bytes, nothing there, and what cannot be what ran (a pipe, a directory) apart", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "a.ts"), "one");
		makePipe(join(dir, "pipe.ts"));
		const reads = new ContentReads();
		expect(await reads.read(join(dir, "a.ts"), context)).toEqual({
			kind: "bytes",
			hash: contentHash(new TextEncoder().encode("one")),
		});
		expect(await reads.read(join(dir, "none.ts"), context)).toEqual({ kind: "gone" });
		expect(await reads.read(join(dir, "pipe.ts"), context)).toEqual({ kind: "other" });
		expect(await reads.read(dir, context)).toEqual({ kind: "other" });
	});

	it("lists a directory with its own inode and each link entry's inode", async () => {
		const dir = await tempRoot();
		await writeFile(join(dir, "a.ts"), "");
		await mkdir(join(dir, "target"));
		await symlink(join(dir, "target"), join(dir, "link"), "dir");
		const listing = await new ContentReads().list(dir, context);
		expect(listing?.kind === "listed" ? [...listing.entries.keys()].sort() : listing).toEqual([
			"a.ts",
			"link",
			"target",
		]);
		expect(listing?.kind === "listed" && listing.entries.get("link")).toBeGreaterThan(0);
		expect(listing?.kind === "listed" && listing.entries.get("a.ts")).toBe(0);
		expect(await new ContentReads().list(join(dir, "none"), context)).toEqual({ kind: "gone" });
	});
});

describe("the limiter", () => {
	it("keeps at most 8 open at once; a read waiting when its context ends is dropped, one open answers nothing", async () => {
		const dir = await tempRoot();
		const files = Array.from({ length: 32 }, (_, index) => join(dir, `f${index}.ts`));
		for (const file of files) await writeFile(file, "x");
		Object.assign(opens, { held: true, open: 0, most: 0, asked: 0 });
		const reads = new ContentReads();
		const controller = new AbortController();
		const all = files.map((file) => reads.read(file, withAbortSignal(controller.signal, context)));
		await vi.waitFor(() => expect(opens.asked).toBe(8));
		controller.abort(new Error("cancel Apply"));
		release();
		expect(await Promise.all(all)).toEqual(files.map(() => undefined));
		// Only the 8 admitted ones ever opened; each closed again.
		expect([opens.asked, opens.most, opens.open]).toEqual([8, 8, 0]);
	});
});
