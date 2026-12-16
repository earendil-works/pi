// Best-effort `session_start` pings to pi.dev: at most one per UTC day per server process, sent on session
// creation and on each applied worker report, so pi.dev counts actively used Pi Roam servers. Respects PI_OFFLINE.

import { formatUserAgent, PI_AI_VERSION } from "@earendil-works/p4/v1/server";

const PING_PATH = "/api/session-start";
const PING_TIMEOUT_MS = 4_000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Sends the throttled ping; one per UTC day. */
export type SessionPinger = {
	ping(): void;
};

/** What `createSessionPing` reads: where pi.dev is (`null`: nowhere), the clock, the fetch, and PI_OFFLINE. */
export type SessionPingOptions = {
	readonly origin: () => string | null;
	readonly now?: () => number;
	readonly send?: typeof fetch;
	readonly offline?: () => boolean;
};

/** Whether `PI_OFFLINE` turns network calls off, with pi's spellings. */
function isOffline(value: string | undefined): boolean {
	if (!value) return false;
	return value === "1" || value.toLowerCase() === "true" || value.toLowerCase() === "yes";
}

/** A throttled `session_start` ping for `options.origin`, sending at most one request per UTC day. */
export function createSessionPing(options: SessionPingOptions): SessionPinger {
	const now = options.now ?? Date.now;
	const send = options.send ?? fetch;
	const offline = options.offline ?? (() => isOffline(process.env.PI_OFFLINE));
	let sentDay = -1;
	return {
		ping: () => {
			const origin = options.origin();
			if (origin === null || offline()) return;
			const day = Math.floor(now() / DAY_MS);
			if (day === sentDay) return;
			sentDay = day;
			const url = new URL(PING_PATH, origin);
			void send(url, {
				method: "POST",
				headers: {
					accept: "application/json",
					// p4 pins pi-ai to its own release version; the User-Agent names Pi Roam to pi.dev.
					"user-agent": formatUserAgent({ client: "pi-roam", version: PI_AI_VERSION }),
				},
				signal: AbortSignal.timeout(PING_TIMEOUT_MS),
			}).catch(() => {});
		},
	};
}
