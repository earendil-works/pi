// The standard JSON value type (ported: the source imported it from the chord package's json module).
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
