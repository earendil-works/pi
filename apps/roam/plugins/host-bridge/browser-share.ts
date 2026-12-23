// Sharing without a phone app (`device.ts`, `contract.web.ts`): the browser's share sheet, else a copy. A module of its
// own, so a plugin that shares bundles this and none of the bridge.

import type { ShareContent, ShareOutcome } from "./device-host.ts";

/** Only the three share fields cross the bridge. Empty fields are absent on the wire. */
export function shareData({ title, text, url }: ShareContent): ShareData {
	const data: ShareData = {};
	if (title) data.title = title;
	if (text) data.text = text;
	if (url) data.url = url;
	return data;
}

/**
 * Shares `content` as the browser can: its share sheet, else the address (or the text) copied. Without an app of its
 * own a page may ask for either only in a press's handler.
 */
export async function shareInBrowser(content: ShareContent): Promise<ShareOutcome> {
	const data = shareData(content);
	const copy = data.url ?? data.text;
	if (!copy) return "failed";
	// Feature detection: not every browser has a share sheet.
	if (typeof navigator.share === "function") {
		try {
			await navigator.share(data);
			return "shared";
		} catch (error) {
			return error instanceof DOMException && error.name === "AbortError" ? "dismissed" : "failed";
		}
	}
	try {
		await navigator.clipboard.writeText(copy);
		return "copied";
	} catch {
		return "failed";
	}
}
