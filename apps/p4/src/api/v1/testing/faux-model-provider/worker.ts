// The test model provider on a session's worker: its kind registered, and its request code (`ModelProviderCode`): a
// faux provider answering each request with the script's next answer (the script in the request's environment, as
// `authorize` gives it; by the number of answers the conversation has, the last one repeating): a text, a tool call for
// an answer `callAnswer` made, or several for one `callsAnswer` made.

import { defineFacet, type JsonObject, type Provider } from "@earendil-works/p4/v1";
import { fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/p4/v1/worker/providers";
import { CALL_PREFIX, CALLS_PREFIX, FAUX_PROVIDER, FauxModelProvider, SCRIPT_ENV } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, FauxModelProvider);
	self.contribute(ModelProviderCode, [{ kind: FauxModelProvider.name, load: async () => scripted() }]);
});

/** A faux provider answering from the request's script. */
export function scripted(): Provider {
	const faux = fauxProvider({ provider: FAUX_PROVIDER });
	return {
		...faux.provider,
		streamSimple: (model, context, options) => {
			const script = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '["ok"]') as string[];
			const answered = context.messages.filter(({ role }) => role === "assistant").length;
			faux.setResponses([answerOf(script[Math.min(answered, script.length - 1)] ?? "ok")]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}

/** A script's answer as the model's message: a tool call for one `callAnswer` made, calls for `callsAnswer`, else a text. */
function answerOf(answer: string) {
	if (answer.startsWith(CALLS_PREFIX)) {
		// The test's own script: the calls are JSON `callsAnswer` wrote.
		const calls = JSON.parse(answer.slice(CALLS_PREFIX.length)) as { tool: string; args: JsonObject }[];
		return fauxAssistantMessage(
			calls.map(({ tool, args }) => fauxToolCall(tool, args)),
			{ stopReason: "toolUse" },
		);
	}
	if (!answer.startsWith(CALL_PREFIX)) return fauxAssistantMessage(answer);
	const rest = answer.slice(CALL_PREFIX.length);
	const space = rest.indexOf(" ");
	// The test's own script: its arguments are JSON `callAnswer` wrote.
	const args = JSON.parse(rest.slice(space + 1)) as JsonObject;
	return fauxAssistantMessage([fauxToolCall(rest.slice(0, space), args)], { stopReason: "toolUse" });
}
