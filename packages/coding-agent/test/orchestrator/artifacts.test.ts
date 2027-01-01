import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { ArtifactStore } from "../../src/core/orchestrator/artifacts.ts";

const dirs: string[] = [];

function tempDir(): string {
	const dir = mkdtempSync(join(tmpdir(), "orc-artifacts-"));
	dirs.push(dir);
	return dir;
}

afterEach(() => {
	for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("ArtifactStore", () => {
	it("stores text and reads it back", () => {
		const store = ArtifactStore.open(tempDir());
		const id = store.put("hello");
		expect(id).toMatch(/^sha256-[0-9a-f]{64}$/);
		expect(store.get(id)).toBe("hello");
	});

	it("reuses the id for identical content", () => {
		const store = ArtifactStore.open(tempDir());
		expect(store.put("same")).toBe(store.put("same"));
		expect(store.put("same")).not.toBe(store.put("different"));
	});

	it("round-trips JSON", () => {
		const store = ArtifactStore.open(tempDir());
		const id = store.putJson({ a: 1, b: ["x"] });
		expect(JSON.parse(store.get(id))).toEqual({ a: 1, b: ["x"] });
	});

	it("rejects artifact ids that could escape the directory", () => {
		const store = ArtifactStore.open(tempDir());
		expect(() => store.path("../escape")).toThrow("invalid artifact id");
	});
});
