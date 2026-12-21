// The Radius shell that frames this Pi's page at a gateway (`shellOf`), and the Pi's page there (`shellPageOf`). Which
// gateway this Pi uses is the base's one rule (`radiusGateway`, `/v1/server`), shared with pi-ai's Radius provider.

/** Radius's own gateway, whose shell is Radius's own (`DEFAULT_SHELL`). */
export const DEFAULT_GATEWAY = "https://radius.pi.dev";

/** The Radius shell of the default gateway: the origin that frames a Pi's page there (cortex's `RADIUS_UI_ORIGIN`). */
const DEFAULT_SHELL = "https://radius.earendil.com";

/**
 * The origin of the Radius shell that frames this Pi's page when it is connected through `gateway`: Radius's own for
 * the default gateway, else `PI_ROAM_RADIUS_SHELL` when set (another Radius, a test's stand-in); `undefined` when
 * unknown, so nothing may frame the page. Radius names no shell of a gateway, so the Pi knows it this way.
 */
export function shellOf(gateway: string): string | undefined {
	if (gateway === DEFAULT_GATEWAY) return DEFAULT_SHELL;
	// A trust boundary: the server's environment.
	const configured = process.env.PI_ROAM_RADIUS_SHELL;
	if (configured === undefined || configured === "") return undefined;
	if (!URL.canParse(configured) || new URL(configured).origin !== configured) {
		throw new Error(`radius: PI_ROAM_RADIUS_SHELL must be an origin, not ${configured}`);
	}
	return configured;
}

/**
 * The Pi's page in Radius shell `shell`: server `server` of organization `organization` (the shell resolves an
 * organization's id as its slug); a page's path after it opens that page there.
 */
export function shellPageOf(shell: string, organization: string, server: string): string {
	return `${shell}/pi/${encodeURIComponent(organization)}/${server}`;
}
