// What the person reads for a sign-in flow's own texts on the page: pi-ai's questions, choices and notes in their words
// (`pi-ai-texts.ts`), the provider named; another flow's as it said them.

import type { MessageData } from "@earendil-works/p4/v1";
import { useMessageText } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { noteOf, optionOf, questionOf } from "./pi-ai-texts.ts";

/**
 * The texts of a flow signing in to `providerName` as the person reads them: a question, a choice's option, a note
 * (`undefined` where it only repeats the step above it); one object while the language and `providerName` stay.
 */
export function useSaid(providerName: string) {
	const render = useMessageText();
	return useMemo(() => {
		const said = (text: string, known: MessageData | undefined) => (known === undefined ? text : render(known));
		return {
			question: (text: string) => said(text, questionOf(text, providerName)),
			option: (text: string) => said(text, optionOf(text)),
			note: (text: string) => {
				const known = noteOf(text, providerName);
				return known === "hidden" ? undefined : said(text, known);
			},
		};
	}, [render, providerName]);
}
