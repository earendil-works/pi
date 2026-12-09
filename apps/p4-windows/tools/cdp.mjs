// Talks to the app's page (the stand-in Pi's) over the Chrome DevTools Protocol (CDP) from the Mac, through tools/vm's
// SSH tunnel to WebView2's DevTools port (opened by WebView2's own environment variable, no code in the app).
//   node cdp.mjs <port> eval '<expression>'      prints the JSON value (promises are awaited)
//   node cdp.mjs <port> screenshot <file.png>    the page's pixels only
import { writeFile } from "node:fs/promises";

const [port, command, arg] = process.argv.slice(2);
// Right after the app starts, WebView2 may not listen yet, or list no page yet: retry for up to 15 s in all, each
// request bounded by the time left.
const page = await (async () => {
	const deadline = Date.now() + 15_000;
	for (;;) {
		let failure;
		try {
			const listed = await fetch(`http://127.0.0.1:${port}/json/list`, {
				signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
			});
			// The stand-in Pi's page: WebView2's first `about:blank` may be listed before it (Pi.UITests/DevTools.cs
			// waits the same way).
			const found = (await listed.json()).find(
				(t) => t.type === "page" && t.url.startsWith("https://pi-stand-in.example/"),
			);
			if (found) return found;
			failure = new Error(`no page target on port ${port}`);
		} catch (error) {
			failure = error;
		}
		if (Date.now() + 500 >= deadline) throw failure;
		await new Promise((resolve) => setTimeout(resolve, 500));
	}
})();

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	socket.onopen = resolve;
	socket.onerror = reject;
});
let nextId = 0;
const pending = new Map();
socket.onmessage = (event) => {
	const message = JSON.parse(event.data);
	pending.get(message.id)?.(message);
};
const send = (method, params) =>
	new Promise((resolve, reject) => {
		const id = ++nextId;
		pending.set(id, (m) => (m.error ? reject(new Error(m.error.message)) : resolve(m.result)));
		socket.send(JSON.stringify({ id, method, params }));
	});

if (command === "eval") {
	const result = await send("Runtime.evaluate", { expression: arg, returnByValue: true, awaitPromise: true });
	if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
	console.log(JSON.stringify(result.result.value, null, 2));
} else if (command === "screenshot") {
	const { data } = await send("Page.captureScreenshot", { format: "png" });
	await writeFile(arg, Buffer.from(data, "base64"));
	console.log(arg);
} else {
	throw new Error(`unknown command ${command}`);
}
socket.close();
