// Level, with layers even on the live block, the top edge, gaps and sleeping rows.
import type { ListPlug } from "../plug.ts";
import level from "./level.tsx";
import "./air.module.css";

export default {
	...level,
	about: "Level with a transparent column and a layer for every row, including the live answer. Use answerRows=blocks.",
	layers: () => document.querySelectorAll("[data-row-key], [data-code-piece][data-row-layer]").length,
} satisfies ListPlug;
