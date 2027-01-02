// Sail with no paint for the far-away row placeholders.
import sail from "./sail.tsx";
import type { ListPlug } from "../plug.ts";
import "./hush.module.css";

export default {
	...sail,
	about: "Sail with far searchable placeholders on their own layers with zero opacity. Use answerRows=blocks.",
	layers: () => sail.layers() + document.querySelectorAll("[data-sheet]:not([data-split]) > [data-spare]").length,
} satisfies ListPlug;
