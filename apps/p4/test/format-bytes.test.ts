// `formatBytes` (`/v1/web`, `src/api/v1/web/format-bytes.ts`): a size in the largest unit that keeps the number at
// least 1, 1000 to a step, at most one decimal, in the locale given (Intl's units: "byte", "kB", "MB", ...).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatBytes } from "../src/api/v1/web/format-bytes.ts";

describe("formatBytes", () => {
	it("takes the largest unit keeping the number at least 1, 1000 to a step", () => {
		assert.deepEqual(
			[0, 21, 999, 1000, 1250, 412_000, 1_250_000, 3_000_000_000, 7_000_000_000_000].map((bytes) =>
				formatBytes(bytes, "en"),
			),
			["0 byte", "21 byte", "999 byte", "1 kB", "1.3 kB", "412 kB", "1.3 MB", "3 GB", "7 TB"],
		);
	});

	it("stays at terabytes past them", () => {
		assert.equal(formatBytes(5_000_000_000_000_000, "en"), "5,000 TB");
	});

	it("writes the number and unit as the locale does", () => {
		assert.deepEqual(
			[21, 1500, 2_500_000].map((bytes) => formatBytes(bytes, "de")),
			["21 Byte", "1,5 kB", "2,5 MB"],
		);
	});
});
