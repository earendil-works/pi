// A module the lazy chunk test's page loads at its first call: the React it sees (the page's own, shared through a
// chunk) and a component it draws into the page.

import * as React from "react";
import { createRoot } from "react-dom/client";

/** The React this chunk imports. */
export const react = React;

/** Draws `text` into a new element `#lazy` with React. */
export function draw(text: string): void {
	const element = document.createElement("div");
	element.id = "lazy";
	document.body.append(element);
	createRoot(element).render(React.createElement("p", null, text));
}
