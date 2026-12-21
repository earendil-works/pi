// The public address's part where a link works only on this device (`address-parts.tsx`) on page stand-ins: for a
// holder with Edit on the public address, what a host name does and a link to its Settings; for a reader, nothing.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { useThing, useThings, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { HostNameOffer } from "../address-parts.tsx";
import { PublicAddressKind } from "../contract.ts";
import { messages } from "../messages.ts";

const pi = ids.workspace("pi");
const address = ids.thing("address", PublicAddressKind);

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/** The offer on a page whose person holds the public address with `ticks`. */
async function opened(ticks: readonly string[]): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			builtIns: ["things"],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [{ thing: address, kind: PublicAddressKind.name, name: "Public address", ticks }],
			},
			serve: [
				standIn(PublicAddressKind, ({ self }) => ({
					hosts: () => standInValue<string[]>([]).watch(self),
					others: () => standInValue<string[]>([]).watch(self),
					change: async () => [],
				})),
			],
		},
		context,
	);
	page.render(
		<>
			<HostNameOffer />
			<Held />
		</>,
	);
	return page;
}

/**
 * What the offer holds (Pi, its things of the kind, the public address), held alike and marked once all are ready: the
 * offer has drawn what it draws by then.
 */
function Held() {
	const workspace = useWorkspace(PI_WORKSPACE, ["info"]);
	const listed = useThings(pi, { kind: PublicAddressKind });
	const hold = useThing(PublicAddressKind, pi, address, []);
	const ready =
		workspace.kind === "ready" &&
		workspace.held.data.info.present &&
		listed.kind === "ready" &&
		hold.kind === "ready";
	return ready ? <span data-test-held="" /> : null;
}

describe("the offer of a host name", () => {
	it("says what a host name does and links to the public address's Settings, for a holder with Edit", async () => {
		const on = await opened(["read", "edit"]);
		await on.screen.findByText(messages("offerHost"));
		const link = await on.screen.findByRole("link", { name: messages("offerOpen") });
		assert.ok(link.getAttribute("href")?.includes(address), link.getAttribute("href") ?? "");
		assert.deepEqual(on.errors, []);
	});

	it("is nothing for a reader", async () => {
		const on = await opened(["read"]);
		await on.screen.findByText((_text, element) => element?.hasAttribute("data-test-held") === true);
		assert.ok(document.querySelector("[data-public-address-offer]") === null);
		assert.deepEqual(on.errors, []);
	});
});
