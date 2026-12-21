// The addresses Radius names in the relay's answer to the host link's upgrade, Pi Roam never making a host name or a
// Radius URL itself: templates of a forward's origins, which Pi Roam fills in with the forward's id; and the Pi's own
// origin at Radius with the start of its invite links (`x-radius-origin`, `x-radius-join-url`). The headers are wire
// input: a template is taken only when it makes an origin, the Pi's addresses only when both are an http(s) origin and
// URL.

import { nul, obj, type Static, str, union } from "@earendil-works/pi-roam/v1";

/** The templates of a forward's origins (`null`: Radius named none). */
export const RemoteOrigins = obj({ forward: union([str(), nul()]), publicForward: union([str(), nul()]) });

/** The templates of a forward's origins (see `RemoteOrigins`). */
export type RemoteOrigins = Static<typeof RemoteOrigins>;

/** No templates: the addresses are unknown. */
export const NO_ORIGINS: RemoteOrigins = { forward: null, publicForward: null };

const PLACEHOLDER = "{forward}";

/** The templates the upgrade answer's `headers` carry (see the file's head). */
export function originsOf(headers: Readonly<Record<string, string | string[] | undefined>>): RemoteOrigins {
	const forward = template(headers["x-radius-forward-origin"]);
	const publicForward = template(headers["x-radius-public-forward-origin"]);
	return forward === null && publicForward === null ? NO_ORIGINS : { forward, publicForward };
}

/** `value` as a template: one string with `{forward}` once, making an origin with an id in it; else `null`. */
function template(value: string | string[] | undefined): string | null {
	if (typeof value !== "string" || value.split(PLACEHOLDER).length !== 2) return null;
	const sample = value.replace(PLACEHOLDER, "a0");
	return URL.canParse(sample) && new URL(sample).origin === sample ? value : null;
}

/** The origin `template` makes for forward `forward`, `null` without a template. */
export function originFor(template: string | null, forward: string): string | null {
	return template === null ? null : template.replace(PLACEHOLDER, forward);
}

/** The Pi's addresses at Radius: its origin there and where its invite links start (no trailing `/`). */
export type RadiusAddresses = { readonly origin: string; readonly joinUrl: string };

/**
 * The Pi's addresses the upgrade answer's `headers` name: its origin at Radius and its join URL (no query or fragment,
 * its trailing `/` dropped); `null` unless both are there and well formed.
 */
export function addressesOf(headers: Readonly<Record<string, string | string[] | undefined>>): RadiusAddresses | null {
	const origin = headers["x-radius-origin"];
	const join = headers["x-radius-join-url"];
	if (typeof origin !== "string" || typeof join !== "string" || !isWebUrl(origin) || !isWebUrl(join)) return null;
	const joinUrl = new URL(join);
	if (new URL(origin).origin !== origin || joinUrl.search !== "" || joinUrl.hash !== "" || join.includes("#"))
		return null;
	return { origin, joinUrl: joinUrl.href.replace(/\/+$/, "") };
}

/** Whether `text` parses as an http(s) URL. */
function isWebUrl(text: string): boolean {
	return URL.canParse(text) && ["http:", "https:"].includes(new URL(text).protocol);
}
