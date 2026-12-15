// Tests of a packed package's unpacked size (`tarball.ts`): the sum of its entries' sizes from the tar headers, pax and
// GNU long-name records not counted, reading stopped past the bound, and a file that is no tar archive refused.

import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { unpackedSize } from "../../../src/node/plugins/tarball.ts";
import { rejection } from "../../support.ts";
import { tempRoot, writeFiles } from "./support.ts";

/** A gzipped tarball of `files` (a POSIX pax archive, long names in pax records), in a new folder. */
async function tarball(files: Readonly<Record<string, string>>): Promise<string> {
	const dir = await tempRoot();
	await writeFiles(join(dir, "in"), files);
	execFileSync("tar", ["--format=pax", "-czf", join(dir, "out.tgz"), "-C", join(dir, "in"), "."]);
	return join(dir, "out.tgz");
}

describe("unpackedSize", () => {
	it("sums the entries' sizes, pax records (a long name) not counted", async () => {
		const long = `${"d".repeat(120)}/${"f".repeat(120)}.txt`;
		const file = await tarball({ "a.txt": "x".repeat(1000), "b/c.txt": "y".repeat(513), [long]: "z".repeat(7) });
		expect(await unpackedSize(file, 1_000_000, context)).toBe(1520);
	});

	it("stops past the bound, answering more than it", async () => {
		const file = await tarball({ "a.txt": "x".repeat(600), "b.txt": "y".repeat(600) });
		expect(await unpackedSize(file, 700, context)).toBeGreaterThan(700);
	});

	it("refuses a file that is no tar archive", async () => {
		const dir = await tempRoot();
		const file = join(dir, "junk.tgz");
		await writeFile(file, gzipSync(Buffer.from("not a tar archive at all ".repeat(100))));
		expect(await rejection(unpackedSize(file, 1000, context))).toMatchObject({
			message: "the packed package is not a tar archive",
		});
	});
});
