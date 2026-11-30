/** Limits of what one script may keep in the store and produce as output. */

/** Characters of JSON one `store()` value may have. */
export const MAX_STORE_VALUE_CHARS = 256 * 1024;

/** Characters of keys and JSON values the whole store may hold. */
export const MAX_STORE_TOTAL_CHARS = 1024 * 1024;

/**
 * Output one script may produce with `text()`, `image()`, and `console.*`: characters of text and
 * base64 image data, and items. The host keeps all output until the script ends, so without a
 * limit a script that prints in a loop grows the host's memory until it crashes. The item limit
 * covers loops that print empty strings.
 */
export const MAX_OUTPUT_CHARS = 16 * 1024 * 1024;
export const MAX_OUTPUT_ITEMS = 100_000;

/**
 * Fuel the VM uses per second of pure computation, about: measured with a tight loop on an Apple M-series laptop
 * (djs 0.2.0). Fuel is djs's unit of work; the options count CPU budgets in milliseconds of it.
 */
export const FUEL_PER_SECOND = 500_000_000;

/**
 * A CPU budget's units per second of computing, about. The unit is pi-codemode's own, not an engine's: 1.7.0's QuickJS
 * interrupt polls ran at this rate, so their budgets keep their meaning, and another engine only changes the fuel each
 * unit buys.
 */
const BUDGET_PER_SECOND = 50_000;

/** The CPU budget of `InlineCodemodeSandbox` and of a remote that names none: about 2 s of computing. */
export const DEFAULT_INTERRUPT_BUDGET = 100_000;

/** The fuel of a CPU budget (`interruptBudget`). */
export function fuelOfBudget(budget: number): number {
	return budget * (FUEL_PER_SECOND / BUDGET_PER_SECOND);
}
