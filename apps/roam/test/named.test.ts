// Named contexts (`named.ts`): one React context per name on the page, whichever copy of a contract asks, so a provider
// in one plugin's copy and a reader in another's meet. Its fallback is data, kept for the page's life: a function there
// (or one nested in an object) is refused by the type, while a provider's value may hold callbacks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namedContext } from "@earendil-works/pi-roam/v1/web";

describe("a named context", () => {
	it("is the same object for every ask of its name, made with the first ask's fallback", () => {
		const first = namedContext<string>("test.named.first", "fallback");
		assert.equal(namedContext<string>("test.named.first", "another"), first);
		assert.equal(first.displayName, "test.named.first");
		assert.notEqual(namedContext<string>("test.named.second", "fallback"), first);
	});

	it("is shared by two versions of a declaration, each asking with its own data fallback", () => {
		const old = namedContext<"parent" | "path">("test.named.versions", "parent");
		const next = namedContext<"parent" | "path" | "none">("test.named.versions", "none");
		assert.equal(next, old);
	});

	it("takes data as its fallback, never code, while its value type may hold callbacks", () => {
		type Choice = ((visible: boolean) => void) | undefined;
		const choice = namedContext<Choice>("test.named.callback", undefined);
		assert.equal(choice.displayName, "test.named.callback");
		const callback = () => {};
		// @ts-expect-error A function as the fallback: it would keep the first asker's code for the page's life.
		namedContext<Choice>("test.named.callback-fallback", callback);
		// @ts-expect-error Nor where the declared type is any object.
		namedContext<object>("test.named.object-fallback", callback);
		// @ts-expect-error A callback in the fallback is code all the same.
		namedContext<{ readonly close?: () => void }>("test.named.member-fallback", { close: callback });
		// @ts-expect-error Nested deeper too.
		namedContext<{ readonly nested: object }>("test.named.nested-fallback", { nested: { close: callback } });
		// The data part of a type that also allows a callback: data, taken.
		const data = namedContext<{ readonly depth: number; readonly on?: () => void }>("test.named.data", { depth: 1 });
		assert.equal(data.displayName, "test.named.data");
		assert.equal(namedContext<unknown>("test.named.unknown", "data").displayName, "test.named.unknown");
	});
});
