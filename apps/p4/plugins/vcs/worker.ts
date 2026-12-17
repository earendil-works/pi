// The version control plugin on a session's worker: the agents' review tools, one always-installed extension whose
// namespace `review` code mode lists in every request. A comment is placed where the calling conversation works, read
// from the open harness at the call.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { conversationKey } from "@earendil-works/p4/v1/harness";
import { defineExtension, WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { HarnessPlugins, SessionHarness } from "@earendil-works/p4/v1/worker/harness";
import { vcsPlugin } from "./plugin.ts";
import { REVIEW_TOOLS, reviewTools } from "./tools.ts";

export default defineFacet((host) => {
	// The extension reads registries (the session, the open harness): a facet's setup only contributes, so it comes from
	// a host-lifetime object of its own.
	contribute(host, vcsPlugin.id("agent"), (self) => {
		const session = self.registry(WorkerRuntime).value.session;
		const harness = self.registry(SessionHarness);
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: vcsPlugin.id("agent"),
				namespace: {
					name: REVIEW_TOOLS,
					description:
						"Review comments on the diff people see in the Changes pane: read theirs, leave your own on lines of " +
						"files, reply and resolve. Their comments reach you as a <review-comments> message.",
				},
				tools: reviewTools(session, async (conversation, context) =>
					harness.value?.location(conversationKey(conversation), context),
				),
			}),
		]);
	});
});
