// Tool page registrations: inherited values and Make show the same switches in the same groups, with different controls.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AnyKind, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BoardToolsKind } from "@earendil-works/pi-roam/v1/canvas";
import { PluginToolsKind } from "@earendil-works/pi-roam/v1/control";
import { PlacesToolsKind } from "@earendil-works/pi-roam/v1/harness";
import { WidgetToolsKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentToolsKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { McpServerToolsKind } from "@earendil-works/pi-roam/v1/mcp";
import { PortsKind } from "@earendil-works/pi-roam/v1/ports";
import { InstructionsToolsKind } from "@earendil-works/pi-roam/v1/prompt";
import { SessionToolsKind } from "@earendil-works/pi-roam/v1/sessions";
import { TerminalToolsKind } from "@earendil-works/pi-roam/v1/terminals";
import { PHONE } from "@earendil-works/pi-roam/v1/testing";
import { ReviewToolsKind } from "@earendil-works/pi-roam/v1/vcs";
import { AddThing, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { worldPage } from "./world-page.tsx";

async function checkPage(
	kind: AnyKind,
	plugins: readonly string[],
	expected: readonly (readonly [string, readonly string[]])[],
	help: string,
) {
	const { page: p, thing } = await worldPage(
		{ as: "owner", builtIns: ["things", "preferences", "transcript", "harness", ...plugins], viewport: PHONE },
		async ({ pi, things }) => {
			// Each Pi is made with them.
			const { thing } = (await things.placesIn(pi)).find((each) => each.kind === kind.name)!;
			return { thing };
		},
	);
	// Only the management switch is off. Neither reading nor staging a choice may write.
	const tools = await p.host.get(kind.contract, { workspace: p.pi, thing }, context);
	await (tools as unknown as { switchTool(args: object, ctx: unknown): Promise<unknown> }).switchTool(
		{ tool: "manage", on: false },
		context,
	);
	tools.release();
	const written = p.calls.log.length;
	p.render(<ThingPart part="Settings" readOnly thing={thing} workspace={p.pi} />);
	await checkRows("switch");
	p.render(
		<AddThing
			workspace={p.team}
			start={{ kind: kind.name, overrides: thing }}
			onAdded={() => {}}
			onClose={() => {}}
		/>,
	);
	await checkRows("checkbox");
	assert.deepEqual(
		p.calls.log.slice(written).filter(({ method }) => method === "switchTool"),
		[],
	);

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
	it("tells rewriting a document from editing it", () =>
		checkPage(
			DocumentToolsKind,
			["markdown-documents", "mentions"],
			[["", ["read", "write", "edit", "make", "manage"]]],
			"Replaces the whole text at once.",
		));
	it("says where a widget's code runs", () =>
		checkPage(
			WidgetToolsKind,
			["html-widgets", "mentions"],
			[["", ["read", "write", "edit", "state", "change_state", "errors", "frames", "run", "make", "manage"]]],
			"Runs on the screen of whoever has the widget open.",
		));
	it("says that agents erase what people drew too", () =>
		checkPage(
			BoardToolsKind,
			["canvas", "mentions", "sessions", "commands"],
			[["", ["view", "read", "draw", "change", "erase", "make", "manage"]]],
			"Also what people drew.",
		));
	it("says what a session's settings are", () =>
		checkPage(
			SessionToolsKind,
			["sessions", "coding", "layout", "files", "environments", "providers", "mentions", "commands"],
			[["", ["config", "configure", "archive", "make", "manage"]]],
			"Name, model, where it works, what it opens with and whether it is Private. Places and things tools can also rename it and make it Private.",
		));
	it("tells the tools setting servers up from those a server brings", () =>
		checkPage(
			McpServerToolsKind,
			["mcp", "auth", "mentions"],
			[["", ["config", "configure", "reconnect", "ask_sign_in", "make", "manage"]]],
			"To take away the tools a server brings, disable that server.",
		));
	it("says where agents may change instructions", () =>
		checkPage(
			InstructionsToolsKind,
			["prompt", "mentions", "files", "environments"],
			[["", ["read", "write", "make", "manage"]]],
			"Only where they are Admin.",
		));
	it("keeps the scope of review comments next to the review switches", () =>
		checkPage(
			ReviewToolsKind,
			["vcs"],
			[["", ["comments", "comment", "reply", "resolve", "manage"]]],
			"Your draft comments stay private until you send them.",
		));
	it("separates server controls, installed plugins and sources and states the access required", () =>
		checkPage(
			PluginToolsKind,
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
			["terminals", "commands", "environments"],
			[["", ["open", "send", "read", "capture", "list", "close", "manage"]]],
			"Stops running programs, including ones you started.",
		));
	it("says that agents may make a port public", () =>
		checkPage(
			PortsKind,
			["ports", "environments", "radius"],
			[["", ["list", "open", "close", "manage"]]],
			"Agents can make a port public to anyone with the link.",
		));
});
