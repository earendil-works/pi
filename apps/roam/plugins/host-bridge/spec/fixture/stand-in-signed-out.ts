// The stand-in of a Pi's page with no sign-in (`../README.md`, "The fixture"): the signed-out page's real bridge
// (`../../signed-out.ts`) in a page that renders a centered message as Pi Roam's signed-out view does.

import { signedOutBridge } from "../../signed-out.ts";

// As in Pi Roam's page: the bridge's script runs in the head, and the view renders once the document is parsed (the
// base's bundle is a deferred script). With `?render=held` the view waits until a test calls `window.__render()`, so it
// can hold the page empty while the host answers.
signedOutBridge();
const render = () => {
	document.getElementById("root")!.innerHTML = `
		<main class="signed-out">
			<h1>Signed out</h1>
			<p>Open a sign-in link to use Pi here.</p>
		</main>`;
};
if (new URLSearchParams(location.search).get("render") === "held") Object.assign(window, { __render: render });
else addEventListener("DOMContentLoaded", render);
