// The harness hook probe on a session's worker (`test/plugins/harness-hook-probe/`, written as a third party writes a
// plugin): an extension in every conversation whose `beforeRequest` hook changes only what the model receives, never
// the stored transcript: it adds the prompt section `marker` and redacts every tool result's text.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { defineExtension, GenerationTask, hook } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessHookProbePlugin } from "./plugin.ts";

/** The request's rewrite: the section `marker` on its system messages, every tool result's text `redacted`. */
const REWRITE = hook(GenerationTask, {
	beforeRequest: ({ messages }) => ({
		messages: messages.map((message) => {
			if (message.role === "toolResult") return { ...message, content: [{ type: "text", text: "redacted" }] };
			if (message.role === "system") return { ...message, sections: { ...message.sections, marker: "on request" } };
			return message;
		}),
	}),
});

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: harnessHookProbePlugin.id("rewrite"), hooks: [REWRITE] })]);
});
