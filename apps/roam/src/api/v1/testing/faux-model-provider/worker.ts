// The test model provider on a session's worker: its kind and a faux provider answering with the script's next answer.
// The script comes in the request's environment, as `authorize` gives it; the next answer is picked by the number of
// answers the conversation has, the last one repeating. Its image and classifier models answer fixed results.

import { defineFacet, type JsonObject, type Provider } from "@earendil-works/pi-roam/v1";
import {
	type ClassifierAnswer,
	type ClassifierQuestion,
	fauxAssistantMessage,
	fauxProvider,
	fauxToolCall,
} from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { CALL_PREFIX, CALLS_PREFIX, FAUX_IMAGE, FAUX_PROVIDER, FauxModelProvider, SCRIPT_ENV } from "./contract.ts";

export default defineFacet((_host, self) => {
	thingHarness(self, FauxModelProvider);
	self.contribute(ModelProviderCode, [{ kind: FauxModelProvider.name, load: async () => scripted() }]);
});

/** A faux provider answering from the request's script, and fixed images and classifications. */
export function scripted(): Provider {
	const faux = fauxProvider({ provider: FAUX_PROVIDER });
	return {
		...faux.provider,
		generateImages: async (model) => ({
			api: model.api,
			provider: model.provider,
			model: model.id,
			output: [{ type: "image", data: FAUX_IMAGE, mimeType: "image/png" }],
			stopReason: "stop",
			timestamp: Date.now(),
		}),
		classify: async (model, context) => ({
			api: model.api,
			provider: model.provider,
			model: model.id,
			answers: Object.fromEntries(
				Object.entries(context.questions).map(([id, question]) => [id, classified(question)]),
			),
			stopReason: "stop",
			timestamp: Date.now(),
		}),
		streamSimple: (model, context, options) => {
			const script = JSON.parse(options?.env?.[SCRIPT_ENV] ?? '["ok"]') as string[];
			const answered = context.messages.filter(({ role }) => role === "assistant").length;
			faux.setResponses([answerOf(script[Math.min(answered, script.length - 1)] ?? "ok")]);
			return faux.provider.streamSimple(model, context, options);
		},
	};
}

/** The faux classifier's answer to `question`: its first choice, its lowest level, or `true`, each with certainty. */
function classified(question: ClassifierQuestion): ClassifierAnswer {
	switch (question.type) {
		case "choice": {
			const choice = Object.keys(question.criteria)[0] ?? "";
			return { type: "choice", choice, probabilities: { [choice]: 1 }, confidence: 1 };
		}
		case "score":
			return { type: "score", score: 0, confidence: 1 };
		case "bool":
			return { type: "bool", probability: 1 };
	}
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
