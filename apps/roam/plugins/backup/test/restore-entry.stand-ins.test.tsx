// The restore's entry (`restore-card.tsx`, `RestoreBackup` given `entry`) on page stand-ins: the entry, not the card,
// to Pi's owner while the backup says the Pi is new; nothing once the Pi is in use, nor to someone who isn't the owner.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { BackupKind } from "../contract.ts";
import { RestoreCard } from "../restore-card.tsx";

/** The backup thing, answering whether the Pi is new with `isNew`; how often it was asked in `asked`. */
function backup(isNew: boolean, asked: { count: number }) {
	return standIn(BackupKind, () => ({
		enabled: () => constant(false),
		target: () => constant(null),
		server: () => constant(null),
		counts: () => constant({ synced: 0, retrying: 0, paused: 0, stopped: 0 }),
		setEnabled: async () => null,
		setTarget: async () => null,
		restore: async () => null,
		backupsIn: async () => [],
		restoring: () => constant({ kind: "idle" }),
		cancelRestore: async () => null,
		isNew: async () => {
			asked.count++;
			return isNew;
		},
	}));
}

describe("the restore's entry", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The entry's page, as the owner (`owner`) or not, on a Pi new or in use (`isNew`). */
	async function offered(isNew: boolean, owner: boolean, asked: { count: number }): Promise<PageStandIns> {
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner },
				tree: {
					workspace: ids.workspace("pi"),
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [
						{ thing: ids.thing("backup", BackupKind), kind: BackupKind.name, name: "Backup", ticks: ["manage"] },
					],
				},
				serve: [backup(isNew, asked)],
			},
			context,
		);
		page.render(<RestoreCard entry={<p data-offer="">Restore it from a backup</p>} />);
		return page;
	}

	it("shows the entry, not the card, to the owner of a new Pi", async () => {
		await offered(true, true, { count: 0 });
		await waitFor(() => assert.ok(document.querySelector("[data-offer]") !== null));
		assert.ok(document.querySelector("[data-backup-restore]") === null, "no card");
	});

	it("shows nothing once the Pi is in use", async () => {
		const asked = { count: 0 };
		await offered(false, true, asked);
		await waitFor(() => assert.ok(asked.count > 0, "asked"));
		// The answer reached the page before the next round trip; React drew it on its next turn.
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.ok(document.querySelector("[data-offer]") === null, "no offer");
	});

	it("shows nothing to someone who isn't the owner, and asks nothing", async () => {
		const asked = { count: 0 };
		await offered(true, false, asked);
		await new Promise((resolve) => setTimeout(resolve, 50));
		assert.ok(document.querySelector("[data-offer]") === null, "no offer");
		assert.equal(asked.count, 0);
	});
});
