// The page's model hooks (`contract.web.ts`, `useSessionModels`) on the real server's model providers: the rows of the
// providers a list names, once it is complete and each provider's hold answered, named as the list names them; a provider
// leaving the list leaves the rows with it, and one joining it is left out while its hold loads and while the server's list
// is incomplete again as it loads that provider's rows (the rows shown stay, never `undefined` in between: an open model
// list stays open) and comes in once ready; access to the list withdrawn drops every row at once (nothing of the last
// answer stays), and given back, they come again. The hooks on the picker page: `hooks.test.tsx`.
// roam-test: plugins src/api/v1/testing/faux-model-provider

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { modelProvider } from "../../../test/component-world.node.ts";
import { SessionModels } from "../contract.ts";
import { useSessionModels } from "../contract.web.ts";
import { ModelProviderModels } from "../own.ts";

/** What `useSessionModels` answers as one line: each row's name and models, or how it stands. */
const lineOf = (models: ReturnType<typeof useSessionModels>): string =>
	models.kind !== "ready"
		? models.kind
		: models.rows.map((row) => `${row.name}:${row.models.map(({ model }) => model).join("+")}`).join(",");

/** The rows as one line; each render's in `seen`. */
function Rows({ workspace, seen = [] }: { readonly workspace: WorkspaceId; readonly seen?: string[] }) {
	const line = lineOf(useSessionModels(workspace, "new"));
	seen.push(line);
	return <p data-rows="">{line}</p>;
}

/** `Rows` with whether the server's list is whole in the same render: each render's in `seen`, `false: <line>`. */
function RowsAndList({ workspace, seen }: { readonly workspace: WorkspaceId; readonly seen: string[] }) {
	const hold = useHeld(SessionModels, { workspace, agents: "new" }, COMPLETE);
	const line = lineOf(useSessionModels(workspace, "new"));
	seen.push(`${hold.kind === "ready" ? hold.held.data.complete : hold.kind}: ${line}`);
	return <p data-rows="">{line}</p>;
}

/** What `RowsAndList` reads of the list. */
const COMPLETE = ["complete"] as const;

/** The row of a test model provider named `name`: its two models. */
const rowOf = (name: string) => `${name}:faux-1+faux-thinking`;

/** A test model provider named `name` in Team. */
const provider = async (page: ComponentPage, name: string) =>
	(await modelProvider(page.team, page.person, name)) as ThingId;

describe("the session's models on the page", () => {
	it("answers the listed providers' rows once complete, follows the list, and drops them when access goes", async () => {
		const page = await componentPage();
		const anthropic = await provider(page, "Work Anthropic");
		const seen: string[] = [];
		page.render(<Rows seen={seen} workspace={page.team} />);
		await page.screen.findByText(rowOf("Work Anthropic"));
		assert.deepEqual([...new Set(seen)], ["loading", rowOf("Work Anthropic")], "loading until complete");
		await provider(page, "OpenAI");
		await page.screen.findByText(`${rowOf("Work Anthropic")},${rowOf("OpenAI")}`);
		await page.things.remove({ workspace: page.team, thing: anthropic });
		await page.screen.findByText(rowOf("OpenAI"));
		await page.setRole("none");
		await page.screen.findByText("unavailable");
		await page.setRole("editor");
		await page.screen.findByText(rowOf("OpenAI"));
	});

	it("keeps the rows shown while a provider joining loads, and adds it once its hold is ready", async () => {
		const page = await componentPage({ builtIns: ["things"] });
		await provider(page, "Work Anthropic");
		const seen: string[] = [];
		page.render(<Rows seen={seen} workspace={page.team} />);
		const shown = rowOf("Work Anthropic");
		await page.screen.findByText(shown);
		page.rendered("Rows");
		const from = seen.length;
		// The provider joining: its hold is asked for and not answered yet.
		page.frames.gate(ModelProviderModels.name);
		await provider(page, "OpenAI");
		await waitFor(() => assert.ok(page.frames.held().length > 0, "its hold asked for"));
		await waitFor(() => assert.notEqual(page.rendered("Rows").length, 0));
		assert.deepEqual(new Set(seen.slice(from)), new Set([shown]), "the rows shown stay while OpenAI loads");
		page.frames.release();
		await page.screen.findByText(`${shown},${rowOf("OpenAI")}`);
		assert.ok(!seen.includes("loading", from), "never loading in between");
	});

	it("keeps the rows shown while the server's list is incomplete again for a provider joining", async () => {
		const page = await componentPage({ builtIns: ["things"] });
		await provider(page, "Work Anthropic");
		const seen: string[] = [];
		page.render(<RowsAndList seen={seen} workspace={page.team} />);
		const shown = rowOf("Work Anthropic");
		await page.screen.findByText(shown);
		await page.loaded();
		const from = seen.length;
		// OpenAI joins: the server keeps the providers listed before and says the list is incomplete while it loads.
		await provider(page, "OpenAI");
		const both = `${shown},${rowOf("OpenAI")}`;
		await page.screen.findByText(both);
		await page.loaded();
		const since = new Set(seen.slice(from));
		assert.ok(since.has(`false: ${shown}`), "drawn with the list incomplete, its rows as they were");
		assert.ok(since.has(`true: ${both}`), "then with it whole again");
		assert.deepEqual(
			[...since].filter((each) => !each.endsWith(`: ${shown}`) && !each.endsWith(`: ${both}`)),
			[],
			"never loading, nor other rows, in between",
		);
	});
});
