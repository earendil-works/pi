// Tests of a cached table's interner (ERNDL-1354, ERNDL-1382): at most two strings per value however many holders (a
// value held once is its number alone), a short number per value that a released one never gives again, and a value
// released with its last holder.

import { describe, expect, it } from "vitest";
import { Interner } from "../../src/store/interner.ts";

describe("interning", () => {
	it("a value is at most two strings: its first holder's, and the second holder's, which every later holder gets", () => {
		const interner = new Interner();
		const [first, second, third] = [
			["018f", "-a1"],
			["018f-", "a1"],
			["01", "8f-a1"],
		].map((parts) => parts.join(""));
		expect(interner.acquire(first)).toBe(first);
		expect(interner.acquire(second)).toBe(second);
		expect(interner.acquire(third)).toBe(second);
		expect([interner.size, interner.id(third)]).toEqual([1, 0]);
	});

	it("a value held once is its number alone, released with its holder; held twice, released with the second", () => {
		const interner = new Interner();
		interner.acquire("once");
		interner.release("once");
		expect([interner.size, interner.id("once")]).toEqual([0, undefined]);
		interner.acquire("twice");
		interner.acquire("twice");
		interner.release("twice");
		expect([interner.size, interner.id("twice")]).toEqual([1, 1]);
		interner.release("twice");
		expect(interner.size).toBe(0);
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
