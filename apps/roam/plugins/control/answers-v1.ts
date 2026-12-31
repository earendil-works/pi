// The lookup's and the install's answers as version 1 of `ControlPlugins` and `AgentPlugins` gave them, before an
// install brought along the plugins its plugins say it needs: their shapes, which those versions stay declared with,
// and today's answers told in them to a holder built against one. Such a holder still learns everything an install
// does: a preview's warnings name what comes with it, and an install's outcome is the first one that didn't go through.

import {
	Artifact,
	arr,
	bool,
	ChangeAnswer,
	lit,
	nul,
	obj,
	oneOf,
	PluginName,
	PluginSourceKey,
	Rollout,
	SourceOutcome,
	type Static,
	shownVersion,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { InstallAnswer, PreviewPlugin, SourcePreview } from "./contract.ts";

/** What both answers say where nothing was looked up or installed. */
const NOTHING = [
	obj({ kind: lit("listed"), source: PluginSourceKey }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
] as const;

/** A lookup's answer in version 1: no `with`, and a requirement on, off or missing. */
export const SourcePreviewV1 = union([
	obj({
		kind: lit("ready"),
		ticket: str(),
		source: PluginSourceKey,
		label: str(),
		artifact: Artifact,
		pinned: bool(),
		plugins: arr(
			obj({
				name: PluginName,
				title: str(),
				description: str(),
				version: str(),
				requires: arr(obj({ name: PluginName, state: oneOf("on", "off", "missing") })),
			}),
		),
		offered: arr(PluginName),
		warnings: arr(str()),
	}),
	...NOTHING,
]);

/** An install's answer in version 1: no `with`. */
export const InstallAnswerV1 = union([
	obj({
		kind: lit("installed"),
		source: PluginSourceKey,
		label: str(),
		outcome: SourceOutcome,
		plugins: arr(PluginName),
		rollout: Rollout,
		switched: union([nul(), ChangeAnswer]),
		restartNeeded: bool(),
	}),
	...NOTHING,
]);

/** `preview` for a holder of version 1. */
export function previewV1(preview: SourcePreview): Static<typeof SourcePreviewV1> {
	if (preview.kind !== "ready") return preview;
	const { with: brought, ...rest } = preview;
	const state = ({ name, state: now }: PreviewPlugin["requires"][number]) => {
		if (now === "added") return "missing";
		if (now === "updated") return preview.offered.includes(name) ? "off" : "on";
		return now;
	};
	return {
		...rest,
		plugins: preview.plugins.map((plugin) => ({
			...plugin,
			requires: plugin.requires.map((each) => ({ name: each.name, state: state(each) })),
		})),
		warnings: [
			...brought.map(({ label, artifact, replaces, plugins }) => {
				const names = plugins.map(({ name }) => name).join(", ");
				return `${replaces === null ? "installs" : "updates"} ${names} too, ${label} ${shownVersion(artifact)}`;
			}),
			...preview.warnings,
		],
	};
}

/** `answer` for a holder of version 1. */
export function installAnswerV1(answer: InstallAnswer): Static<typeof InstallAnswerV1> {
	if (answer.kind !== "installed") return answer;
	const { with: brought, notes: _notes, ...rest } = answer;
	const unsettled = [answer, ...brought].find(
		({ outcome: { kind } }) => kind === "refused" || kind === "failed" || kind === "pending",
	);
	return { ...rest, outcome: unsettled?.outcome ?? answer.outcome };
}
