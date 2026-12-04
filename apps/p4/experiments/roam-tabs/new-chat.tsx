// The new-session screen in a workspace (the mockup's): a question in the middle and the composer under it, with the
// model picker and where the session will start below the field. Sending makes the session (where the message's first
// workspace pill points, else here) with the picked model, then shows it and sends the message as its first; the
// folder is the nearest session defaults', and the agent moves on with `configure_session`. Who may not start a
// session there gets no composer. `compact`: below a workspace tab's facts, without the question.

import {
	type Context,
	invalid,
	type ModelChoice,
	mayMake,
	type ProviderRows,
	SessionWorkspace,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	Composer,
	FolderIcon,
	ModelPicker,
	parseReference,
	useHost,
	useMessages,
	useNewSessionModels,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { messages } from "./messages.ts";
import { useNearestDefaults } from "./nearest-defaults.ts";
import { shortFolder } from "./session-pane.tsx";
import styles from "./tabs.module.css";
import { useTabsApp } from "./tabs-app.tsx";

/** The new-session screen in `workspace` (see the file's head). */
export function NewChat({ workspace, compact = false }: { readonly workspace: string; readonly compact?: boolean }) {
	const { t } = useMessages(messages);
	const app = useTabsApp();
	const host = useHost();
	const held = useWorkspace(workspace);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const maker = withTicks(ref, "make");
	const makes = useWatch(ref?.makes);
	const defaults = useNearestDefaults(workspace);
	const models = useNewSessionModels(workspace);
	const [picked, setPicked] = useState<ModelChoice | undefined>(undefined);
	// Where the defaults name no model, the first one offered: a first message never goes to no model.
	const offered = defaults === undefined || defaults.model !== null ? undefined : firstModel(models);
	const chosen = picked ?? defaults?.model ?? offered ?? null;
	const folder = defaults?.location?.folder;
	const footer = useMemo(
		() => (
			<>
				<ModelPicker models={models} onChange={setPicked} value={chosen} />
				<span className={styles.footerSpacer} />
				{folder === undefined ? null : (
					<span className={styles.footerFolder} title={t("startsIn")}>
						<FolderIcon />
						{shortFolder(folder)}
					</span>
				)}
			</>
		),
		[models, chosen, folder, t],
	);
	const name = app.tree.nodes.get(workspace)?.name ?? "";
	const mayStart = maker !== undefined && makes !== undefined && mayMake(makes, SessionWorkspace);
	// Rejects when the make is refused: the composer then puts the message back and shows why.
	const send = async (text: string, ctx: Context) => {
		if (maker === undefined) return;
		const model = picked ?? offered;
		const pointed = pointedWorkspace(text);
		const there = pointed !== undefined && pointed !== workspace ? pointed : workspace;
		// A session here with no model would only fail its first run: say why instead, the message kept.
		if (there === workspace && model === undefined && defaults?.model == null) {
			throw invalid("args", `roam-tabs: no model reaches ${workspace}`, {
				message: messages.message("noModelHere"),
			});
		}
		const input = model === undefined ? {} : { model };
		const make = { kind: SessionWorkspace.name, name: t("newName"), input };
		const made =
			there === workspace
				? await maker.makeWorkspace(make, ctx)
				: await host.root(async (root) => {
						const elsewhere = withTicks(await root.get(Workspace, { workspace: there }), "make");
						if (elsewhere === undefined) {
							throw invalid("args", `roam-tabs: no Make in ${there}`, {
								message: messages.message("mayNotStartThere"),
							});
						}
						return elsewhere.makeWorkspace(make, root);
					}, ctx);
		setPicked(undefined);
		app.started(made.workspace, there, text);
	};
	const question = workspace === app.tree.pi || name === "" ? t("askAnything") : t("askIn", name);
	return (
		<div className={compact ? styles.newCompact : styles.newPage} data-roam-tabs-new-chat={workspace}>
			<div className={styles.newCenter}>
				{compact ? null : (
					<>
						<h1 className={styles.newTitle}>{question}</h1>
						<p className={styles.newSub}>{t("askHint")}</p>
					</>
				)}
				{mayStart ? (
					<Composer draft={`${workspace}/roam-tabs.new`} footer={footer} send={send} workspace={workspace} />
				) : held.kind === "loading" || makes === undefined ? null : (
					<p className={styles.empty}>{t("mayNotStart")}</p>
				)}
			</div>
		</div>
	);
}

/** The first model `models` offers, thinking at medium; `undefined` while loading or none. */
function firstModel(models: readonly ProviderRows[] | undefined): ModelChoice | undefined {
	const provider = models?.find((row) => row.models.length > 0);
	const model = provider?.models[0];
	return provider === undefined || model === undefined
		? undefined
		: { provider: provider.id, model: model.id, thinking: "medium" };
}

/** The workspace the first workspace pill of `text` points at, if any (`<workspace id="…" …/>`). */
function pointedWorkspace(text: string): string | undefined {
	for (const [tag] of text.matchAll(/<workspace\b[^>]*\/>/g)) {
		const id = parseReference(tag)?.attributes.id;
		if (id !== undefined) return id;
	}
	return undefined;
}
