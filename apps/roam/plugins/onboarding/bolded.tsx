// A text with its `**…**` parts shown bold (`Bolded`): the tour's messages mark the noun a sentence is about, so a
// translation puts the bold where its own sentence has it.

import { Fragment } from "react";

/** `text` with every `**…**` part in `<strong>`; an unpaired `**` stays as it is. */
export function Bolded({ text }: { readonly text: string }) {
	const parts = text.split("**");
	// An even count of parts means an unpaired marker: the text as it is.
	if (parts.length % 2 === 0) return text;
	return parts.map((part, index) =>
		// The parts are fixed for one text: their place is their identity.
		// biome-ignore lint/suspicious/noArrayIndexKey: a text's parts never move.
		index % 2 === 1 ? <strong key={index}>{part}</strong> : <Fragment key={index}>{part}</Fragment>,
	);
}
