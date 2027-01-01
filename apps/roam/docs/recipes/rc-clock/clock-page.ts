// The clock's page: plain HTML and a script, served by the plugin itself. It is the app's window once installed, and
// the page one installs it from before that.

import { CLOCK_PATH } from "./plugin.ts";

/** The page, its script allowed by the response's `nonce`. */
export function clockPage(nonce: string): string {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Clock</title>
<link rel="manifest" href="${CLOCK_PATH}manifest.webmanifest">
<link rel="apple-touch-icon" href="${CLOCK_PATH}icon.png">
<link rel="stylesheet" href="/tokens.css">
</head>
<body>
<h1 id="time"></h1>
<p id="how"></p>
<button id="install" hidden></button>
<script nonce="${nonce}">
const own = ${JSON.stringify(CLOCK_PATH)};
const isApp = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const texts = {
	en: { install: "Install", app: "To install the clock: ⋮ at the top, Open in Chrome browser.", ios: "To install the clock: Share, Add to Home Screen." },
	de: { install: "Installieren", app: "Uhr installieren: oben auf ⋮, In Chrome öffnen.", ios: "Uhr installieren: Teilen, Zum Home-Bildschirm." },
};
const t = texts[navigator.language.startsWith("de") ? "de" : "en"];
const by = (id) => document.getElementById(id);
const tick = () => { by("time").textContent = new Date().toLocaleTimeString(); };
tick();
setInterval(tick, 1000);
// Android: Chrome opened from Pi's app keeps the address that app's window had, under Pi's prefix: back to its own.
if (!isApp && location.pathname !== own) history.replaceState(null, "", own + location.search);
// Opened in a new window of Pi's app on Android (?install): no prompt comes there, Chrome's menu leads on.
if (isApp && location.search === "?install") by("how").textContent = t.app;
if (!isApp && /iPhone|iPad/.test(navigator.userAgent)) by("how").textContent = t.ios;
addEventListener("beforeinstallprompt", (event) => {
	event.preventDefault();
	by("install").textContent = t.install;
	by("install").hidden = false;
	by("install").onclick = () => event.prompt();
});
addEventListener("appinstalled", () => { by("install").hidden = true; });
</script>
</body>
</html>
`;
}
