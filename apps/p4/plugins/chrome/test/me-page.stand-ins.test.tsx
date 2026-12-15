// The person's own page (`me-page.tsx`) on page stand-ins at a desktop's width, their sign-ins (`MySignIns`) the
// case's and this page's own sign-in its token in this tab's storage: an owner is marked Owner in the head, once (their
// details below say it no second time), a member not at all; this browser's Sign out sends one request for two clicks
// while its answer is on its way, and says its failure in the chrome's words. In a browser (`me-page.test.ts`): the
// sign-ins listed and ended at both widths, and the name renamed in place (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type EpochMs,
	ordered,
	PAGE_SIGN_IN_STORAGE,
	type PiPersonRow,
	SIGN_OUT_PATH,
} from "@earendil-works/p4/v1";
import { MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { MePage } from "../me-page.tsx";
import { SIGN_OUT_FAILED } from "./chrome-page.ts";

const anna = ids.person("anna");

/** This page's own sign-in. */
const OWN: MySignIn = {
	signIn: "s1" as MySignIn["signIn"],
	provider: "test",
	label: "Chrome · Linux",
	kind: "browser",
	createdAt: 1000 as EpochMs,
	lastUsedAt: 2000 as EpochMs,
};

/** Anna's sign-ins: this browser's. */
const SIGN_INS: StandIn = (() => {
	const rows = standInRows("my-sign-ins", ordered(MySignIn, { key: ["signIn"] }), [OWN]);
	return {
		serve: (host) => {
			rows.serve(host);
			host.serve(MySignIns, (_params, _principal, self) => ({
				list: rows.list(self, "list").value,
				more: async () => null,
				revoke: async () => true,
			}));
		},
	};
})();

let page: PageStandIns | undefined;
const realFetch = globalThis.fetch;

afterEach(async () => {
	globalThis.fetch = realFetch;
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Anna's `/me`, an owner or a member, this tab's sign-in `s1`. */
async function opened(owner: boolean): Promise<PageStandIns> {
	const row: PiPersonRow = { person: anna, name: "Anna", owner, machineOwner: false, firstRole: null, roleCount: 0 };
	page = await pageStandIns(
		{
			as: { person: anna, name: "Anna", owner },
			tree: { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Pi" },
			people: [row],
			serve: [SIGN_INS],
			// The chrome's words and the preferences' editors registry it reads.
			builtIns: ["chrome", "things", "layout", "preferences"],
			viewport: DESKTOP,
		},
		context,
	);
	sessionStorage.setItem(PAGE_SIGN_IN_STORAGE, "s1.secret");
	page.render(<MePage />);
	return page;
}

describe("the person's own page on stand-ins (desktop)", () => {
	it("marks an owner in the head, once; a member not at all", async () => {
		await opened(true);
		await waitFor(() => assert.equal(document.querySelector("[data-me] [data-me-owner]")?.textContent, "Owner"));
		// Their details show their groups, no second Owner.
		await present("[data-things-person-groups]");
		const owners = [...document.querySelectorAll("[data-me] *")].filter(
			(element) => element.children.length === 0 && element.textContent === "Owner",
		);
		assert.equal(owners.length, 1, "Owner once");
		await page!.close(context);
		page = undefined;
		await opened(false);
		await present("[data-things-person-groups]");
		assert.ok(document.querySelector("[data-me-owner]") === null, "a member not marked");
	});

	// Astra, ERNDL-1271 round 1: a second click while the first is on its way.
	it("sends one sign-out for two clicks while its answer is on its way, and shows its failure", async () => {
		await opened(false);
		await page!.user.click(await present("[data-this-browser]"));
		const signOut = await present("[data-sign-in-out]");
		let sent = 0;
		let answer: (response: Response) => void = () => {};
		globalThis.fetch = async (input) => {
			assert.equal(String(input), SIGN_OUT_PATH, "only the sign-out is sent");
			sent++;
			return new Promise<Response>((resolve) => {
				answer = resolve;
			});
		};
		await page!.user.click(signOut);
		await waitFor(() => assert.ok(sent === 1 && (signOut as HTMLButtonElement).disabled, "sent once, disabled"));
		signOut.click();
		answer(new Response(null, { status: 500 }));
		await waitFor(() => assert.equal(document.querySelector("[data-error-line]")?.textContent, SIGN_OUT_FAILED));
		assert.equal(sent, 1, "one sign-out for two clicks");
	});
});
