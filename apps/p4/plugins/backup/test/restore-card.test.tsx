// The owner's restore card (`restore-card.tsx`, `RestoreCard`) on page stand-ins: two backups found under one machine's
// name are told apart by the end of their device ids, which is random, not their start, which a UUIDv7 fills with its
// time: two Pis set up within the same 65 seconds have the same first eight digits. The browser twin
// (`restore-card.test.ts`) shows the card on a fresh Pi's home, at both widths.

import assert from "node:assert/strict";
import { it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { pageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { componentOf } from "@earendil-works/p4/v1/web";
import { LocationPicker } from "@earendil-works/p4/v1/web/sessions";
import { waitFor } from "@testing-library/dom";
import { BackupKind } from "../contract.ts";
import { RestoreCard } from "../restore-card.tsx";

/** Two devices made in the same millisecond: UUIDv7s of one time, so the same first digits, and other random ends. */
const DEVICES = ["019b1c2d-3e4f-7a01-8b2c-3d4e5f601234", "019b1c2d-3e4f-7a02-9c3d-4e5f6a71abcd"];

it("tells two backups under one machine's name apart by the end of their device ids", async (t) => {
	const page = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna", owner: true },
			tree: {
				workspace: ids.workspace("pi"),
				kind: ids.kind("pi.things.pi"),
				name: "Pi",
				things: [
					{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
				],
			},
			components: [componentOf(LocationPicker, () => null)],
			serve: [
				standIn(BackupKind, () => ({
					enabled: () => constant(false),
					target: () => constant(null),
					server: () => constant(null),
					counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
					setEnabled: async () => null,
					setTarget: async () => null,
					restore: async () => null,
					isNew: async () => true,
					backupsIn: async () => DEVICES.map((device) => ({ device, name: "laptop" })),
				})),
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(<RestoreCard />);
	await page.user.click(
		await waitFor(() => {
			const radius = document.querySelector<HTMLElement>("[data-backup-restore-radius]");
			assert.ok(radius);
			return radius;
		}),
	);
	const choices = await waitFor(() => {
		const buttons = [...document.querySelectorAll("[data-backup-restore-device]")];
		assert.equal(buttons.length, 2);
		return buttons;
	});
	assert.deepEqual(
		choices.map((button) => button.getAttribute("data-backup-restore-device")),
		DEVICES,
	);
	assert.deepEqual(
		choices.map((button) => button.textContent),
		["laptop · 5f601234", "laptop · 6a71abcd"],
	);
});
