import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSWASMModule } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-wasmfile-release-sync";
import wasmURL from "@jitl/quickjs-wasmfile-release-sync/wasm?url";
import { runInSandbox, type ScriptInput, type ScriptResult } from "./sandbox";

let loading: Promise<QuickJSWASMModule> | null = null;

/** Loads the bundled QuickJS engine on first use, so it costs nothing at startup. */
export async function runScript(input: ScriptInput): Promise<ScriptResult> {
  loading ??= newQuickJSWASMModuleFromVariant(newVariant(variant, { wasmLocation: wasmURL }));
  try {
    const result = runInSandbox(await loading, input);
    if (result.engineBroken) loading = null;
    return result;
  } catch (e) {
    loading = null; // the engine may be unusable; reload it next time
    throw e;
  }
}
