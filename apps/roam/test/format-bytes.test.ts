// `formatBytes` (`/v1`, `src/api/v1/shared/format-bytes.ts`): a size in the largest unit that keeps the number at least
// 1, 1000 to a step, at most one decimal, bytes in words and the larger units short, in the language of the message
// rendering it (through `formatNumber`; Intl's units: "bytes", "kB", "MB", ...).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createLanguage, formatBytes, plugin } from "@earendil-works/pi-roam/v1";

/** A message giving a size, as the files plugin's `size` and the composer's `fileSize` do. */
const messages = plugin("roam-test.bytes").messages({ en: { size: (bytes: number) => formatBytes(bytes) } });

/** `bytes` as a message renders it in `locale` (a language with no catalog of its own: the numbers follow the locale). */
const sized = (locale: string, bytes: number) =>
	messages.in(createLanguage(locale, { catalogs: new Map(), own: new Map(), locales: [] }, () => {}))("size", bytes);

describe("formatBytes", () => {
	it("takes the largest unit keeping the number at least 1, 1000 to a step", () => {
		assert.deepEqual(
			[0, 21, 999, 1000, 1250, 412_000, 1_250_000, 3_000_000_000, 7_000_000_000_000].map((bytes) =>
				sized("en", bytes),
			),
			["0 bytes", "21 bytes", "999 bytes", "1 kB", "1.3 kB", "412 kB", "1.3 MB", "3 GB", "7 TB"],
		);
	});

	it("says one byte in the singular", () => {
		assert.equal(sized("en", 1), "1 byte");
	});

	it("stays at terabytes past them", () => {
		assert.equal(sized("en", 5_000_000_000_000_000), "5,000 TB");
	});

	it("writes the number and unit in the language of the message rendering it", () => {
		assert.deepEqual(
			[21, 1500, 2_500_000].map((bytes) => sized("de", bytes)),
			["21 Byte", "1,5 kB", "2,5 MB"],
		);
	});
});
