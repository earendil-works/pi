import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
	canonicalizePath,
	getCwdRelativePath,
	getPathComparisonKey,
	isLocalPath,
	isPathWithin,
	normalizePath,
	normalizeWindowsShellPath,
	pathsEqual,
	resolveLinkUrl,
	resolvePath,
	shortenHomePath,
} from "../src/utils/paths.ts";

let tempDir: string;

afterEach(() => {
	if (tempDir) {
		rmSync(tempDir, { recursive: true, force: true });
		tempDir = "";
	}
});

function createTempDir(): string {
	tempDir = mkdtempSync(join(tmpdir(), "pi-paths-"));
	return tempDir;
}

describe("path comparison", () => {
	const originalPlatform = Object.getOwnPropertyDescriptor(process, "platform");

	afterEach(() => {
		if (originalPlatform) Object.defineProperty(process, "platform", originalPlatform);
	});

	function simulatePlatform(platform: NodeJS.Platform): void {
		Object.defineProperty(process, "platform", { value: platform });
	}

	// Regression test for https://github.com/earendil-works/pi/issues/10488
	it("treats drive letters and path components case-insensitively on Windows", () => {
		simulatePlatform("win32");
		expect(getPathComparisonKey("c:\\Users\\me\\.agents\\skills")).toBe(
			getPathComparisonKey("C:\\Users\\Me\\.agents\\skills"),
		);
		expect(pathsEqual("c:\\Users\\me", "C:/Users/Me/")).toBe(true);
		expect(pathsEqual("C:\\Users\\me", "D:\\Users\\me")).toBe(false);
		expect(isPathWithin("C:\\Users\\Me", "c:\\users\\me\\project")).toBe(true);
		expect(isPathWithin("C:\\Users\\Me", "C:\\Users\\Me2")).toBe(false);
		expect(isPathWithin("C:\\", "c:\\Users")).toBe(true);
		expect(isPathWithin("\\\\server\\share", "\\\\SERVER\\Share\\folder")).toBe(true);
	});

	it("keeps casing on case-sensitive platforms", () => {
		simulatePlatform("linux");
		expect(pathsEqual("/home/me", "/home/Me")).toBe(false);
		expect(isPathWithin("/home/me", "/home/Me/project")).toBe(false);
	});

	it("isPathWithin matches whole path segments", () => {
		simulatePlatform("linux");
		expect(isPathWithin("/home/me", "/home/me")).toBe(true);
		expect(isPathWithin("/home/me", "/home/me/project")).toBe(true);
		expect(isPathWithin("/home/me/", "/home/me/project")).toBe(true);
		expect(isPathWithin("/home/me", "/home/me2")).toBe(false);
		expect(isPathWithin("/", "/home")).toBe(true);
	});

	it("shortenHomePath replaces only a leading home directory", () => {
		simulatePlatform("linux");
		expect(shortenHomePath("/home/me", "/home/me")).toBe("~");
		expect(shortenHomePath("/home/me/project", "/home/me")).toBe("~/project");
		expect(shortenHomePath("/home/me2/project", "/home/me")).toBe("/home/me2/project");
		expect(shortenHomePath("/home/Me/project", "/home/me")).toBe("/home/Me/project");
		expect(shortenHomePath("/etc/passwd", "/")).toBe("~/etc/passwd");
		expect(shortenHomePath("home/me/project", "/home/me")).toBe("home/me/project");
		expect(shortenHomePath("/home/me/project", "")).toBe("/home/me/project");
	});

	it("shortenHomePath ignores casing and keeps separators on Windows", () => {
		simulatePlatform("win32");
		expect(shortenHomePath("c:\\users\\me\\project", "C:\\Users\\Me")).toBe("~\\project");
		expect(shortenHomePath("\\\\server\\share\\folder", "\\\\server\\share")).toBe("~\\folder");
	});
});

describe("canonicalizePath", () => {
	it("returns the real path for a regular file", () => {
		const dir = createTempDir();
		const file = join(dir, "file.txt");
		writeFileSync(file, "hello");
		expect(canonicalizePath(file)).toBe(realpathSync(file));
	});

	it("resolves symlinks to their targets", () => {
		const dir = createTempDir();
		const target = join(dir, "target.txt");
		const link = join(dir, "link.txt");
		writeFileSync(target, "hello");
		symlinkSync(target, link);
		expect(canonicalizePath(link)).toBe(realpathSync(target));
	});

	it("resolves directory symlinks", () => {
		const dir = createTempDir();
		const targetDir = join(dir, "target-dir");
		const linkDir = join(dir, "link-dir");
		mkdirSync(targetDir);
		symlinkSync(targetDir, linkDir, "dir");
		expect(canonicalizePath(linkDir)).toBe(realpathSync(targetDir));
	});

	it("falls back to the raw path when the target does not exist", () => {
		const dir = createTempDir();
		const nonexistent = join(dir, "no-such-file");
		expect(canonicalizePath(nonexistent)).toBe(nonexistent);
	});

	it("falls back to the raw path for a dangling symlink", () => {
		const dir = createTempDir();
		const target = join(dir, "target.txt");
		const link = join(dir, "link.txt");
		// Create a symlink whose target does not exist.
		symlinkSync(target, link);
		// realpathSync would throw, so canonicalizePath returns the link path.
		expect(canonicalizePath(link)).toBe(link);
	});
});

describe("getCwdRelativePath", () => {
	it("keeps cwd-relative names that start with dots", () => {
		const cwd = join(tmpdir(), "pi-paths-cwd");
		expect(getCwdRelativePath(join(cwd, "..config", "AGENTS.md"), cwd)).toBe(join("..config", "AGENTS.md"));
	});

	it("rejects parent-directory traversals", () => {
		const cwd = join(tmpdir(), "pi-paths-cwd");
		expect(getCwdRelativePath(join(cwd, "..", "AGENTS.md"), cwd)).toBeUndefined();
	});
});

describe("resolvePath", () => {
	it("expands only home tilde shortcuts", () => {
		const cwd = join(tmpdir(), "pi-paths-cwd");
		expect(normalizePath("~")).toBe(homedir());
		expect(normalizePath("~/file.txt")).toBe(join(homedir(), "file.txt"));
		expect(resolvePath("~draft.md", cwd)).toBe(resolve(cwd, "~draft.md"));
		expect(normalizePath("~draft.md")).toBe("~draft.md");
	});

	it("resolves relative paths against the base directory", () => {
		const cwd = join(tmpdir(), "pi-paths-cwd");
		expect(resolvePath("subdir/file.txt", cwd)).toBe(resolve(cwd, "subdir/file.txt"));
		expect(resolvePath("subdir/file.txt", pathToFileURL(cwd).href)).toBe(resolve(cwd, "subdir/file.txt"));
	});

	it("accepts file URLs", () => {
		const dir = createTempDir();
		const filePath = join(dir, "file with spaces.txt");
		expect(resolvePath(pathToFileURL(filePath).href, join(dir, "base"))).toBe(resolve(filePath));
	});

	it("throws for invalid file URLs", () => {
		expect(() => resolvePath("file:///%E0%A4%A")).toThrow();
	});

	it("preserves POSIX absolute paths with literal percent sequences", () => {
		if (process.platform === "win32") {
			return;
		}

		const dir = createTempDir();
		for (const filePath of [join(dir, "report%2026.md"), join(dir, "foo%2Fbar"), join(dir, "malformed%A.md")]) {
			expect(resolvePath(filePath, join(dir, "base"))).toBe(resolve(filePath));
		}
	});

	it("does not treat Windows file URL pathname strings as native paths", () => {
		if (process.platform !== "win32") {
			return;
		}

		const dir = createTempDir();
		const filePath = join(dir, "dir", "SKILL.md");
		const pathname = pathToFileURL(filePath).pathname;
		expect(pathname).toMatch(/^\/[A-Za-z]:/);
		expect(resolvePath(pathname, "E:\\project")).toBe(resolve(pathname));
	});
});

describe("normalizeWindowsShellPath", () => {
	it("converts Git Bash, MSYS, Cygwin, and WSL drive paths", () => {
		expect(normalizeWindowsShellPath("/c/Users/example/project")).toBe("C:\\Users\\example\\project");
		expect(normalizeWindowsShellPath("/cygdrive/d/work")).toBe("D:\\work");
		expect(normalizeWindowsShellPath("/mnt/e/source")).toBe("E:\\source");
		expect(normalizeWindowsShellPath("/c")).toBe("C:\\");
	});

	it("leaves other path forms unchanged", () => {
		for (const path of [
			"C:/Users/example",
			"C:\\Users\\example",
			"//server/share/file",
			"/c/Users\\example",
			"relative/file",
			"/tmp/file",
		]) {
			expect(normalizeWindowsShellPath(path)).toBe(path);
		}
	});

	it.runIf(process.platform === "win32")("is applied by normal path handling on Windows", () => {
		expect(normalizePath("/c/Users/example")).toBe("C:\\Users\\example");
		expect(resolvePath("/mnt/c/Users/example", "D:\\work")).toBe(resolve("C:/Users/example"));
	});
});

describe("isLocalPath", () => {
	it("returns true for bare names", () => {
		expect(isLocalPath("my-package")).toBe(true);
	});

	it("returns true for relative paths", () => {
		expect(isLocalPath("./foo")).toBe(true);
	});

	it("returns true for file URLs", () => {
		expect(isLocalPath("file:///tmp/foo")).toBe(true);
	});

	it("returns false for npm: protocol", () => {
		expect(isLocalPath("npm:package")).toBe(false);
	});

	it("returns false for git: protocol", () => {
		expect(isLocalPath("git://repo")).toBe(false);
	});

	it("returns false for https: protocol", () => {
		expect(isLocalPath("https://example.com")).toBe(false);
	});
});

describe("resolveLinkUrl", () => {
	it("keeps URLs a terminal can open", () => {
		expect(resolveLinkUrl("https://pi.dev/", "/repo")).toBe("https://pi.dev/");
		expect(resolveLinkUrl("mailto:a@b.c", "/repo")).toBe("mailto:a@b.c");
	});

	it("resolves existing file paths against cwd and drops line suffixes", () => {
		const dir = createTempDir();
		const file = join(dir, "notes.md");
		writeFileSync(file, "");
		const url = pathToFileURL(file).href;
		expect(resolveLinkUrl("notes.md", dir)).toBe(url);
		expect(resolveLinkUrl("notes.md:12", dir)).toBe(url);
		expect(resolveLinkUrl("notes.md#L3-L5", dir)).toBe(url);
		expect(resolveLinkUrl(file, "/elsewhere")).toBe(url);
	});

	it("returns undefined for links that point nowhere", () => {
		const dir = createTempDir();
		expect(resolveLinkUrl("missing.md", dir)).toBeUndefined();
		expect(resolveLinkUrl("\u2026", dir)).toBeUndefined();
		expect(resolveLinkUrl("#section", dir)).toBeUndefined();
		expect(resolveLinkUrl("vscode://file/x", dir)).toBeUndefined();
	});
});
