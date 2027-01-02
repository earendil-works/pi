// Raft with layers around the code too.
import type { ListPlug } from "../plug.ts";
import raft from "./raft.tsx";
import "./sail.module.css";

export default {
	...raft,
	about: "Raft, and tall code has layers for the background, the horizontal scroll and the pieces; square corners and no fade there. Use answerRows=blocks.",
	layers: () =>
		document.querySelectorAll(
			"[data-selectable], [data-bundle], [data-sheet], [data-sheet][data-split] > [data-row-key], [data-row-key=edge], [data-code-piece]:not(:only-child), [data-row-key]:has([data-code-piece]:not(:only-child)), [data-code-snippet]:has([data-code-piece]:not(:only-child)), [data-code-snippet]:has([data-code-piece]:not(:only-child)) > *, [data-row-key]:has([data-code-piece]:not(:only-child)) > .bench-number",
		).length,
} satisfies ListPlug;
