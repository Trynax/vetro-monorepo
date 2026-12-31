import { redactAddresses } from "./redactAddresses.ts";

// eslint-disable-next-line prefer-arrow/prefer-arrow-functions -- Package exports use declarations.
export function redactValues(
  value: unknown,
  copies = new WeakMap<object, unknown>(),
): unknown {
  if (typeof value === "string") {
    return redactAddresses(value);
  }
  if (value === null || typeof value !== "object") {
    return value;
  }
  if (copies.has(value)) {
    return copies.get(value);
  }
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    copies.set(value, result);
    value.forEach((item) => result.push(redactValues(item, copies)));
    return result;
  }
  if (
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  ) {
    return value;
  }
  const result: Record<string, unknown> = {};
  copies.set(value, result);
  Object.entries(value).forEach(function ([key, item]) {
    result[redactAddresses(key)] = redactValues(item, copies);
  });
  return result;
}
