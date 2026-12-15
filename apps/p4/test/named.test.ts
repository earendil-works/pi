// Named contexts (`named.ts`): one React context per name on the page, whichever copy of a contract asks, so a provider
// in one plugin's copy and a reader in another's meet. Its fallback is data, kept for the page's life: a function there
// (or one nested in an object) is refused by the type, while a provider's value may hold callbacks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { namedContext } from "@earendil-works/p4/v1/web";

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
		// @ts-expect-error A function as the fallback: it would keep the first asker's code for the page's life.
		namedContext<Choice>("test.named.callback-fallback", () => {});
		type Scope = { readonly close: () => void } | undefined;
		// @ts-expect-error A callback nested in the fallback is code all the same.
		namedContext<Scope>("test.named.nested-fallback", { close: () => {} });
		const data = namedContext<{ readonly depth: number } | undefined>("test.named.data", { depth: 1 });
		assert.equal(data.displayName, "test.named.data");
	});
});
