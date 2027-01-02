// Try keeping a layer backed for its first moment ahead of a flick.
import type { ListPlug } from "../plug.ts";
import level from "./level.tsx";
import "./flare.module.css";

export default {
	...level,
	about: "Level with a short Z scale as a layer enters the band. Same position and size. Try answerRows=blocks.",
} satisfies ListPlug;
