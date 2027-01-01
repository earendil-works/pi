// The lookup's and the install's answers as version 1 of `ControlPlugins` gave them, before an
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
import type {
	InstallAnswer,
	PluginDetails,
	PreviewPlugin,
	SourcePreview,
	SourcesChanged,
	UpdateAnswer,
} from "./contract.ts";

/** What both answers say where nothing was looked up or installed. */
const NOTHING = [
	obj({ kind: lit("listed"), source: PluginSourceKey }),
	obj({ kind: lit("refused"), why: str() }),
	obj({ kind: lit("failed"), why: str() }),
] as const;

/** A staged plugin in version 1: a requirement on, off or missing. */
export const PreviewPluginV1 = obj({
	name: PluginName,
	title: str(),
	description: str(),
	version: str(),
	requires: arr(obj({ name: PluginName, state: oneOf("on", "off", "missing") })),
});

/** A lookup's answer in version 1: no `with`, and a requirement on, off or missing. */
export const SourcePreviewV1 = union([
	obj({
		kind: lit("ready"),
		ticket: str(),
		source: PluginSourceKey,
		label: str(),
		artifact: Artifact,
		pinned: bool(),
		plugins: arr(PreviewPluginV1),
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

/** A plugin's details in version 1: the names of the requirements that don't run with it. */
export const PluginDetailsV1 = obj({
	warnings: arr(str()),
	requires: arr(PluginName),
	needs: arr(PluginName),
	neededBy: arr(PluginName),
	docs: obj({ readme: bool(), changelog: bool() }),
	folder: str(),
});

/** `details` for a holder of version 1. */
export function detailsV1({
	lacking,
	writtenFor: _writtenFor,
	...rest
}: PluginDetails): Static<typeof PluginDetailsV1> {
	return { ...rest, needs: lacking.map(({ plugin }) => plugin) };
}

/**
 * `answer` for a holder of version 1, or anyone else who can't ask: an update that needs a yes is refused with what it
 * would do and where to say yes (`how`).
 */
export function updateV1(answer: UpdateAnswer, how = "reload the page, then update it there"): SourcesChanged {
	if (answer.kind === "updated") return answer.changed;
	const { source, label } = answer.preview;
	return {
		kind: "changed",
		sources: [{ source, label, outcome: { kind: "refused", why: `${answer.why}: ${how}` } }],
		neededBy: [],
		rollout: { kind: "none" },
		restartNeeded: false,
	};
}

/** `preview` for a holder of version 1. */
export function previewV1(preview: SourcePreview): Static<typeof SourcePreviewV1> {
	if (preview.kind !== "ready") return preview;
	const { with: brought, replaces: _replaces, ...rest } = preview;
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
