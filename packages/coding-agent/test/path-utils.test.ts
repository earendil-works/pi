import { mkdtempSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { expandPath, resolveReadPath, resolveReadPathAsync, resolveToCwd } from "../src/core/tools/path-utils.ts";

describe("path-utils", () => {
	describe("expandPath", () => {
		it("should expand ~ to home directory", () => {
			const result = expandPath("~");
			expect(result).not.toContain("~");
		});

		it("should expand ~/path to home directory", () => {
			const result = expandPath("~/Documents/file.txt");
			expect(result).not.toContain("~/");
		});

		it("should keep tilde-prefixed filenames literal", () => {
			expect(expandPath("~draft.md")).toBe("~draft.md");
		});

		// #12758: a leading @ is part of the path, e.g. a project's @types/ directory
		it("should keep a leading @", () => {
			expect(expandPath("@types/global.d.ts")).toBe("@types/global.d.ts");
		});

		// ERNDL-1783: a name may really hold a Unicode space (U+3000 in Japanese and Chinese names)
		it("should keep Unicode spaces as written", () => {
			expect(expandPath("file\u00A0name.txt")).toBe("file\u00A0name.txt");
			expect(expandPath("会議\u3000メモ.md")).toBe("会議\u3000メモ.md");
		});
	});

	describe("resolveToCwd", () => {
		it("should resolve absolute paths as-is", () => {
			const absolutePath = resolve(tmpdir(), "absolute", "path", "file.txt");
			const result = resolveToCwd(absolutePath, resolve(tmpdir(), "some", "cwd"));
			expect(result).toBe(absolutePath);
		});

		it("should resolve relative paths against cwd", () => {
			const result = resolveToCwd("relative/file.txt", "/some/cwd");
			expect(result).toBe(resolve("/some/cwd", "relative/file.txt"));
		});

		it("should resolve tilde-prefixed filenames against cwd", () => {
			const cwd = join(tmpdir(), "pi-path-utils-cwd");
			expect(resolveToCwd("~draft.md", cwd)).toBe(resolve(cwd, "~draft.md"));
		});

		// #12758
		it("should resolve @-prefixed paths inside the @-named directory", () => {
			const cwd = join(tmpdir(), "pi-path-utils-cwd");
			expect(resolveToCwd("@types/global.d.ts", cwd)).toBe(resolve(cwd, "@types/global.d.ts"));
		});

		// ERNDL-1783: what `write` creates, never rewritten
		it("should resolve Unicode spaces as written", () => {
			const cwd = join(tmpdir(), "pi-path-utils-cwd");
			expect(resolveToCwd("会議\u3000メモ.md", cwd)).toBe(resolve(cwd, "会議\u3000メモ.md"));
			expect(resolveToCwd("my\u00A0notes.md", cwd)).toBe(resolve(cwd, "my\u00A0notes.md"));
		});
	});

	describe("resolveReadPath", () => {
		let tempDir: string;

		beforeEach(() => {
			tempDir = mkdtempSync(join(tmpdir(), "path-utils-test-"));
		});

		afterEach(() => {
			// Clean up temp files and directory
			try {
				const files = readdirSync(tempDir);
				for (const file of files) {
					unlinkSync(join(tempDir, file));
				}
				rmdirSync(tempDir);
			} catch {
				// Ignore cleanup errors
			}
		});

		it("should resolve existing file path", () => {
			const fileName = "test-file.txt";
			writeFileSync(join(tempDir, fileName), "content");

			const result = resolveReadPath(fileName, tempDir);
			expect(result).toBe(join(tempDir, fileName));
		});

		it("should handle NFC vs NFD Unicode normalization (macOS filenames with accents)", () => {
			// macOS stores filenames in NFD (decomposed) form:
			//   é = e + combining acute accent (U+0301)
			// Users typically type in NFC (composed) form:
			//   é = single character (U+00E9)
			//
			// Note: macOS APFS normalizes Unicode automatically, so both paths work.
			// This test verifies the NFD variant fallback works on systems that don't.

			// NFD: e (U+0065) + combining acute accent (U+0301)
			const nfdFileName = "file\u0065\u0301.txt";
			// NFC: é as single character (U+00E9)
			const nfcFileName = "file\u00e9.txt";

			// Verify they have different byte sequences
			expect(nfdFileName).not.toBe(nfcFileName);
			expect(Buffer.from(nfdFileName)).not.toEqual(Buffer.from(nfcFileName));

			// Create file with NFD name
			writeFileSync(join(tempDir, nfdFileName), "content");

			// User provides NFC path - should find the file (via filesystem normalization or our fallback)
			const result = resolveReadPath(nfcFileName, tempDir);
			// Result should contain the accented character (either NFC or NFD form)
			expect(result).toContain(tempDir);
			expect(result).toMatch(/file.+\.txt$/);
		});

		it("should handle curly quotes vs straight quotes (macOS filenames)", () => {
			// macOS uses curly apostrophe (U+2019) in screenshot filenames:
			//   Capture d'écran (U+2019)
			// Users typically type straight apostrophe (U+0027):
			//   Capture d'ecran (U+0027)

			const curlyQuoteName = "Capture d\u2019cran.txt"; // U+2019 right single quotation mark
			const straightQuoteName = "Capture d'cran.txt"; // U+0027 apostrophe

			// Verify they are different
			expect(curlyQuoteName).not.toBe(straightQuoteName);

			// Create file with curly quote name (simulating macOS behavior)
			writeFileSync(join(tempDir, curlyQuoteName), "content");

			// User provides straight quote path - should find the curly quote file
			const result = resolveReadPath(straightQuoteName, tempDir);
			expect(result).toBe(join(tempDir, curlyQuoteName));
		});

		it("should handle combined NFC + curly quote (French macOS screenshots)", () => {
			// Full macOS screenshot filename: "Capture d'écran" with NFD é and curly quote
			// Note: macOS APFS normalizes NFD to NFC, so the actual file on disk uses NFC
			const nfcCurlyName = "Capture d\u2019\u00e9cran.txt"; // NFC + curly quote (how APFS stores it)
			const nfcStraightName = "Capture d'\u00e9cran.txt"; // NFC + straight quote (user input)

			// Verify they are different
			expect(nfcCurlyName).not.toBe(nfcStraightName);

			// Create file with macOS-style name (curly quote)
			writeFileSync(join(tempDir, nfcCurlyName), "content");

			// User provides straight quote path - should find the curly quote file
			const result = resolveReadPath(nfcStraightName, tempDir);
			expect(result).toBe(join(tempDir, nfcCurlyName));
		});

		it("should handle macOS screenshot AM/PM variant with narrow no-break space", () => {
			// macOS uses narrow no-break space (U+202F) before AM/PM in screenshot names
			const macosName = "Screenshot 2024-01-01 at 10.00.00\u202FAM.png"; // U+202F
			const userName = "Screenshot 2024-01-01 at 10.00.00 AM.png"; // regular space

			// Create file with macOS-style name
			writeFileSync(join(tempDir, macosName), "content");

			// User provides regular space path
			const result = resolveReadPath(userName, tempDir);

			// This works because tryMacOSScreenshotPath() handles this case
			expect(result).toBe(join(tempDir, macosName));
		});

		// ERNDL-1783: the path as written comes first, the space-normalized one only as a fallback
		for (const [name, plain] of [
			["会議\u3000メモ.md", "会議 メモ.md"],
			["my\u00A0notes.md", "my notes.md"],
			["Screenshot 2024-01-01 at 10.00.00\u202FAM.png", "Screenshot 2024-01-01 at 10.00.00 AM.png"],
		]) {
			it(`should find ${JSON.stringify(name)} as written, not its plain-space sibling`, async () => {
				writeFileSync(join(tempDir, name), "real");
				writeFileSync(join(tempDir, plain), "sibling");
				expect(resolveReadPath(name, tempDir)).toBe(join(tempDir, name));
				expect(await resolveReadPathAsync(name, tempDir)).toBe(join(tempDir, name));
			});
		}

		it("should find a plain-space name from a no-break or ideographic space", async () => {
			writeFileSync(join(tempDir, "my notes.md"), "notes");
			writeFileSync(join(tempDir, "会議 メモ.md"), "memo");
			expect(resolveReadPath("my\u00A0notes.md", tempDir)).toBe(join(tempDir, "my notes.md"));
			expect(await resolveReadPathAsync("会議\u3000メモ.md", tempDir)).toBe(join(tempDir, "会議 メモ.md"));
		});

		it("should find a plain-space name's variant from a no-break space", () => {
			const curly = "Capture d\u2019\u00e9cran 2024-01-01.png";
			writeFileSync(join(tempDir, curly), "capture");
			expect(resolveReadPath("Capture d'\u00e9cran\u00A02024-01-01.png", tempDir)).toBe(join(tempDir, curly));
		});

		it("should return the path as written when nothing matches", async () => {
			expect(resolveReadPath("会議\u3000メモ.md", tempDir)).toBe(join(tempDir, "会議\u3000メモ.md"));
			expect(await resolveReadPathAsync("my\u00A0notes.md", tempDir)).toBe(join(tempDir, "my\u00A0notes.md"));
		});

		it("should ask the given check instead of the local file system", async () => {
			const asked: string[] = [];
			const plain = join(tempDir, "my notes.md");
			const found = await resolveReadPathAsync("my\u00A0notes.md", tempDir, (candidate) => {
				asked.push(candidate);
				return candidate === plain;
			});
			expect(found).toBe(plain);
			expect(asked[0]).toBe(join(tempDir, "my\u00A0notes.md"));
		});

		it("should handle macOS screenshot lowercase am/pm variant (en_AU locale)", () => {
			// Some locales like en_AU use lowercase am/pm in screenshot names
			const macosName = "Screenshot 2024-01-01 at 10.00.00\u202Fam.png"; // U+202F + lowercase
			const userName = "Screenshot 2024-01-01 at 10.00.00 am.png"; // regular space + lowercase

			// Create file with macOS-style name
			writeFileSync(join(tempDir, macosName), "content");

			// User provides regular space path
			const result = resolveReadPath(userName, tempDir);

			// This works because tryMacOSScreenshotPath() uses case-insensitive matching
			expect(result).toBe(join(tempDir, macosName));
		});
	});
});
