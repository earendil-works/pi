// The add dialog's offers (`add-offers.ts`): grouped by interface, then by plugin, kinds implementing none by plugin,
// a plugin with one entry a plain row, each plugin's by title; the search's words each start a word of the folded
// title; default ticks in words per party, and what an unticked party sends; the grouping's work linear in the offers.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { KindName } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { defaultsOf, groupOffers, listed, withoutOf } from "../add-offers.ts";
import { EVERYONE } from "../contract.ts";

const offer = (kind: KindName, plugin: string, title: string, face = "") =>
	({ makes: "thing", kind, plugin: ids.plugin(plugin), implements: ids.kind(face), title }) as const;

describe("the add dialog's offers", () => {
	const offers = [
		offer(ids.kind("ssh.host"), "ssh", "SSH host", "@earendil-works/p4-environments.machine"),
		offer(ids.kind("env.device"), "env", "This device", "@earendil-works/p4-environments.machine"),
		offer(ids.kind("env.cloud"), "env", "Cloud box", "@earendil-works/p4-environments.machine"),
		offer(ids.kind("@earendil-works/p4-notes.notes"), "notes", "Notes"),
		offer(ids.kind("check.list"), "check", "Checklist"),
		offer(ids.kind("check.board"), "check", "Board"),
	];

	it("groups by interface, then by plugin; a one-entry plugin is a plain row; titles in order", () => {
		assert.deepEqual(groupOffers(offers, ""), [
			{
				kind: "interface",
				name: "@earendil-works/p4-environments.machine",
				plugins: [
					{ plugin: "env", heading: true, offers: [offers[2], offers[1]] },
					{ plugin: "ssh", heading: false, offers: [offers[0]] },
				],
			},
			{ kind: "plugin", plugins: { plugin: "check", heading: true, offers: [offers[5], offers[4]] } },
			{ kind: "plugin", plugins: { plugin: "notes", heading: false, offers: [offers[3]] } },
		]);
	});

	it("filters by the search's words at word starts, folded", () => {
		const found = groupOffers(offers, "box");
		assert.deepEqual(found, [
			{
				kind: "interface",
				name: "@earendil-works/p4-environments.machine",
				plugins: [{ plugin: "env", heading: false, offers: [offers[2]] }],
			},
		]);
	});

	it("groups in work linear in the offers: twice the offers, about twice the array visits (no copy per insertion)", () => {
		const visits = (count: number) => {
			const many = Array.from({ length: count }, (_, i) => offer(ids.kind(`p.k${i}`), "p", `K${i}`, "face"));
			const iterate = Array.prototype[Symbol.iterator];
			let counted = 0;
			// Counts every array iteration groupOffers makes (spreads and for-of loops alike).
			Array.prototype[Symbol.iterator] = function* (this: unknown[]) {
				for (let i = 0; i < this.length; i++) {
					counted += 1;
					yield this[i];
				}
			} as typeof iterate;
			try {
				assert.equal(groupOffers(many, "").length, 1);
			} finally {
				Array.prototype[Symbol.iterator] = iterate;
			}
			return counted;
		};
		const hundred = visits(100);
		const twoHundred = visits(200);
		assert.ok(twoHundred <= 2.5 * hundred, JSON.stringify({ hundred, twoHundred }));
	});

	it("previews default ticks per party in words; an unticked party sends all of its defaults withheld", () => {
		const labels: Record<string, string> = { read: "Read", write: "Write" };
		assert.deepEqual(
			defaultsOf({ everyone: ["read", "write"], agents: [] }, (tick) => labels[tick] ?? tick),
			[{ party: EVERYONE, ticks: ["Read", "Write"] }],
		);
		assert.equal(listed(["Read", "Write", "Edit"], " and "), "Read, Write and Edit");
		assert.equal(listed(["Read"], " and "), "Read");
		assert.equal(withoutOf(new Set()), undefined);
		assert.deepEqual(withoutOf(new Set(["agents"] as const)), { agents: "all" });
	});
});
