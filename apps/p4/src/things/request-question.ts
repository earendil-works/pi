// The built-in question request and its answer validation.

import { arr, invalid, obj, opt, str } from "@earendil-works/chord";
import { messages } from "./messages.ts";
import { thingsPlugin } from "./plugin.ts";
import { participant } from "./rungs.ts";

export const Question = thingsPlugin.request("question", {
	version: 1,
	input: obj({
		question: str({ min: 1, max: 4000 }),
		choices: opt(arr(str({ min: 1, max: 400 }), { min: 2, max: 10 })),
	}),
	answer: obj({ text: str({ min: 1, max: 4000 }) }),
	answeredBy: { atLeast: participant },
	describe: ({ question }) => question,
	validateAnswer: ({ choices }, { text }) => {
		if (choices !== undefined && !choices.includes(text))
			throw invalid("args", "Choose one of the offered answers.", {
				message: messages.message("requestChooseAnswer"),
			});
	},
	waiting: "Waiting for an answer",
});
