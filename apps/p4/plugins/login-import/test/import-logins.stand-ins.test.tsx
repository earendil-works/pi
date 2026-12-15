// The login import card (`import-logins.tsx`) on page stand-ins at a desktop's width, its object (`LoginImport`) a
// stand-in answering what the server found: the owner looks once the importer is held and gets a row per key found
// (two OpenAI keys two rows), each ticked, named by where it was first (the login shell's variable followed, the
// server's own variable and auth.json copies) with its last four characters and the other places it was; imports the
// ticked ones, one hold naming the find and the rows, then one login made in Pi for each row held, named by its
// provider (and its first place when another picked row is of the same provider), and says how many; a row unticked
// is neither held nor made; a pick refused as gone makes nothing and says to look again; looking again offers every
// row ticked again, one unticked before too. A member present in Pi gets no card and holds no importer. In a browser
// (`import-logins.test.ts`): the machine's real sources read by the server, no secret on the page, the logins made in
// Pi and the first-login card gone (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, type KindName, PI_WORKSPACE } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, BUILT_IN_PROVIDERS } from "@earendil-works/p4/v1/providers";
import { DESKTOP, ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns, type StandInCall } from "@earendil-works/p4/v1/testing/page";
import { useMe } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { ImportLoginsButton } from "../import-logins.tsx";
import { type Found, type Held, LoginImport } from "../own.ts";
import loginImportWeb from "../web.tsx";

const pi = ids.workspace("pi");
const FIND = "find-1";

/**
 * What the server finds: Anthropic's key in the login shell's variable, also in auth.json; OpenAI's in the server's own
 * variable, and another OpenAI key in auth.json.
 */
const FOUND: Found = {
	find: FIND,
	rows: [
		{
			row: "0",
			providerType: "anthropic",
			last4: "1234",
			sources: [{ kind: "shell", variable: "ANTHROPIC_API_KEY" }, { kind: "pi" }],
		},
		{ row: "1", providerType: "openai", last4: "9999", sources: [{ kind: "server", variable: "OPENAI_API_KEY" }] },
		{ row: "2", providerType: "openai", last4: "5678", sources: [{ kind: "pi" }] },
	],
} as Found;

/** The kind of pi-ai provider `providerType`, by its name. */
function kindName(providerType: string): KindName {
	const kind = BUILT_IN_MODEL_PROVIDERS[BUILT_IN_PROVIDERS.findIndex((p) => p.providerType === providerType)];
	assert.ok(kind !== undefined, providerType);
	return kind.name;
}

/** What the owner may make at Pi: a login of each provider found. */
const MAKES = [kindName("anthropic"), kindName("openai")];

let page: PageStandIns | undefined;
afterEach(() => page?.close(context));

/**
 * The card for the owner (or Leo, a member: `member`); `find` answers `FOUND`, `hold` answers a held attempt per row,
 * or a refusal as gone for the rows `gone` names; a make answers the login made.
 */
async function opened({
	member = false,
	gone = [],
}: {
	readonly member?: boolean;
	readonly gone?: readonly string[];
} = {}): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			as: member
				? { person: ids.person("leo"), name: "Leo" }
				: { person: ids.person("anna"), name: "Anna", owner: true },
			builtIns: ["things"],
			// The owner may make the providers' logins at Pi.
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Pi", makes: MAKES },
			// The plugin's page facet: its texts.
			facets: [{ name: "login-import", facet: loginImportWeb }],
			viewport: DESKTOP,
			serve: [
				{
					serve: (host, calls) =>
						host.serve(
							LoginImport,
							(params) => ({
								find: (args, ctx) =>
									calls.answer({ contract: LoginImport.name, params, method: "find", args }, ctx),
								hold: (args, ctx) =>
									calls.answer({ contract: LoginImport.name, params, method: "hold", args }, ctx),
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
			answers: (call: StandInCall) => {
				if (call.method === "find") return FOUND;
				if (call.method === "hold") {
					const { rows } = call.args as { readonly rows: readonly string[] };
					return rows.map(
						(row): Held =>
							gone.includes(row)
								? { kind: "refused", row, reason: "gone" }
								: ({ kind: "held", row, attempt: `attempt-${row}` } as Held),
					);
				}
				return call.method === "makeThing" ? { thing: ids.thing(`made-${page!.log.calls.length}`) } : undefined;
			},
		},
		context,
	);
	if (!member) page.render(<ImportLoginsButton />);
	return page;
}

/** The page's own person's name, once `Me` answered. */
function Who() {
	const me = useMe();
	return me?.kind === "person" ? <span data-who={me.name} /> : null;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Clicks what `selector` finds, once there. */
async function press(selector: string): Promise<void> {
	await page!.user.click(await present(selector));
}

/** Each row as drawn: its provider, its text and whether it is ticked. */
const rows = () =>
	[...document.querySelectorAll<HTMLElement>("[data-login-import-row]")].map((row) => [
		row.dataset.loginImportRow,
		row.textContent,
		row.querySelector('[role="checkbox"]')?.getAttribute("aria-checked"),
	]);

/** The calls of `method` made, each its arguments. */
const argsOf = (method: string) => page!.log.calls.flatMap((call) => (call.method === method ? [call.args] : []));

/** Opens the import's sheet, looks, and waits for the rows. */
async function look(): Promise<void> {
	if (document.querySelector("[data-login-import-sheet]") === null) await press("[data-login-import]");
	await present("[data-login-import-look]:not(:disabled)");
	await press("[data-login-import-look]");
	await waitFor(() => assert.equal(document.querySelectorAll("[data-login-import-row]").length, 3, "three rows"));
}

/** What the card says it did, once it says it. */
const done = async () => (await present("[data-login-import-done]")).textContent;

describe("the login import card", () => {
	it("finds the logins, shows where each was, and imports the ticked ones as logins in Pi", async () => {
		const opened_ = await opened();
		await look();
		assert.deepEqual(argsOf("find"), [{}], "one find");
		assert.deepEqual(
			rows(),
			[
				[
					"anthropic",
					"Anthropic · From ANTHROPIC_API_KEY…1234 · Follows the variableAlso in terminal pi's auth.json",
					"true",
				],
				["openai", "OpenAI · From OPENAI_API_KEY in Pi's environment…9999 · A copy: not in your shell", "true"],
				["openai", "OpenAI · API keyterminal pi's auth.json · …5678 · A copy", "true"],
			],
			"a row per key, ticked: the shell's followed, the server's variable's and auth.json's copies",
		);
		assert.ok(
			document.querySelectorAll("[data-login-import-row] [data-login-import-follows]").length === 1,
			"only the login shell's variable's row follows",
		);
		await press("[data-login-import-go]");
		assert.equal(await done(), "3 logins imported.", "every ticked login imported");
		assert.deepEqual(argsOf("hold"), [{ find: FIND, rows: ["0", "1", "2"] }], "one hold: the find, every row");
		assert.deepEqual(
			opened_.log.calls.flatMap(({ method, params, args }) => (method === "makeThing" ? [{ params, args }] : [])),
			[
				{
					params: { workspace: PI_WORKSPACE },
					args: { kind: kindName("anthropic"), name: "Anthropic", input: { attempt: "attempt-0" } },
				},
				{
					params: { workspace: PI_WORKSPACE },
					args: {
						kind: kindName("openai"),
						name: "OpenAI · OPENAI_API_KEY in Pi's environment",
						input: { attempt: "attempt-1" },
					},
				},
				{
					params: { workspace: PI_WORKSPACE },
					args: {
						kind: kindName("openai"),
						name: "OpenAI · terminal pi's auth.json",
						input: { attempt: "attempt-2" },
					},
				},
			],
			"a login in Pi per row held, the two OpenAI ones told apart by where they were",
		);
		assert.ok(document.querySelector("[data-login-import-row]") === null, "the rows gone");
		// Looking again shows what is found again, every row ticked as the first time.
		await look();
		assert.deepEqual(
			rows().map(([, , ticked]) => ticked),
			["true", "true", "true"],
			"looking again: every row ticked",
		);
		assert.ok(document.querySelector("[data-login-import-done]") === null, "the last import's words gone");
		assert.deepEqual(opened_.errors, []);
	});

	it("neither holds nor makes a row unticked", async () => {
		const opened_ = await opened();
		await look();
		await page!.user.click(document.querySelectorAll<HTMLElement>('[data-login-import-row] [role="checkbox"]')[2]!);
		await waitFor(() =>
			assert.deepEqual(
				rows().map(([, , ticked]) => ticked),
				["true", "true", "false"],
				"auth.json's OpenAI unticked",
			),
		);
		await press("[data-login-import-go]");
		assert.equal(await done(), "2 logins imported.", "the ticked logins imported");
		assert.deepEqual(argsOf("hold"), [{ find: FIND, rows: ["0", "1"] }], "the ticked rows held");
		assert.deepEqual(
			argsOf("makeThing").map((args) => (args as { readonly name: string }).name),
			["Anthropic", "OpenAI"],
			"one OpenAI picked: named by its provider alone",
		);
		// The rows found again keep their ids: none comes unticked from the last look.
		await look();
		assert.deepEqual(
			rows().map(([, , ticked]) => ticked),
			["true", "true", "true"],
			"looking again after an untick: every row ticked",
		);
		assert.deepEqual(opened_.errors, []);
	});

	it("makes nothing of a pick refused as gone, and says to look again", async () => {
		const opened_ = await opened({ gone: ["0", "1", "2"] });
		await look();
		await press("[data-login-import-go]");
		assert.equal(await done(), "These were used already. Look again.", "used already");
		assert.deepEqual(argsOf("makeThing"), [], "nothing made");
		await present("[data-login-import-look]");
		assert.deepEqual(opened_.errors, []);
	});

	it("shows a member present in Pi no card", async () => {
		const opened_ = await opened({ member: true });
		// Who the page's person is, drawn beside the card: once it shows, the card has decided.
		opened_.render(
			<>
				<ImportLoginsButton />
				<Who />
			</>,
		);
		await present('[data-who="Leo"]');
		assert.ok(document.querySelector("[data-login-import]") === null, "no card for a member");
		assert.ok(
			!opened_.frames.holds().some(({ contract }) => contract === LoginImport.name),
			"no importer held for a member",
		);
		assert.deepEqual(opened_.errors, []);
	});
});
