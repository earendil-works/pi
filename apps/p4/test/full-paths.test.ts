// Full paths by their system's rules (`src/api/v1/shared/full-paths.ts`, in `/v1`), POSIX's and Windows' side by side
// on any platform: the rules a path's spelling picks, the schema pattern every full-path brand checks at the wire
// (`FolderPath`), taking a path apart and joining it (`.` and `..` resolved, a `..` at a root staying there), the
// folder holding it and its last name, the names below a folder (case ignored on Windows), the words from a home
// (`~`), a `file:` URL's path, and the address's segments of a path and back.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	checkValue,
	FolderPath,
	fileUrlPath,
	fromHome,
	isFullPath,
	lastName,
	normalPath,
	POSIX_PATHS,
	parentPath,
	pathBelow,
	pathRules,
	pathSegments,
	resolvedPath,
	segmentsPath,
	TypedPath,
	WINDOWS_PATHS,
} from "@earendil-works/p4/v1";

describe("the rules a path's spelling picks", () => {
	it("takes `/` for POSIX's, a drive's or a share's root for Windows', and neither for a relative path", () => {
		assert.equal(pathRules("/home/anna"), POSIX_PATHS);
		assert.equal(pathRules("C:\\Users\\anna"), WINDOWS_PATHS);
		assert.equal(pathRules("c:/Users"), WINDOWS_PATHS);
		assert.equal(pathRules("\\\\server\\share\\docs"), WINDOWS_PATHS);
		assert.equal(pathRules("\\\\server\\share"), WINDOWS_PATHS);
		for (const path of ["", "src/app.ts", "~/code", "C:", "C:relative", "\\\\server", "..\\x"])
			assert.equal(pathRules(path), undefined, path);
	});

	it("checks the same at the wire: `TypedPath` takes a full path of either system, nothing else", () => {
		for (const path of [
			"/",
			"/home/anna",
			"/a//b/",
			"C:\\",
			"C:\\Users\\anna",
			"D:/work",
			"c:/x\\",
			"\\\\server\\share\\x",
		]) {
			assert.equal(checkValue(TypedPath, path), undefined, path);
			assert.equal(isFullPath(path), true, path);
		}
		for (const path of ["home/anna", "~/code", "C:", "C:work", "\\\\server", ""]) {
			assert.notEqual(checkValue(TypedPath, path), undefined, path);
			assert.equal(isFullPath(path), false, path);
		}
	});

	it("checks a placed folder's spelling at the wire: `FolderPath` takes a path joined as its system joins one", () => {
		for (const path of ["/", "/home/anna", "C:\\", "C:\\Users\\anna", "\\\\server\\share\\", "\\\\server\\share\\x"])
			assert.equal(checkValue(FolderPath, path), undefined, path);
		for (const path of [
			"/a//b",
			"/a/",
			"/a/./b",
			"/a/../b",
			"C:/work",
			"C:\\x\\",
			"C:\\a/b",
			"\\\\server\\share",
			"D:",
		])
			assert.notEqual(checkValue(FolderPath, path), undefined, path);
	});
});

describe("joining and taking apart", () => {
	it("reads a relative path in a folder by the folder's rules, `.` and `..` resolved, a `..` at a root staying", () => {
		assert.equal(resolvedPath("/home/anna", "code/./pi/../p4"), "/home/anna/code/p4");
		assert.equal(resolvedPath("/", "../etc"), "/etc");
		assert.equal(resolvedPath("C:\\Users\\anna", "code/pi\\..\\p4"), "C:\\Users\\anna\\code\\p4");
		assert.equal(resolvedPath("C:/", "..\\Windows"), "C:\\Windows");
		assert.equal(resolvedPath("\\\\server\\share", "docs"), "\\\\server\\share\\docs");
		assert.equal(resolvedPath("src", "app.ts"), undefined, "no full folder, no rules");
	});

	it("reads a full path as itself, by its own rules", () => {
		assert.equal(resolvedPath("/home/anna", "D:\\work"), "D:\\work");
		assert.equal(resolvedPath("C:\\Users", "/tmp/x"), "/tmp/x");
	});

	it("keeps POSIX's `\\` in a name: only Windows splits there", () => {
		assert.equal(resolvedPath("/tmp", "a\\b"), "/tmp/a\\b");
		assert.equal(lastName("/tmp/a\\b"), "a\\b");
	});

	it("normalizes a doubled or trailing separator and a Windows `/`", () => {
		assert.equal(normalPath("/home//anna/"), "/home/anna");
		assert.equal(normalPath("C:/Users//anna/"), "C:\\Users\\anna");
		assert.equal(normalPath("relative/x"), undefined);
	});

	it("answers the folder holding a path, the root holding itself, and a path's last name", () => {
		assert.equal(parentPath("/home/anna"), "/home");
		assert.equal(parentPath("/home"), "/");
		assert.equal(parentPath("/"), "/");
		assert.equal(parentPath("C:\\Users\\anna"), "C:\\Users");
		assert.equal(parentPath("C:\\Users"), "C:\\");
		assert.equal(parentPath("C:\\"), "C:\\");
		assert.equal(lastName("C:\\Users\\anna\\notes.md"), "notes.md");
		assert.equal(lastName("src/app.ts"), "app.ts");
		assert.equal(lastName("C:\\"), "");
		assert.equal(lastName("/"), "");
	});
});

describe("below a folder", () => {
	it("answers the names below it, none for the folder itself, `undefined` outside it", () => {
		assert.deepEqual(pathBelow("/home/anna", "/home/anna/code/pi"), ["code", "pi"]);
		assert.deepEqual(pathBelow("/home/anna/", "/home/anna"), []);
		assert.equal(pathBelow("/home/anna", "/home/annabel"), undefined);
		assert.equal(pathBelow("/home/anna", "/home"), undefined);
		assert.deepEqual(pathBelow("/", "/etc"), ["etc"]);
	});

	it("ignores case on Windows, never across drives or systems", () => {
		assert.deepEqual(pathBelow("C:\\Users\\Anna", "c:\\users\\anna\\Code"), ["Code"]);
		assert.equal(pathBelow("C:\\Users\\anna", "D:\\Users\\anna\\code"), undefined);
		assert.equal(pathBelow("/home/Anna", "/home/anna/code"), undefined, "POSIX keeps case");
		assert.equal(pathBelow("/home/anna", "C:\\home\\anna"), undefined);
	});

	it("says a path from its home with the home's separator, never from a home at a root", () => {
		assert.equal(fromHome("/home/anna", "/home/anna"), "~");
		assert.equal(fromHome("/home/anna/code/pi", "/home/anna"), "~/code/pi");
		assert.equal(fromHome("C:\\Users\\anna\\code", "C:\\Users\\anna"), "~\\code");
		assert.equal(fromHome("/etc", "/home/anna"), undefined);
		assert.equal(fromHome("/etc", "/"), undefined);
		assert.equal(fromHome("C:\\Windows", "C:\\"), undefined);
	});
});

describe("file URLs", () => {
	it("answers a POSIX URL's path, and a Windows drive's without the slash before it", () => {
		assert.equal(fileUrlPath(new URL("file:///home/anna/a%20b.md")), "/home/anna/a b.md");
		assert.equal(fileUrlPath(new URL("file:///C:/Users/anna/notes.md")), "C:/Users/anna/notes.md");
	});
});

describe("an address's segments", () => {
	it("gives a POSIX path's names, and a Windows path's root first as its own segment", () => {
		assert.deepEqual(pathSegments("/home/anna"), ["home", "anna"]);
		assert.deepEqual(pathSegments("/"), []);
		assert.deepEqual(pathSegments("C:\\Users\\anna"), ["C:", "Users", "anna"]);
		assert.deepEqual(pathSegments("C:\\"), ["C:"]);
		assert.deepEqual(pathSegments("\\\\server\\share\\docs"), ["\\\\server\\share", "docs"]);
	});

	it("round-trips CJK, an ideographic space, NFD Hangul and a share's Japanese names, as they are", () => {
		for (const path of [
			"C:\\Users\\anna\\文書\\議事録　12月.md",
			`/home/anna/${"한글".normalize("NFD")}`,
			"\\\\server\\share\\データ",
		]) {
			assert.equal(segmentsPath(pathSegments(path)), path, path);
			// The address encodes each segment (UTF-8) and decodes it back unchanged.
			const encoded = pathSegments(path).map((segment) => decodeURIComponent(encodeURIComponent(segment)));
			assert.equal(segmentsPath(encoded), path, `${path} through the address`);
		}
	});

	it("reads them back into the same path, and refuses an empty, `.` or `..` name or a separator in one", () => {
		for (const path of ["/home/anna", "/", "C:\\Users\\anna", "C:\\", "\\\\server\\share\\docs"])
			assert.equal(segmentsPath(pathSegments(path)), path, path);
		for (const names of [
			["home", ""],
			["home", ".."],
			["C:", "."],
			["C:", "a\\b"],
		])
			assert.equal(segmentsPath(names), undefined, names.join(" "));
		assert.equal(segmentsPath(["a\\b"]), "/a\\b", "a POSIX name may hold a `\\`");
	});
});
