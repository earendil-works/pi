// The tour's component tests' world: the owner's real Pi as a first start seeds it (Session defaults, coding tools,
// AGENTS.md files, skills, This device, a backup), a test model provider in Global where a case wants one, its first
// model Session defaults' unless said. A file on it names the provider's plugin:
// `// roam-test: plugins src/api/v1/testing/faux-model-provider`.

import {
	type AnyKind,
	BACKGROUND_CONTEXT as context,
	type IdOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage, ComponentPageOptions } from "@earendil-works/pi-roam/v1/testing/component";
import { modelProvider } from "../../../test/component-world.node.ts";
import { type Tree, worldPage } from "../../../test/world-page.tsx";

/** A test model provider's model: `faux-1`, or `faux-thinking`. */
export const modelOf = (provider: ProviderId, model: "faux-1" | "faux-thinking" = "faux-1"): ModelChoice => ({
	provider,
	model: ids.model(model),
	thinking: model === "faux-1" ? "off" : "low",
});

/** The Pi's thing of `Kind` its first start made. */
export async function seeded<K extends AnyKind>(page: ComponentPage, Kind: K): Promise<IdOf<K>> {
	const row = (await page.things.placesIn(page.pi)).find(({ kind }) => kind === Kind.name);
	if (row === undefined) throw new Error(`no ${Kind.name} in Global`);
	// The row's kind is `Kind`: its thing's id is one of that kind.
	return row.thing as IdOf<K>;
}

/** Connects a test model provider named `name` in Global. */
export const connected = async (at: { readonly pi: WorkspaceId; readonly person: Tree["person"] }, name: string) =>
	(await modelProvider(at.pi, at.person, name)) as ProviderId;

/** Sets Session defaults' model in Global (`null`: none), as its owner does. */
export async function setModel(page: ComponentPage, model: ModelChoice | null): Promise<void> {
	const params = { workspace: page.pi, thing: await seeded(page, SessionDefaultsKind) };
	await withTicks(await page.host.get(SessionDefaultsKind.contract, params, context), "edit")!.setFields(
		{ model },
		context,
	);
}

/**
 * The owner's page (someone else's `as`), nothing drawn yet, a provider named `provider` in Global (`null`: none) and
 * Session defaults naming its first model (unless `model` is false); `tree` makes the case's own rows.
 */
export async function tourPage<T extends object>(
	{
		provider = "OpenRouter",
		model = true,
		...options
	}: Omit<ComponentPageOptions, "address"> & { readonly provider?: string | null; readonly model?: boolean } = {},
	tree: (at: Tree) => Promise<T & { readonly address?: string }> = async () => ({}) as T,
): Promise<T & { readonly page: ComponentPage; readonly provider: ProviderId | undefined }> {
	const { rows, made, page } = await worldPage({ as: "owner", builtIns: ["things"], ...options }, async (at) => {
		const rows = await tree(at);
		const made = provider === null ? undefined : await connected(at, provider);
		return { rows, made, address: rows.address ?? "/" };
	});
	if (made !== undefined && model) await setModel(page, modelOf(made));
	return { ...rows, page, provider: made };
}
