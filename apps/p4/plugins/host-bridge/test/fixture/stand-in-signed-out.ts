// The shared stand-in of a Pi's page with no sign-in (ERNDL-1474, section 8): the signed-out page's real bridge
// (`../../signed-out.ts`, the script p4's base runs in a page that holds no sign-in), built into
// `stand-in-signed-out.js` by `build.ts`, in a page that renders a centered message as p4's signed-out view does.
// Hosts load it to test what they do when a page says `signedOut`. Without a host (a browser tab) it is a plain page.

import { signedOutBridge } from "../../signed-out.ts";

// As in p4's page: the bridge's script runs in the head, and the view renders once the document is parsed (p4's base
// bundle is a deferred script). With `?render=held` the view waits until a test calls `window.__render()`, so it can
// hold the page empty while the host answers.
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
