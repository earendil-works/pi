// The signed-in page's bridge (`spec/README.md`). Apart from `web.tsx` so the shared stand-in (`spec/fixture/`) runs it
// with shims of `/v1` alone.

import { reportError } from "@earendil-works/pi-roam/v1";
import { TitlebarControls } from "./controls.ts";
import type { Device, DeviceMessage } from "./device.ts";
import { FileDrag, type OfferedFile } from "./file-drag.ts";
import { Handshake } from "./handshake.ts";
import { OwnDrag } from "./own-drag.ts";
import { PageRoute } from "./route.ts";
import { applySafeAreas } from "./safe-areas.ts";
import { type Appearance, type Capability, type HostMessage, readHostMessage, type Values } from "./spec/schemas.ts";
import { VERSION } from "./spec/wire.ts";
import type { Transport } from "./transport.ts";

/** The host's `hello`. */
type HostHello = Extract<HostMessage, { readonly kind: "hello" }>;

/** The host's change of the values. */
type HostValues = Extract<HostMessage, { readonly kind: "values" }>;

/** A capability's message from the host. */
type HostCapabilityMessage =
	| Extract<HostMessage, { readonly kind: "pointer" | "navigate" | "download" | "over" | "drop" }>
	| DeviceMessage;

/** The signed-in page's bridge to its host over `transport`. */
export class SignedInBridge {
	readonly #handshake: Handshake<HostHello, HostValues, HostCapabilityMessage>;
	readonly #layout: (base: string | null, left: number | null) => void;
	/** The capabilities the host named in this visit's latest `hello`. */
	#capabilities: ReadonlySet<string> = new Set();
	readonly #controls: TitlebarControls;
	/** The page's route as the host sees it, while the host speaks `route`. */
	#route: PageRoute | undefined;
	/** The files the page's drags carry to the host, while it speaks `fileDrag`. */
	readonly #fileDrag: FileDrag;
	/** The page's own drag the host carries, played over the page where the host says. */
	readonly #ownDrag = new OwnDrag();
	/** What plugins ask of a phone app's device, which outlives the bridge's visits. */
	readonly #device: Device | undefined;

	constructor(
		transport: Transport,
		layout: (base: string | null, left: number | null) => void,
		appearance: Appearance,
		device: Device | undefined,
	) {
		this.#layout = layout;
		this.#device = device;
		this.#controls = new TitlebarControls((ask, control) =>
			this.#handshake.send({ kind: "pointer", version: VERSION, sequence: this.#handshake.sequence, ask, control }),
		);
		this.#fileDrag = new FileDrag((message) => this.#handshake.send({ ...message, version: VERSION }));
		this.#handshake = new Handshake<HostHello, HostValues, HostCapabilityMessage>(
			transport,
			readHost,
			{
				values: (message, origin) => this.#apply(message.values, origin),
				hello: (message) => this.#hello(message),
				capability: (message) => this.#capability(message),
				ended: () => this.#ended(),
			},
			appearance,
		);
	}

	/** Sends the person's theme preference, not the device's resolved scheme. */
	setAppearance(preference: Appearance): void {
		this.#handshake.setAppearance(preference);
	}

	/**
	 * Whether the host takes files a drag carries out of the page (capability `fileDrag`), in this visit: a drag source
	 * gathers them only then.
	 */
	get takesFiles(): boolean {
		return this.#speaks("fileDrag");
	}

	/**
	 * Offers the host the files of the drag starting now (in `dragstart`), while it speaks `fileDrag`, with the drag's
	 * data by type: played over the page if the host carries the drag.
	 */
	offerFiles(files: readonly OfferedFile[], data: ReadonlyMap<string, string>): void {
		if (!this.#speaks("fileDrag")) return;
		if (this.#fileDrag.offer(files)) this.#ownDrag.start(data);
		else this.#ownDrag.stop();
	}

	/** Stops following the host and the page, and tells the host. */
	stop(): void {
		this.#handshake.stop();
	}

	/** The host's `hello`: its capabilities from now on, also when its values were stale. */
	#hello(message: HostHello): void {
		this.#capabilities = new Set(message.capabilities);
		this.#device?.connect(this.#capabilities, (asked) => this.#handshake.send(asked));
		// The host gives the pointer again after each `hello`: one that no longer names `pointer` gets no answer more,
		// also not for a pointer that rests.
		if (!this.#speaks("pointer")) this.#controls.stop();
		if (!this.#speaks("fileDrag")) {
			this.#fileDrag.stop();
			this.#ownDrag.stop();
		}
		if (!this.#speaks("route")) {
			this.#route?.stop();
			this.#route = undefined;
		} else if (this.#route === undefined) {
			this.#route = new PageRoute((key, title, entry) =>
				this.#handshake.send({ kind: "route", version: VERSION, key, title, entry }),
			);
		} else {
			// A new handshake: the host forgot what the document reported before.
			this.#route.again();
		}
	}

	#capability(message: HostCapabilityMessage): void {
		switch (message.kind) {
			case "pointer":
				if (this.#speaks("pointer")) this.#controls.pointer(message.ask, message.at);
				return;
			case "navigate":
				if (this.#route === undefined || this.#route.go(message.key, message.entry)) return;
				reportError("host-bridge: the host named no route of the page's", message.key);
				return;
			case "download":
				if (this.#speaks("fileDrag")) this.#fileDrag.ask(message.ask, message.file);
				return;
			case "over":
				this.#ownDrag.over(message.at);
				return;
			case "drop":
				this.#ownDrag.drop(message.at);
				return;
			case "key":
			case "compose":
			case "discard":
				this.#device?.receive(message);
		}
	}

	/**
	 * The visit ended: the host forgets its route, the pointer's answers and the drags' files; the values and the link
	 * base stay.
	 */
	#ended(): void {
		this.#capabilities = new Set();
		this.#device?.disconnect();
		this.#route?.stop();
		this.#route = undefined;
		this.#controls.stop();
		this.#fileDrag.stop();
		this.#ownDrag.stop();
	}

	#speaks(capability: Capability): boolean {
		return this.#capabilities.has(capability);
	}

	/** Applies `values`, the link base among them as the host on `origin` gave it. */
	#apply(values: Values, origin: string | undefined): void {
		applySafeAreas(values);
		const base = values.linkBase === undefined || origin === undefined ? null : checkedBase(values.linkBase, origin);
		// The framed shell leaves a 32px button and 8px gap before its phone switcher. No such space in an
		// app, under a separate bar, or with a host that hasn't reserved it.
		const switcher = base === null ? undefined : values.regions.find((region) => region.id === "pi-phone-switcher");
		this.#layout(base, switcher && switcher.x >= 40 ? switcher.x - 40 : null);
	}
}

/** The host message `value` (a trust boundary), reporting one of a known kind that does not fit. */
function readHost(value: unknown): HostMessage | undefined {
	const reading = readHostMessage(value);
	if (reading.kind === "report") reportError("host-bridge: a malformed message from the host", reading.why);
	return reading.kind === "take" ? reading.message : undefined;
}

/**
 * `base` without a trailing `/` when it is a link base the host on `origin` may give (a trust boundary: the host's
 * value): an absolute http(s) URL on that origin with no query or fragment; else `null`.
 */
function checkedBase(base: string, origin: string): string | null {
	let url: URL;
	try {
		url = new URL(base);
	} catch {
		return null;
	}
	// No `?` or `#` at all: an empty query or fragment parses to none, but is one.
	if (url.origin !== origin || /[?#]/u.test(base) || !/^https?:$/u.test(url.protocol)) return null;
	return url.href.replace(/\/$/u, "");
}
