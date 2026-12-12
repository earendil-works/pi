// The addresses of this device's forwards, as Radius names them: its relay's answer to the host link's upgrade carries
// the templates of a forward's origins (`x-radius-forward-origin`, and `x-radius-public-forward-origin` for anyone not
// signed in, each with a literal `{forward}`: `https://fwd--<label>--{forward}.rdtun.com`), and p4 fills in the
// forward's id, never making a host name itself. A gateway that doesn't send them leaves the addresses unknown. The
// headers are wire input: a template is taken only when it makes an origin.

import { nul, obj, type Static, str, union } from "@earendil-works/p4/v1";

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
