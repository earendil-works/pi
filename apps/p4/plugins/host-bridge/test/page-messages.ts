// The handshake's messages as the tests write them (`handshake.test.ts`, `signed-out.test.ts`, `frames.test.ts`): what
// the page says, and a host's `hello` whose capabilities a case chooses (any value, to write a malformed one).

/** The page's `hello`. */
export const HELLO = { kind: "hello", version: 1, appearance: "system" } as const;

/** The page's `ready` numbered `sequence`. */
export function ready(sequence: number) {
	return { kind: "ready", version: 1, sequence } as const;
}

/** The page's `signedOut` numbered `sequence`. */
export function signedOut(sequence: number) {
	return { kind: "signedOut", version: 1, sequence } as const;
}

/** A host's values, as an app with a 52 px bar gives them. */
export const VALUES = {
	insets: { top: 52, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 80, y: 0, width: 920, height: 52 },
	regions: [],
};

/** A host `hello` numbered `sequence` naming `capabilities`. */
export function hostHello(sequence: number, capabilities: unknown): object {
	return { kind: "hello", version: 1, sequence, values: VALUES, capabilities };
}
