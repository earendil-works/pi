// The SSH host's make form (`ssh-host-make.tsx`) in a page, for Anna, an Editor of Team, her draft the server's own: Pi's
// key, the first choice, is staged once per form and stays the key shown (a draft hold that comes back, StrictMode's
// second mount, stages no other); its staging and Save anyway never read as "Testing…", which only a test running says.
// A test of a host nothing answers at fails for real. The real make against an sshd: `web.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type MakeState, useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { StrictMode, useState } from "react";
import type { SshHostInput } from "../contract.ts";
import { SshDraft } from "../own.ts";
import { SshHostMake } from "../ssh-host-make.tsx";
import { stagedKey } from "./ssh-hosts.node.ts";
import { UNREACHED, worldOfSsh } from "./ssh-page.tsx";

/** The form's page, for an Editor of Team, or a Viewer, who may make nothing there. */
const opened = async (as: "editor" | "viewer" = "editor") => (await worldOfSsh({ as }, async () => ({}))).page;

/** The page's calls of `method` on the person's drafts. */
const drafts = (page: ComponentPage, method: string) =>
	page.calls.log.filter((call) => call.contract === SshDraft.name && call.method === method);

/**
 * The form as a make step renders it, under StrictMode, opened by "Add" once the person's draft is held already (its
 * effects mount twice with the draft there, as when its hold comes back after a failure).
 */
function Form({
	page: { team },
	onState = () => {},
}: {
	readonly page: ComponentPage;
	readonly onState?: (state: MakeState<SshHostInput>) => void;
}) {
	const held = useHeld(SshDraft, { workspace: team, machine: "" }, NO_READ);
	const [open, setOpen] = useState(false);
	if (!open)
		return (
			<button disabled={held.kind !== "ready"} onClick={() => setOpen(true)} type="button">
				Add
			</button>
		);
	return (
		<StrictMode>
			<SshHostMake blocked={false} onState={onState} workspace={team} />
		</StrictMode>
	);
}

/** The draft is held for the form, which reads it. */
const NO_READ = [] as const;

/** Opens the form once the draft is held. */
async function open(page: ComponentPage): Promise<void> {
	const add = await page.screen.findByRole("button", { name: "Add" });
	await waitFor(() => assert.equal((add as HTMLButtonElement).disabled, false));
	await page.user.click(add);
}

/** The public key the form shows. */
function shownKey(): string | undefined {
	return document.querySelector("[data-ssh-public-key]")?.textContent ?? undefined;
}

describe("Pi's key in the make form", () => {
	it("is staged once and stays the key shown", async () => {
		const page = await opened();
		page.render(<Form page={page} />);
		await open(page);
		// Both mounts' effects ran with the draft there: every staging the form asked for was asked by now.
		await waitFor(() => assert.ok(shownKey() !== undefined));
		await page.loaded();
		assert.equal(drafts(page, "stageManagedKey").length, 1, "one key staged");
		assert.equal(shownKey(), await stagedKey(page.person, page.team), "the key staged on the server stays shown");
	});

	it("doesn't say Testing while it is staged", async () => {
		const page = await opened();
		const staging = page.calls.hold(SshDraft, "stageManagedKey");
		page.render(<Form page={page} />);
		await open(page);
		await staging.made;
		const button = document.querySelector<HTMLButtonElement>("[data-ssh-test-run]");
		assert.equal(button?.textContent, "Test connection", "no test runs");
		staging.release();
		await waitFor(() => assert.ok(shownKey() !== undefined));
		assert.equal(shownKey(), await stagedKey(page.person, page.team));
	});
});

/** The form alone, as the frame renders it (`blocked` while it makes the host); each state it tells, in `states`. */
function Alone({
	page,
	states,
	blocked = false,
}: {
	readonly page: ComponentPage;
	readonly states: MakeState<SshHostInput>[];
	readonly blocked?: boolean;
}) {
	return (
		<SshHostMake
			blocked={blocked}
			onState={(state) => {
				states.push(state);
			}}
			workspace={page.team}
		/>
	);
}

/** The control `selector`, once it shows. */
function field(selector: string): Promise<HTMLInputElement & HTMLButtonElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLInputElement & HTMLButtonElement>(selector);
		assert.ok(found !== null, `${selector} shows`);
		return found;
	});
}

describe("the make form's draft", () => {
	it("refused: says why and holds Make, never asking for a test it can't run", async () => {
		const states: MakeState<SshHostInput>[] = [];
		const page = await opened("viewer");
		page.render(<Alone page={page} states={states} />);
		await waitFor(() =>
			assert.equal(document.querySelector("[data-error-line]")?.textContent, "You may not add SSH hosts here."),
		);
		const last = states.at(-1);
		assert.deepEqual(
			last,
			{ kind: "missing", line: "You may not add SSH hosts here.", name: "" },
			"Make waits for no test",
		);
	});
});

describe("Save anyway", () => {
	it("chooses nothing for an address changed while its sign-in stages", async () => {
		const states: MakeState<SshHostInput>[] = [];
		const page = await opened();
		page.render(<Alone page={page} states={states} />);
		await page.user.click(await field('[data-ssh-method="password"]'));
		await page.user.type(await field("[data-ssh-password]"), "pw");
		await address(page);
		// Leaving Host checks its key, with no sign-in: nothing staged yet.
		await page.user.tab();
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-save-anyway]")?.disabled, false),
		);
		// The failed step's words come in above the button.
		await field("[data-ssh-step-message]");
		await page.loaded();
		assert.deepEqual(drafts(page, "stagePassword"), []);
		const staging = page.calls.hold(SshDraft, "stagePassword");
		await page.user.click(await field("[data-ssh-save-anyway]"));
		await staging.made;
		await page.user.type(await field("[data-ssh-host]"), "b");
		staging.release();
		// Its staging answered: the form is free again.
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLButtonElement>("[data-ssh-test-run]")?.disabled, false),
		);
		assert.ok(
			states.every((state) => state.kind !== "ready"),
			"no host is made from a choice made for the host before",
		);
	});

	it("isn't offered while Pi's key is to be installed with the password: only a test installs it", async () => {
		const page = await opened();
		page.render(<Alone page={page} states={[]} />);
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-public-key]") !== null));
		await page.user.click(await field("[data-ssh-install]"));
		await page.user.type(await field("[data-ssh-install-password]"), "pw");
		await address(page);
		await page.user.tab();
		await field("[data-ssh-install-at-test]");
		assert.ok(document.querySelector("[data-ssh-save-anyway]") === null, "no Save anyway");
	});
});

/** Types where nothing answers: the port first, so leaving Host checks the whole address. */
async function address(page: ComponentPage): Promise<void> {
	await page.user.type(await field("[data-ssh-port]"), String(UNREACHED.port));
	await page.user.type(await field("[data-ssh-host]"), UNREACHED.host);
}

describe("while the frame makes the host", () => {
	it("the fields are frozen, so what it makes is what was handed over", async () => {
		const page = await opened();
		page.render(<Alone page={page} blocked states={[]} />);
		assert.equal((await field("[data-ssh-host]")).disabled, true, "Host frozen");
		assert.equal((await field("[data-ssh-user]")).disabled, true, "User frozen");
	});
});

describe("the name the make form proposes", () => {
	it("is the host with its user, as the frame shows it until the person names it", async () => {
		const page = await opened();
		const names: (string | undefined)[] = [];
		page.render(
			<Form
				page={page}
				onState={(state) => {
					names.push(state.name);
				}}
			/>,
		);
		await open(page);
		await waitFor(() => assert.ok(document.querySelector("[data-ssh-user]") !== null, "the form shows"));
		assert.equal(names.at(-1), "");
		// The user first: leaving Host would start the host-key check.
		await page.user.type(document.querySelector<HTMLInputElement>("[data-ssh-user]")!, "anna");
		await page.user.type(document.querySelector<HTMLInputElement>("[data-ssh-host]")!, "example.com");
		await waitFor(() => assert.equal(names.at(-1), "anna@example.com"));
	});
});
