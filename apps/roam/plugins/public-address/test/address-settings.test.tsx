// The public address's Settings part (`address-settings.tsx`) on page stand-ins. With Edit: a row per host name, the
// page's own marked; what is typed is added as a host name (a URL cut to its host), something else refused in words
// with nothing sent; a row's ✕ asks first, then removes; its ✎ opens a sheet changing the name (one change: the old
// removed, the new added); the names other plugins allow are said under them. A reader sees the names and no
// control. Under them, for the reader too, the sign-in plugin's "Sign in another device" (its page facet's), whose
// press asks for a link at the page's origin.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs, ordered } from "@earendil-works/pi-roam/v1";
import { MySignIn, MySignIns } from "@earendil-works/pi-roam/v1/sign-in";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AddressSettings, SETTINGS_READ } from "../address-settings.tsx";
import { PublicAddressKind } from "../contract.ts";

const pi = ids.workspace("pi");
const address = ids.thing("address", PublicAddressKind);

/** The part, held as its host holds it. */
function Settings({ readOnly }: { readonly readOnly: boolean }) {
	const hold = useThing(PublicAddressKind, pi, address, SETTINGS_READ);
	return hold.kind === "ready" ? (
		<AddressSettings
			held={hold.held}
			readOnly={readOnly}
			kept={null}
			route={NO_ROUTE}
			thing={address}
			workspace={pi}
		/>
	) : null;
}

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** A change the part sent. */
type Change = { readonly add?: readonly string[]; readonly remove?: readonly string[] };

/** The person's sign-ins, none listed; `linkDevice` recorded and answered with a link at the origin asked. */
const ROWS = standInRows("my-sign-ins", ordered(MySignIn, { key: ["signIn"] }), []);

/** The person's sign-ins, as `ROWS` and `linkDevice`'s answer say. */
const SIGN_INS: StandIn = {
	serve: (host, calls) => {
		ROWS.serve(host);
		host.serve(MySignIns, (_params, _principal, self) => ({
			list: ROWS.list(self, "list").value,
			more: async () => null,
			revoke: async () => false,
			linkDevice: (args, ctx) =>
				calls.answer({ contract: "pi.sign-in.mine", params: {}, method: "linkDevice", args }, ctx),
		}));
	},
};

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The part on a page, its host names `first` (and the page's own), with `ticks`; the changes it sends. */
async function opened(
	ticks: readonly string[] = ["read", "edit"],
	beforeChange?: () => Promise<void>,
	readOnly = false,
): Promise<{
	readonly on: PageStandIns;
	readonly changes: Change[];
	readonly replaceHosts: (names: string[]) => void;
}> {
	const hosts = standInValue<string[]>(["a.example"]);
	const changes: Change[] = [];
	const on = await pageStandIns(
		{
			builtIns: ["things", "sign-in"],
			answers: (call) =>
				call.method === "linkDevice"
					? {
							url: `${(call.args as { readonly origin: string }).origin}/_pi-roam/sign-in/link/#p.secret`,
							expiresAt: (Date.now() + 10 * 60_000) as EpochMs,
						}
					: undefined,
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: address, kind: PublicAddressKind.name, name: "Public address", ticks }],
			},
			serve: [
				SIGN_INS,
				standIn(PublicAddressKind, ({ self }) => ({
					hosts: () => hosts.watch(self),
					others: () => standInValue<string[]>(["other.example"]).watch(self),
					change: async (change: Change) => {
						changes.push(change);
						await beforeChange?.();
						const kept = hosts.value.filter((host) => !(change.remove ?? []).includes(host));
						hosts.set([...kept, ...(change.add ?? [])]);
						return hosts.value;
					},
				})),
			],
		},
		context,
	);
	page = on;
	// The page's own host name is the stand-in window's, there once the page is.
	hosts.set(["a.example", window.location.host]);
	on.render(<Settings readOnly={readOnly} />);
	await on.screen.findByText("a.example");
	return { on, changes, replaceHosts: (names) => hosts.set(names) };
}

describe("the public address's Settings", () => {
	it("lists the host names, the page's own marked, and what other plugins allow", async () => {
		const { on } = await opened();
		await waitFor(() =>
			assert.ok(
				document
					.querySelector(`[data-public-address-host="${window.location.host}"]`)
					?.textContent?.includes("This page"),
			),
		);
		await on.screen.findByText("Other plugins allow: other.example.");
	});

	it("adds what is typed as a host name, and refuses what names none with nothing sent", async () => {
		const { on, changes } = await opened();
		const field = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("input[data-public-address-new]");
			assert.ok(found !== null);
			return found;
		});
		await on.user.type(field, "not a host{Enter}");
		await on.screen.findByText(/Enter a host name of letters/);
		assert.deepEqual(changes, []);
		await on.user.clear(field);
		await on.user.type(field, "https://B.Example/path{Enter}");
		await waitFor(() => assert.deepEqual(changes, [{ add: ["b.example"] }]));
		await on.screen.findByText("b.example");
	});

	it("adds by button without losing the next draft while that change is pending", async () => {
		const pending = Promise.withResolvers<void>();
		const { on, changes } = await opened(undefined, () => pending.promise);
		const field = on.screen.getByRole<HTMLInputElement>("textbox", { name: "Host name" });
		await on.user.type(field, "b.example");
		await on.user.click(on.screen.getByRole("button", { name: "Add" }));
		await on.user.clear(field);
		await on.user.type(field, "next.example{Enter}");
		pending.resolve();
		await on.screen.findByText("b.example");
		await waitFor(() => assert.ok(!on.screen.getByRole("button", { name: "Add" }).hasAttribute("aria-busy")));
		assert.equal(field.value, "next.example");
		assert.deepEqual(changes, [{ add: ["b.example"] }]);
	});

	it("asks before removing a host name, then removes it", async () => {
		const { on, changes } = await opened();
		await on.user.click(on.screen.getByRole("button", { name: "Remove a.example" }));
		await on.user.click(await on.screen.findByRole("button", { name: "Remove" }));
		await waitFor(() => assert.deepEqual(changes, [{ remove: ["a.example"] }]));
	});

	it("changes a host name in a sheet: the old removed, the new added, in one change", async () => {
		const { on, changes } = await opened();
		await on.user.click(on.screen.getByRole("button", { name: "Change a.example" }));
		const field = await waitFor(() => {
			const found = document.querySelector<HTMLInputElement>("input[data-public-address-changed]");
			assert.ok(found !== null);
			return found;
		});
		await on.user.clear(field);
		await on.user.type(field, "c.example");
		await on.user.click(on.screen.getByRole("button", { name: "Save" }));
		await waitFor(() => assert.deepEqual(changes, [{ remove: ["a.example"], add: ["c.example"] }]));
	});

	it("warns about losing the current page and cancels without a write", async () => {
		const { on, changes } = await opened();
		await on.user.click(on.screen.getByRole("button", { name: `Change ${window.location.host}` }));
		await on.screen.findByText(/stops working once the name changes/);
		await on.user.click(on.screen.getByRole("button", { name: "Cancel" }));
		await waitFor(() => assert.ok(document.querySelector("[data-public-address-change]") === null));
		assert.deepEqual(changes, []);
	});

	it("dismisses the draft when another writer removes the original host", async () => {
		const { on, changes, replaceHosts } = await opened();
		await on.user.click(on.screen.getByRole("button", { name: "Change a.example" }));
		await on.screen.findByRole("button", { name: "Save" });
		replaceHosts([window.location.host]);
		await waitFor(() => assert.ok(document.querySelector("[data-public-address-change]") === null));
		assert.deepEqual(changes, []);
	});

	it("rejects invalid or duplicate edits, then retries the same Enter submission after refusal", async () => {
		const first = Promise.withResolvers<void>();
		let attempts = 0;
		const { on, changes } = await opened(undefined, async () => {
			if (++attempts === 1) await first.promise;
		});
		await on.user.click(on.screen.getByRole("button", { name: "Change a.example" }));
		const save = await on.screen.findByRole("button", { name: "Save" });
		const field = document.querySelector<HTMLInputElement>("[data-public-address-changed]")!;
		assert.ok(save.hasAttribute("data-disabled"));
		await on.user.clear(field);
		await on.user.type(field, "https://A.Example/path{Enter}");
		assert.ok(save.hasAttribute("data-disabled"));
		await on.user.clear(field);
		await on.user.type(field, "not a name{Enter}");
		await on.screen.findByText(/Enter a host name of letters/);
		await on.user.clear(field);
		await on.user.type(field, `${window.location.host}{Enter}`);
		await on.screen.findByText("This host name is already in the list.");
		assert.deepEqual(changes, []);
		await on.user.clear(field);
		await on.user.type(field, "https://B.example/x{Enter}");
		await waitFor(() => assert.equal(changes.length, 1));
		assert.ok(field.readOnly);
		assert.equal(save.getAttribute("aria-busy"), "true");
		first.reject(new Error("Request refused"));
		await on.screen.findByRole("alert");
		assert.equal(field.value, "https://B.example/x");
		await on.user.click(save);
		await on.screen.findByText("b.example");
		const change = { remove: ["a.example"], add: ["b.example"] };
		assert.deepEqual(changes, [change, change]);
	});

	it("keeps inherited Settings read-only even for a holder with Edit", async () => {
		const { on } = await opened(["read", "edit"], undefined, true);
		await on.screen.findByText("a.example");
		assert.ok(document.querySelector("[data-public-address-new], [data-public-address-change-open]") === null);
		assert.ok(on.screen.queryByRole("button", { name: "Remove a.example" }) === null);
	});

	it("shows a reader the host names and no control", async () => {
		const { on } = await opened(["read"]);
		assert.ok(document.querySelector("[data-public-address-new]") === null, "no field adding one");
		assert.ok(on.screen.queryByRole("button", { name: "Remove a.example" }) === null, "no remove");
		assert.ok(on.screen.queryByRole("button", { name: "Change a.example" }) === null, "no change");
	});

	it("offers a reader too to sign in another device, a link at the page's origin", async () => {
		const { on } = await opened(["read"]);
		await on.screen.findByText("Other devices");
		await on.user.click(await on.screen.findByRole("button", { name: "Sign in another browser on this device" }));
		await waitFor(() =>
			assert.equal(
				document.querySelector<HTMLInputElement>("[data-device-link-url]")?.value,
				`${window.location.origin}/_pi-roam/sign-in/link/#p.secret`,
			),
		);
	});
});
