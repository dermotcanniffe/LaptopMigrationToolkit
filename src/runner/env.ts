type Env = Record<string, string | undefined>;

/** Replaces %NAME% with the variable's value. Unknown variables are left as they are. */
export function expandEnv(text: string, env: Env = process.env): string {
  const lower = new Map(Object.entries(env).map(([k, v]) => [k.toLowerCase(), v]));
  return text.replace(/%([A-Za-z_][A-Za-z0-9_]*)%/g, (whole, name: string) => lower.get(name.toLowerCase()) ?? whole);
}
