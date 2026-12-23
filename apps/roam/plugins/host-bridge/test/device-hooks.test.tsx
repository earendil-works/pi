// The plugins' hooks (`contract.web.ts`) on page stand-ins, over the real device (`device.ts`) with a phone app the test
// plays: a press shares and is felt, a focused field has its keys, and every hook answers one function.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { useRef } from "react";
import { type ShareOutcome, useHaptic, useHostSupport, useKeyRow, useShare, useSharedIn } from "../contract.web.ts";
import { Device } from "../device.ts";
import { DeviceHosts } from "../device-host.ts";
import type { PageMessage } from "../spec/schemas.ts";

const TREE = { workspace: ids.workspace("pi"), kind: ids.kind("pi.things.pi"), name: "Root" };
const ALL = new Set(["haptic", "share", "keys", "compose"]);

let page: PageStandIns | undefined;
let device: Device | undefined;
afterEach(async () => {
	device?.stop();
	await page?.close(context);
	page = undefined;
	device = undefined;
});

/** A page whose device `device` is, and what it sent the phone app. */
async function opened(): Promise<PageMessage[]> {
	const sent: PageMessage[] = [];
	const made = new Device();
	device = made;
	page = await pageStandIns(
		{
			tree: TREE,
			facets: [
				{
					name: "device",
					facet: defineFacet((host, self) => {
						host.serve(DeviceHosts, { compose: (table) => table[0]?.value });
						self.contribute(DeviceHosts, made);
					}),
				},
			],
		},
		context,
	);
	made.start();
	made.connect(ALL, (message) => sent.push(message));
	return sent;
}

it("shares through the connected device from a plugin handler", async () => {
	const sent = await opened();
	let outcome: Promise<ShareOutcome> | undefined;
	function Share() {
		const share = useShare();
		return (
			<button
				type="button"
				onClick={() => {
					outcome = share({ text: "Note" });
				}}
			>
				Share
			</button>
		);
	}
	const { screen, user } = page!;
	page!.render(<Share />);
	await user.click(await screen.findByRole("button", { name: "Share" }));
	assert.equal(await outcome, "shared");
	assert.deepEqual(sent.at(-1), { kind: "share", version: 1, text: "Note" });
});

const KEYS = [{ id: "a", label: "A" }];

it("follows the device, gives a focused field its keys, and answers one function each", async () => {
	const sent = await opened();
	const seen = new Set<unknown>();
	const tapped: string[] = [];
	const Asking = ({ mark }: { readonly mark: string }) => {
		const within = useRef<HTMLDivElement>(null);
		const haptic = useHaptic();
		const share = useShare();
		seen.add(haptic).add(share);
		useKeyRow(within, KEYS, (id) => tapped.push(`${mark}:${id}`));
		const shared = useSharedIn();
		return (
			<div ref={within}>
				<input aria-label="field" />
				<button onClick={() => haptic("light")} type="button">
					{`${mark} ${useHostSupport("keys")} ${shared?.text ?? "nothing"}`}
				</button>
			</div>
		);
	};
	const { screen, user } = page!;
	page!.render(<Asking mark="first" />);
	await user.click(await screen.findByRole("button", { name: "first native nothing" }));
	assert.ok(sent.some((message) => message.kind === "haptic" && message.style === "light"));
	device!.receive({ kind: "compose", version: 1, id: "a", text: "words" });
	await screen.findByRole("button", { name: "first native words" });
	page!.render(<Asking mark="second" />);
	await user.click(await screen.findByLabelText("field"));
	await waitFor(() =>
		assert.deepEqual(sent.findLast((message) => message.kind === "keys")?.items, [{ id: "a", label: "A" }]),
	);
	device!.receive({ kind: "key", version: 1, id: "a" });
	assert.deepEqual(tapped, ["second:a"], "the latest render's handler");
	assert.equal(seen.size, 2, "the hooks' functions stay");
	assert.deepEqual(page!.errors, []);
});
