import { ENVIRONMENT_FORMAT, ENVIRONMENT_VERSION } from "./exportCollection";
import { envApi, newVariable, type Variable } from "./environments";
import { sanitizeName } from "./storage";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = Record<string, any>;

export interface EnvImportResult {
  name: string;
  variables: number;
  notes: string[];
}

const isObj = (v: unknown): v is J => !!v && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));
const variable = (name: string, value: string, enabled: boolean): Variable => ({ ...newVariable(), name, value, enabled });

/** Postman environment export: { name, values: [{ key, value, enabled, type }], _postman_variable_scope } */
export const isPostmanEnvironment = (j: unknown) => isObj(j) && Array.isArray(j.values) && !("info" in j);

function parseCurlioEnv(j: J) {
  if (typeof j.version !== "number" || j.version > ENVIRONMENT_VERSION)
    throw new Error(`This environment file is version ${str(j.version)}; this Curlio understands up to version ${ENVIRONMENT_VERSION}. Update Curlio.`);
  const variables = (Array.isArray(j.variables) ? j.variables : [])
    .filter((v: unknown) => isObj(v) && str(v.name).trim())
    .map((v: J) => variable(str(v.name).trim(), str(v.value), v.enabled !== false));
  return { name: str(j.name), variables, notes: [] as string[] };
}

function parsePostmanEnv(j: J) {
  const notes: string[] = [];
  let secrets = 0;
  const variables = j.values
    .filter((v: unknown) => isObj(v) && str(v.key).trim())
    .map((v: J) => {
      // Secret values are not carried over: Curlio has no secret storage yet and must never export them.
      const secret = v.type === "secret";
      if (secret) secrets++;
      return variable(str(v.key).trim(), secret ? "" : str(v.value), v.enabled !== false);
    });
  if (secrets) notes.push(`${secrets} secret variable${secrets === 1 ? "" : "s"} imported without a value. Fill ${secrets === 1 ? "it" : "them"} in on the Environments screen.`);
  if (j._postman_variable_scope === "globals") notes.push("This was a Postman globals file; it was imported as a regular environment.");
  return { name: str(j.name), variables, notes };
}

/** `name`, or `name (2)`, `name (3)` ... when `used` (lower-cased) already has it. */
function uniqueName(name: string, used: Set<string>): string {
  const base = sanitizeName(name) || "Imported environment";
  let n = base;
  for (let i = 2; used.has(n.toLowerCase()); i++) n = `${base} (${i})`;
  return n;
}

/** Imports a Curlio or Postman environment file as a new environment. Throws a readable Error. */
export async function importEnvironmentText(text: string): Promise<EnvImportResult> {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("The file is not valid JSON.");
  }
  if (!isObj(j)) throw new Error("This JSON is not an environment.");
  let parsed: { name: string; variables: Variable[]; notes: string[] };
  if (j.format === ENVIRONMENT_FORMAT) parsed = parseCurlioEnv(j);
  else if (isPostmanEnvironment(j)) parsed = parsePostmanEnv(j);
  else throw new Error("Not a Curlio or Postman environment file.");

  const used = new Set((await envApi.list()).map((n) => n.toLowerCase()));
  const name = uniqueName(parsed.name, used);
  await envApi.create(name);
  try {
    await envApi.write("environment", name, { variables: parsed.variables });
  } catch (e) {
    await envApi.remove(name).catch(() => undefined); // do not leave an empty environment behind
    throw e;
  }
  return { name, variables: parsed.variables.length, notes: parsed.notes };
}
