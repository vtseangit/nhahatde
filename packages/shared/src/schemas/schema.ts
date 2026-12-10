export type Schema<T> = {
  parse(value: unknown): T;
};

export function createSchema<T>(parse: (value: unknown) => T): Schema<T> {
  return { parse };
}
