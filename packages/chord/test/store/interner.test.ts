// Tests of a cached table's interner (ERNDL-1354): one string per value however many holders, a short number per value
// that a released one never gives again, and a value released with its last holder.

import { describe, expect, it } from "vitest";
import { Interner } from "../../src/store/interner.ts";

describe("interning", () => {
	it("gives every holder of a value the first string it was given", () => {
		const interner = new Interner();
		const first = ["018f", "-a1"].join("");
		const second = ["018f-", "a1"].join("");
		expect(interner.acquire(first)).toBe(first);
		expect(interner.acquire(second)).toBe(first);
		expect(interner.size).toBe(1);
	});

	it("numbers values in order and never gives a released number again", () => {
		const interner = new Interner();
		interner.acquire("a");
		interner.acquire("b");
		expect([interner.id("a"), interner.id("b")]).toEqual([0, 1]);
		interner.release("a");
		expect(interner.id("a")).toBeUndefined();
		interner.acquire("a");
		expect(interner.id("a")).toBe(2);
	});

	it("releases a value with its last holder", () => {
		const interner = new Interner();
		interner.acquire("a");
		interner.acquire("a");
		interner.release("a");
		expect(interner.id("a")).toBe(0);
		interner.release("a");
		expect(interner.size).toBe(0);
	});
});
