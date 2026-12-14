import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmdirSync,
	rmSync,
	symlinkSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
	expandPath,
	findExisting,
	localEntry,
	readCandidates,
	resolveReadPath,
	resolveToCwd,
} from "../src/core/tools/path-utils.ts";

/** Where the read tools find `name` in `cwd` on the local file system. */
async function lookUp(name: string, cwd: string): Promise<string> {
	return (await findExisting(readCandidates(name, cwd), localEntry)).candidate.absolutePath;
}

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

		// A name may really hold a Unicode space (U+3000 in Japanese and Chinese names)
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

		// What `write` creates, never rewritten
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

			// The narrow no-break space variant before AM/PM finds it
			expect(result).toBe(join(tempDir, macosName));
		});

		// The path as written comes first, the space-normalized one only as a fallback
		for (const [name, plain] of [
			["会議\u3000メモ.md", "会議 メモ.md"],
			["my\u00A0notes.md", "my notes.md"],
			["Screenshot 2024-01-01 at 10.00.00\u202FAM.png", "Screenshot 2024-01-01 at 10.00.00 AM.png"],
		]) {
			it(`should find ${JSON.stringify(name)} as written, not its plain-space sibling`, async () => {
				writeFileSync(join(tempDir, name), "real");
				writeFileSync(join(tempDir, plain), "sibling");
				expect(resolveReadPath(name, tempDir)).toBe(join(tempDir, name));
				expect(await lookUp(name, tempDir)).toBe(join(tempDir, name));
			});
		}

		it("should find a plain-space name from a no-break or ideographic space", async () => {
			writeFileSync(join(tempDir, "my notes.md"), "notes");
			writeFileSync(join(tempDir, "会議 メモ.md"), "memo");
			expect(resolveReadPath("my\u00A0notes.md", tempDir)).toBe(join(tempDir, "my notes.md"));
			expect(await lookUp("会議\u3000メモ.md", tempDir)).toBe(join(tempDir, "会議 メモ.md"));
		});

		it("should find a plain-space name's variant from a no-break space", () => {
			const curly = "Capture d\u2019\u00e9cran 2024-01-01.png";
			writeFileSync(join(tempDir, curly), "capture");
			expect(resolveReadPath("Capture d'\u00e9cran\u00A02024-01-01.png", tempDir)).toBe(join(tempDir, curly));
		});

		it("should return the path as written when nothing matches", async () => {
			expect(resolveReadPath("会議\u3000メモ.md", tempDir)).toBe(join(tempDir, "会議\u3000メモ.md"));
			expect(await lookUp("my\u00A0notes.md", tempDir)).toBe(join(tempDir, "my\u00A0notes.md"));
		});

		it("should ask the given check instead of the local file system", async () => {
			const asked: string[] = [];
			const plain = join(tempDir, "my notes.md");
			const found = await findExisting(readCandidates("my\u00A0notes.md", tempDir), (candidate) => {
				asked.push(candidate);
				return candidate === plain ? true : undefined;
			});
			expect(found).toEqual({
				kind: "found",
				candidate: { spelling: "my notes.md", absolutePath: plain },
				answer: true,
			});
			expect(asked).toEqual([join(tempDir, "my\u00A0notes.md"), plain]);
		});

		it("should handle macOS screenshot lowercase am/pm variant (en_AU locale)", () => {
			// Some locales like en_AU use lowercase am/pm in screenshot names
			const macosName = "Screenshot 2024-01-01 at 10.00.00\u202Fam.png"; // U+202F + lowercase
			const userName = "Screenshot 2024-01-01 at 10.00.00 am.png"; // regular space + lowercase

			// Create file with macOS-style name
			writeFileSync(join(tempDir, macosName), "content");

			// User provides regular space path
			const result = resolveReadPath(userName, tempDir);

			// The AM/PM variant matches case-insensitively
			expect(result).toBe(join(tempDir, macosName));
		});
	});

	describe("readCandidates and findExisting", () => {
		let dir: string;

		beforeEach(() => {
			dir = mkdtempSync(join(tmpdir(), "path-utils-lookup-"));
		});

		afterEach(() => {
			rmSync(dir, { recursive: true, force: true });
		});

		/** Whether `name` names an entry in `dir` now. */
		function onDisk(name: string): boolean {
			return existsSync(join(dir, name));
		}

		/** The spellings of `path` the read tools try, in order: each form of it, then of it with plain spaces. */
		function forms(path: string): string[] {
			const decomposed = path.normalize("NFD");
			return [
				path,
				path.replace(" AM.", "\u202FAM."),
				decomposed,
				path.replace("'", "\u2019"),
				decomposed.replace("'", "\u2019"),
			];
		}

		it("tries every spelling in order, deduplicated, and stops at the first that names an entry", async () => {
			const path = "d'\u00e9\u3000 AM.txt";
			const expected = [...new Set([...forms(path), ...forms("d'\u00e9  AM.txt")])].map((name) => join(dir, name));
			for (let hit = 0; hit <= expected.length; hit++) {
				const asked: string[] = [];
				const lookup = await findExisting(readCandidates(path, dir), (candidate) => {
					asked.push(candidate);
					return asked.length === hit + 1 ? true : undefined;
				});
				expect(lookup.candidate.absolutePath).toBe(expected[hit] ?? expected[0]);
				expect(lookup.kind).toBe(hit < expected.length ? "found" : "missing");
				expect(asked).toEqual(expected.slice(0, hit + 1));
			}
		});

		// On disk, a store that treats NFC and NFD as one name (APFS) removes both forms at once: each step expects the
		// first spelling still there. Distinct forms' order is the fake store's test below.
		it("finds the first spelling still on disk, for every Unicode space", async () => {
			const spaces = [0xa0, ...Array.from({ length: 11 }, (_, i) => 0x2000 + i), 0x202f, 0x205f, 0x3000];
			for (const code of spaces) {
				const space = String.fromCodePoint(code);
				const path = `10 AM.d'\u00e9${space}memo`;
				const names = [...new Set([...forms(path), ...forms(path.replace(space, " "))])];
				for (const name of names) writeFileSync(join(dir, name), "x");
				for (let next = names.find(onDisk); next !== undefined; next = names.find(onDisk)) {
					expect(await lookUp(path, dir)).toBe(join(dir, next));
					rmSync(join(dir, next));
				}
				expect(await lookUp(path, dir)).toBe(join(dir, path));
			}
		});

		it("finds the first spelling a normalization-insensitive store holds", async () => {
			const files = new Set<string>();
			const key = (path: string) => path.normalize("NFD");
			const path = "10 AM.d'\u00e9\u2000memo";
			const names = [...new Set([...forms(path), ...forms(path.replace("\u2000", " "))])];
			for (const name of names) files.add(key(join(dir, name)));
			const held = (name: string) => files.has(key(join(dir, name)));
			for (let next = names.find(held); next !== undefined; next = names.find(held)) {
				const lookup = await findExisting(readCandidates(path, dir), (candidate) =>
					files.has(key(candidate)) ? true : undefined,
				);
				expect(lookup.candidate.absolutePath).toBe(join(dir, next));
				files.delete(key(join(dir, next)));
			}
		});

		it("varies only the given spelling, never the working folder or home", () => {
			const cwd = join(dir, "O'Brien caf\u00e9 10 AM.d");
			const places = readCandidates("plan.md", cwd).map((candidate) => candidate.absolutePath);
			expect(places).toEqual([join(cwd, "plan.md")]);
			const home = readCandidates("~/plan\u00A0b.md", cwd).map((candidate) => candidate.spelling);
			expect(home).toEqual(["~/plan\u00A0b.md", "~/plan b.md"]);
		});

		it("asks nothing about a path with one spelling", async () => {
			const lookup = await findExisting(readCandidates("plan.md", dir), () => {
				throw new Error("asked");
			});
			expect(lookup).toEqual({
				kind: "unchecked",
				candidate: { spelling: "plan.md", absolutePath: join(dir, "plan.md") },
			});
		});

		it("takes a folder or a dangling link named as written, which lstat sees", async () => {
			mkdirSync(join(dir, "a\u00A0b"));
			symlinkSync("missing", join(dir, "c\u00A0d"));
			writeFileSync(join(dir, "a b"), "x");
			writeFileSync(join(dir, "c d"), "x");
			expect(await lookUp("a\u00A0b", dir)).toBe(join(dir, "a\u00A0b"));
			expect(await lookUp("c\u00A0d", dir)).toBe(join(dir, "c\u00A0d"));
			expect(resolveReadPath("c\u00A0d", dir)).toBe(join(dir, "c\u00A0d"));
		});

		it("moves on only for absence (ENOENT): any other rejection, ENOTDIR too, ends the lookup on its spelling", async () => {
			for (const code of ["EIO", "ENOTDIR"]) {
				const asked: string[] = [];
				const error = Object.assign(new Error("not here"), { code });
				const lookup = await findExisting(readCandidates("a\u00A0b", dir), (candidate) => {
					asked.push(candidate);
					if (asked.length === 1) throw Object.assign(new Error("missing"), { code: "ENOENT" });
					throw error;
				});
				expect(lookup).toEqual({
					kind: "failed",
					candidate: { spelling: "a b", absolutePath: join(dir, "a b") },
					error,
				});
				expect(asked).toEqual([join(dir, "a\u00A0b"), join(dir, "a b")]);
			}
		});

		it("keeps a file URL's drive in its forms", () => {
			const spellings = readCandidates("file:///C:/notes/10%20AM.txt", dir).map((candidate) => candidate.spelling);
			expect(spellings.slice(0, 2)).toEqual(["file:///C:/notes/10%20AM.txt", "file:///C:/notes/10%E2%80%AFAM.txt"]);
		});

		it("varies a file URL's decoded path, the URL as given first", () => {
			const url = pathToFileURL(join(dir, "caf\u00e9 10 AM.txt")).href;
			const places = readCandidates(url, dir).map((candidate) => candidate.absolutePath);
			expect(places[0]).toBe(join(dir, "caf\u00e9 10 AM.txt"));
			expect(places).toContain(join(dir, "caf\u00e9 10\u202FAM.txt"));
			expect(places).toContain(join(dir, "cafe\u0301 10 AM.txt"));
		});

		it("keeps the first absence when every spelling misses", async () => {
			const lookup = await findExisting(readCandidates("a\u00A0b", dir), localEntry);
			expect(lookup.kind).toBe("missing");
			expect(lookup).toMatchObject({ candidate: { spelling: "a\u00A0b" }, absence: { code: "ENOENT" } });
			expect(String((lookup as { absence: unknown }).absence)).toContain("a\u00A0b");
		});

		it("stops once its signal aborts, before and between probes", async () => {
			const asked: string[] = [];
			await expect(findExisting(readCandidates("a\u00A0b", dir), localEntry, AbortSignal.abort())).rejects.toThrow(
				"Operation aborted",
			);
			const controller = new AbortController();
			const lookup = findExisting(
				readCandidates("a\u00A0b", dir),
				(candidate) => {
					asked.push(candidate);
					controller.abort();
					return undefined;
				},
				controller.signal,
			);
			await expect(lookup).rejects.toThrow("Operation aborted");
			expect(asked).toEqual([join(dir, "a\u00A0b")]);
		});
	});
});
