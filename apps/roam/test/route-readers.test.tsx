// Back as WebKit tells it, one listener at a time with React drawing in between (`held-traversals.ts`): everything that
// reads the page's address is drawn together, never the new address in one component beside the old one in another.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate, useScreenId } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect } from "react";
import { useAddress } from "../src/api/v1/web/route.ts";
import { LISTENERS_APART } from "./held-traversals.ts";

/** What each reader drew last, and all of them after every commit. */
const drew: Record<string, string> = {};
const commits: string[] = [];

function Reader({ name, read }: { readonly name: string; readonly read: () => string }) {
	const value = read();
	useLayoutEffect(() => {
		drew[name] = value;
		// After the commit's last effect.
		queueMicrotask(() => commits.push(Object.values(drew).join(" ")));
	});
	return null;
}

const useScreen = () => (useScreenId() === (history.state as { roamEntry?: string }).roamEntry ? "new" : "old");

describe("the readers of the page's address", () => {
	for (const told of ["both", "popstate"] as const)
		it(`are drawn together after a Back in WebKit (told by ${told})`, async () => {
			// biome-ignore lint/security/noGlobalEval: a script of the browser tests, run before the page's listeners.
			window.eval(LISTENERS_APART);
			if (told === "popstate")
				navigation.addEventListener("currententrychange", (event) => event.stopImmediatePropagation());
			const page = await componentPage({ builtIns: [], address: "/w/pi/first" });
			page.render(
				<>
					<Reader name="a" read={useAddress} />
					<Reader name="b" read={useAddress} />
					<Reader name="screen" read={useScreen} />
				</>,
			);
			await waitFor(() => assert.equal(drew.b, "/w/pi/first"));
			navigate("/w/pi/second");
			await waitFor(() => assert.equal(drew.b, "/w/pi/second"));
			commits.length = 0;
			history.back();
			await waitFor(() => assert.equal(drew.b, "/w/pi/first"));
			assert.deepEqual([...new Set(commits)], ["/w/pi/first /w/pi/first new"]);
		});
});
