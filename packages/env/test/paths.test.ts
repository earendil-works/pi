import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { envPathsOn, piFoldersOn, remoteToolsDir } from "../src/paths.ts";

/** The layout's shared fixture (docs/paths.md), which the daemon's and p4's tests check too. */
type Fixture = {
	cases: {
		name: string;
		platform: NodeJS.Platform;
		home: string;
		env: Record<string, string>;
		expect: {
			pi: { config: string; data: string; state: string; cache: string };
			env: { data: string; state: string };
			tools: string;
		};
	}[];
};

const fixture = JSON.parse(readFileSync(new URL("../docs/platform-paths.json", import.meta.url), "utf8")) as Fixture;

describe("piFoldersOn", () => {
	// A Pi's folders are named below the family folder of their kind (p4 checks the names below).
	it.each(fixture.cases)("$name", ({ platform, home, env, expect: expected }) => {
		const folders = piFoldersOn(platform, env, home);
		const separator = platform === "win32" ? "\\" : "/";
		for (const kind of ["config", "data", "state", "cache"] as const) {
			expect(expected.pi[kind].startsWith(`${folders[kind]}${separator}`), kind).toBe(true);
			expect(expected.pi[kind].slice(folders[kind].length + 1).split(separator), kind).toHaveLength(2);
		}
	});
});

describe("envPathsOn", () => {
	it.each(fixture.cases)("$name", ({ platform, home, env, expect: expected }) => {
		expect(envPathsOn(platform, env, home)).toEqual({ ...expected.env, tools: expected.tools });
	});
});

describe("remoteToolsDir", () => {
	it("places the daemon by the remote's system, home and data folder", () => {
		expect(remoteToolsDir({ platform: "darwin", home: "/Users/ada" })).toBe(
			"/Users/ada/Library/Application Support/Pi/Tools",
		);
		expect(remoteToolsDir({ platform: "linux", home: "/home/ada" })).toBe("/home/ada/.local/share/pi/tools");
		expect(remoteToolsDir({ platform: "android", home: "/home/ada", dataHome: "/srv/share" })).toBe(
			"/srv/share/pi/tools",
		);
		expect(remoteToolsDir({ platform: "windows", home: "C:\\Users\\ada" })).toBe(
			"C:\\Users\\ada\\AppData\\Local\\Pi\\Tools",
		);
		expect(remoteToolsDir({ platform: "windows", home: "C:\\Users\\ada", dataHome: "D:\\Local" })).toBe(
			"D:\\Local\\Pi\\Tools",
		);
	});
});
