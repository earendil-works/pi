// Two machine kinds for the ports plugin's tests (test code): a box whose forwards the plugin's in-memory carrier keeps
// (`roam-test-ports.box`), and a bare machine no carrier carries (`roam-test-ports.bare`, as an SSH host); and the
// carrier's own controls, which a test reaches through the carriers registry.

import { obj } from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { ForwardId, ForwardStatus } from "@earendil-works/pi-roam/v1/ports";
import type { ForwardCarrier } from "@earendil-works/pi-roam/v1/server/ports";
import { testPortsPlugin } from "./plugin.ts";

/** A box: its forwards carried by the test carrier. */
export const Box = testPortsPlugin.thing("box", {
	make: { atLeast: "editor", for: "people" },
	implements: Machine,
	version: 1,
	ticks: {},
	input: obj({}),
});

/** A machine no carrier carries. */
export const Bare = testPortsPlugin.thing("bare", {
	make: { atLeast: "editor", for: "people" },
	implements: Machine,
	version: 1,
	ticks: {},
	input: obj({}),
});

/**
 * The test carrier: a carrier, how a test makes a box unavailable or ready again, and how it holds an open's answer
 * back after the forward is stored (as a restart cutting the caller off would find it), until the release it answers.
 */
export type TestCarrier = ForwardCarrier & {
	setStatus(machine: MachineId, status: ForwardStatus): void;
	/** Takes `forward`'s addresses away, as before a carrier knows them. */
	withoutAddress(machine: MachineId, forward: ForwardId): void;
	holdAnswers(): () => void;
};

/**
 * `errors` without the terminals part's: a box's Settings draw every plugin's part, and a box has no daemon to keep
 * terminals.
 */
export function withoutTerminals(errors: readonly unknown[]): readonly unknown[] {
	return errors.filter((error) => !JSON.stringify(error).includes("pi.terminals.kept-rows"));
}
