// Files from the browser in a page's browser tests (the composer's uploads: `plugins/transcript/test/attach.test.ts`,
// the start screen's held files: `plugins/coding/test/start-attach.test.ts`): page expressions making `File`s, a paste
// and a drag of them as the browser makes them, and the page's uploads (`PUT`s to the files plugin's route) taken in
// hand.

import type { Browser } from "@earendil-works/pi-roam/v1/testing";

/** A 1x1 PNG. */
export const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A page expression: a `File` of `name` holding the PNG's bytes. */
export const pngFile = (name: string) =>
	`new File([Uint8Array.from(atob(${JSON.stringify(PNG)}), (c) => c.charCodeAt(0))], ${JSON.stringify(name)}, { type: "image/png" })`;

/** A page expression: a `File` of `name` holding `text`. */
export const plainFile = (name: string, text: string) => `new File([${JSON.stringify(text)}], ${JSON.stringify(name)})`;

/**
 * Pastes the files the page expressions `files` make into the field `field` selects, at its caret, as the browser's
 * paste does.
 */
export async function pasteFiles(browser: Browser, field: string, files: readonly string[]): Promise<void> {
	await browser.click(field);
	await browser.evaluate(`(() => {
		const data = new DataTransfer();
		for (const file of [${files.join(", ")}]) data.items.add(file);
		document.querySelector(${JSON.stringify(field)}).dispatchEvent(
			new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }),
		);
	})()`);
}

/**
 * Takes the page's uploads in hand: each one's `PUT` held after it reported 40% sent (`hold`, in `window.heldUploads`,
 * the percentage reported in `window.reportedProgress`), failed as a connection lost (`fail`), aborted by the browser
 * (`abort`: no signal of the page's asked it), refused by `send` itself (`throw`), or sent (`pass`), each `PUT` counted
 * in `window.uploadCount`; `window.releaseUploads()` sends the held ones not aborted and passes the rest.
 */
export async function uploadsIn(browser: Browser, mode: "hold" | "fail" | "abort" | "throw"): Promise<void> {
	await browser.evaluate(`(() => {
		const open = XMLHttpRequest.prototype.open;
		const send = XMLHttpRequest.prototype.send;
		const abort = XMLHttpRequest.prototype.abort;
		window.uploadMode = ${JSON.stringify(mode)};
		window.heldUploads = [];
		window.uploadCount = 0;
		XMLHttpRequest.prototype.open = function (method, url, ...rest) {
			this.piRoamUrl = String(url);
			return open.call(this, method, url, ...rest);
		};
		XMLHttpRequest.prototype.abort = function () {
			this.piRoamAborted = true;
			return abort.call(this);
		};
		XMLHttpRequest.prototype.send = function (body) {
			if (!this.piRoamUrl.includes("/x/pi.files/upload/")) return send.call(this, body);
			window.uploadCount += 1;
			if (window.uploadMode === "pass") return send.call(this, body);
			if (window.uploadMode === "fail") {
				queueMicrotask(() => this.onerror?.(new ProgressEvent("error")));
				return;
			}
			if (window.uploadMode === "abort") {
				queueMicrotask(() => this.onabort?.(new ProgressEvent("abort")));
				return;
			}
			if (window.uploadMode === "throw") throw new DOMException("the test's send refused", "InvalidStateError");
			const loaded = Math.floor(body.size * 0.4);
			this.upload.onprogress?.(new ProgressEvent("progress", { loaded }));
			window.reportedProgress = String(Math.round((100 * loaded) / body.size));
			window.heldUploads.push({ request: this, go: () => send.call(this, body) });
		};
		// A request aborted while held is not sent.
		window.releaseUploads = () => {
			window.uploadMode = "pass";
			for (const { request, go } of window.heldUploads.splice(0)) if (request.piRoamAborted !== true) go();
		};
	})()`);
}

/**
 * Drags a file (`crash.log`, or with `file` false, text) over the element `on` selects, as the device does: `type` its
 * event.
 */
export const dragFile = (browser: Browser, on: string, type: string, file: boolean) =>
	browser.evaluate(`(() => {
		const data = new DataTransfer();
		${file ? `data.items.add(${plainFile("crash.log", "panic at 0x0")});` : `data.setData("text/plain", "words");`}
		document.querySelector(${JSON.stringify(on)}).dispatchEvent(
			new DragEvent(${JSON.stringify(type)}, { dataTransfer: data, bubbles: true, cancelable: true }),
		);
	})()`);
