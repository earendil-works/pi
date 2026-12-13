// The backup thing's Settings part (`backup-settings.tsx`) on page stand-ins, its sessions' sheet open over 20
// sessions synced: the counts changing draws neither the sheet's list nor its lines again, and one session's row
// changing draws that session's line alone (the list keeps an unchanged row's object). The part in a browser on the
// real server: `web.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type EpochMs, ordered } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/p4/v1/testing/page";
import { useThing } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { BackupSettings } from "../backup-settings.tsx";
import { BackupKind, type Counts } from "../contract.ts";
import { BackupsList, SessionBackupRow } from "../own.ts";

const pi = ids.workspace("pi");
const backup = ids.thing("backup", BackupKind);

/** A part's route: none. */
const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };

/** The part, held as its host holds it. */
function Part() {
	const hold = useThing(BackupKind, pi, backup, []);
	return hold.kind === "ready" ? (
		<BackupSettings held={hold.held} readOnly route={NO_ROUTE} thing={backup} workspace={pi} />
	) : null;
}

/** The sessions in a state, the longest in it first. */
const RowOrder = ordered(SessionBackupRow, { key: ["session"], order: ["changedAt", "session"] });

/** Session `n`'s row, synced since `at`. */
const row = (n: number, at = n): SessionBackupRow => ({
	session: ids.session(`s${n}`),
	state: { kind: "synced" },
	changedAt: at as EpochMs,
});

describe("the backup's sessions sheet on the page", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws no line again for the counts, and only the line of the session that changed", async () => {
		const counts = standInValue<Counts>({ synced: 20, retrying: 0, paused: 0, stopped: 0 });
		const rows = standInRows(
			"backups",
			RowOrder,
			Array.from({ length: 20 }, (_, n) => row(n)),
		);
		page = await pageStandIns(
			{
				builtIns: ["things"],
				tree: {
					workspace: pi,
					kind: ids.kind("pi.things.pi"),
					name: "Pi",
					things: [{ thing: backup, kind: BackupKind.name, name: "Backup", ticks: ["manage"] }],
				},
				serve: [
					rows,
					standIn(BackupKind, ({ self, answer }) => ({
						enabled: () => constant(true),
						target: () => constant(null),
						server: () => constant(null),
						counts: () => counts.watch(self),
						setEnabled: (args, ctx) => answer("setEnabled", args, ctx),
						setTarget: (args, ctx) => answer("setTarget", args, ctx),
						isNew: (args, ctx) => answer("isNew", args, ctx),
						backupsIn: (args, ctx) => answer("backupsIn", args, ctx),
						restore: (args, ctx) => answer("restore", args, ctx),
					})),
					{
						serve: (host) =>
							host.serve(
								BackupsList,
								(_params, _principal, _admitted, self) => {
									const list = rows.list(self, "list", { first: 50 });
									return { list: list.value, more: (ctx) => list.more(ctx) };
								},
								{ admit: () => constant(allow({})) },
							),
					},
				],
			},
			context,
		);
		page.render(<Part />);
		// The synced row opens its sheet once its count is in.
		await waitFor(() => assert.equal(document.querySelector('[data-backup-count="synced"]')?.textContent, "20"));
		await page.user.click(document.querySelector('[data-backup-state="synced"]')!);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-backup-session]").length, 20));
		page.rendered("SessionLine");
		page.rendered("SessionsIn");
		page.rendered("BackupSettings");
		counts.set({ synced: 20, retrying: 1, paused: 0, stopped: 0 });
		await waitFor(() => assert.notEqual(page!.rendered("BackupSettings").length, 0));
		assert.deepEqual(page.rendered("SessionsIn"), [], "the open sheet not drawn again for the counts");
		assert.deepEqual(page.rendered("SessionLine"), []);
		rows.set(
			Array.from({ length: 20 }, (_, n) =>
				n === 3 ? { ...row(n), state: { kind: "paused", reason: "off" } } : row(n),
			),
		);
		await waitFor(() =>
			assert.doesNotMatch(document.querySelector('[data-backup-session="s3"]')?.textContent ?? "", /Backed up/),
		);
		assert.deepEqual(page.rendered("SessionLine"), [ids.session("s3")], "only the changed session's line");
		assert.deepEqual(page.errors, []);
	});
});
