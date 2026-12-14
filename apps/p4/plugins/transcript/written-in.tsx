// A text written in while the reader watches (`Reveals`, Max's Text reveal spec): Elanor's `TextReveal.Root` over the
// text's own elements, with the text's kept handle, telling the transcript while the text is still being written on
// screen. Elanor's reveal paints over what React rendered and never renders: a streamed token still renders only the
// component that shows its text.

import { TextReveal } from "@earendil-works/elanor-react";
import { type ReactNode, useLayoutEffect } from "react";
import type { Reveal } from "./reveals.ts";
import { useTranscript } from "./transcript-context.ts";

/**
 * `children`, text `id`, written in as `reveal` says while it arrives; `complete` once all of it did. Tells the
 * transcript's `Reveals` while it is being written on screen.
 */
export function WrittenIn(props: {
	readonly id: string;
	readonly reveal: Reveal;
	readonly complete: boolean;
	readonly children: ReactNode;
}) {
	const { reveals } = useTranscript();
	const { id, reveal } = props;
	const revealing = TextReveal.useRevealing(reveal.handle);
	useLayoutEffect(() => {
		reveals.writing(id, revealing);
		return () => reveals.writing(id, false);
	}, [reveals, id, revealing]);
	return (
		<TextReveal.Root handle={reveal.handle} from={reveal.from} complete={props.complete}>
			{props.children}
		</TextReveal.Root>
	);
}
