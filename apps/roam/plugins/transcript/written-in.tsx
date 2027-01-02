// A text written in while the reader watches (`Reveals`, Max's Text reveal spec), on Elanor's `TextReveal.Root`.
// Elanor's reveal paints over what React rendered and never renders: a streamed token still renders only the
// component that shows its text.

import { TextReveal } from "@earendil-works/elanor-react";
import { type ReactNode, useLayoutEffect } from "react";
import type { Reveal } from "./reveals.ts";
import { useTranscript } from "./transcript-context.ts";

/**
 * `children`, text `id`, written in as `reveal` says while it arrives; `complete` once all of it did. Tells the
 * transcript's `Reveals` while a text that began in a run is being written on screen.
 */
export function WrittenIn(props: {
	readonly id: string;
	readonly reveal: Reveal;
	readonly complete: boolean;
	readonly children: ReactNode;
}) {
	const { model, reveals } = useTranscript();
	const { id, reveal } = props;
	const revealing = TextReveal.useRevealing(reveal.handle);
	useLayoutEffect(() => {
		// Read busy only as the reveal starts. A run holds the list until its last letter, but an answer
		// arriving whole outside a run must not turn it in the first place.
		if (!revealing || !model.live.get("busy")) return;
		reveals.writing(id, true);
		return () => reveals.writing(id, false);
	}, [model, reveals, id, revealing]);
	return (
		<TextReveal.Root handle={reveal.handle} from={reveal.from} complete={props.complete}>
			{props.children}
		</TextReveal.Root>
	);
}
