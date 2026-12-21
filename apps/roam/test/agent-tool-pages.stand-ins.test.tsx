// Tool page registrations: inherited values and Make show the same switches in the same groups, with different controls.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AnyKind, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PluginToolsKind } from "@earendil-works/pi-roam/v1/control";
import { PlacesToolsKind } from "@earendil-works/pi-roam/v1/harness";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { ids, PHONE, Place } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns, type StandIn, standIn } from "@earendil-works/pi-roam/v1/testing/page";
import { ReviewToolsKind } from "@earendil-works/pi-roam/v1/vcs";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { piKeysStandIn } from "./pi-keys-stand-in.ts";

const pi = ids.workspace("pi");
const team = ids.workspace("team");

/** Only the management switch is off. Neither reading nor staging a choice may write. */
function inherited() {
	return { disabled: () => constant<"manage"[]>(["manage"]), switchTool: async () => [] };
}

async function checkPage(
	kind: AnyKind,
	serve: StandIn,
	plugins: readonly string[],
	expected: readonly (readonly [string, readonly string[]])[],
	help: string,
) {
	const thing = ids.thing("tools", kind);
	const p = await pageStandIns(
		{
			as: { person: ids.person("anna"), name: "Anna" },
			builtIns: ["things", "preferences", "transcript", "harness", ...plugins],
			viewport: PHONE,
			kinds: [kind],
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: kind.name, name: "Tools", ticks: ["read", "edit"] }],
				children: [{ workspace: team, kind: Place.name, name: "Team", makes: [kind.name] }],
			},
			serve: plugins.includes("commands") ? [serve, piKeysStandIn()] : [serve],
		},
		context,
	);
	try {
		p.render(<ThingPart part="Settings" readOnly thing={thing} workspace={pi} />);
		await checkRows("switch");
		p.render(
			<AddThing
				workspace={team}
				start={{ kind: kind.name, overrides: thing }}
				onAdded={() => {}}
				onClose={() => {}}
			/>,
		);
		await checkRows("checkbox");
		assert.deepEqual(p.errors, []);
	} finally {
		await p.close(context);
	}

	async function checkRows(role: "switch" | "checkbox") {
		await waitFor(() => assert.ok(document.querySelector(`[data-switch="manage"][role="${role}"][data-unchecked]`)));
		const groups = Array.from(document.querySelectorAll("[data-switches]"), (list) => {
			const heading = list.previousElementSibling;
			const rows = Array.from(list.querySelectorAll<HTMLElement>("[data-switch]"), (row) => {
				assert.equal(row.getAttribute("role"), role);
				assert.equal(row.hasAttribute("data-disabled"), role === "switch");
				if (row.dataset.switch === "request_schema")
					assert.equal(row.closest("label")?.textContent, "Check request fields");
				return row.dataset.switch;
			});
			return [heading?.matches("h3") ? heading.textContent : "", rows];
		});
		assert.deepEqual(groups, expected);
		assert.ok(document.body.textContent?.includes(help), help);
	}
}

describe("agent tools in Settings and Override here", () => {
	it("separates finding, changing and requesting places and things", () =>
		checkPage(
			PlacesToolsKind,
			standIn(PlacesToolsKind, inherited),
			[],
			[
				["Find and show", ["things", "workspaces", "open"]],
				[
					"Organize",
					["rename", "remove", "archive", "restore", "archived", "move", "preview_move", "hide", "show_things"],
				],
				[
					"Roles and privacy",
					["roles", "candidates", "set_role", "set_role_extra", "unset_role", "set_private", "preview_private"],
				],
				["Invite links", ["invite", "preview_invite", "invites", "invite_link", "revoke_invite"]],
				[
					"Groups",
					["groups", "group", "make_group", "rename_group", "remove_group", "add_member", "remove_member"],
				],
				[
					"Questions and requests",
					["ask", "ask_elevation", "drop_elevation", "request", "request_schema", "requests", "withdraw"],
				],
				["Tool selection", ["manage"]],
			],
			"Deleted places and things can't be restored.",
		));
	it("keeps the scope of review comments next to the review switches", () =>
		checkPage(
			ReviewToolsKind,
			standIn(ReviewToolsKind, inherited),
			["vcs"],
			[["", ["comments", "comment", "reply", "resolve", "manage"]]],
			"Your draft comments stay private until you send them.",
		));
	it("separates server controls, installed plugins and sources and states the access required", () =>
		checkPage(
			PluginToolsKind,
			standIn(PluginToolsKind, inherited),
			["control"],
			[
				["Server and diagnostics", ["apply", "restart", "config", "errors"]],
				["Installed plugins", ["list", "switch"]],
				["Sources and updates", ["sources", "check_updates", "install", "remove", "update", "retry", "new"]],
				["Tool selection", ["manage"]],
			],
			"These tools require Work access on This device.",
		));
	it("keeps the effect of closing a terminal visible with the terminal switches", () =>
		checkPage(
			TerminalToolsKind,
			standIn(TerminalToolsKind, inherited),
			["terminals", "commands", "environments"],
			[["", ["open", "send", "read", "capture", "list", "close", "manage"]]],
			"Stops running programs, including ones you started.",
		));
});
