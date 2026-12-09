import { faCheck, faCopy, faFloppyDisk, faPaperPlane, faPlus, faSpinner, faXmark } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./components/Icon";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import { AuthEditor } from "./components/AuthEditor";
import { ConfirmDialog, InfoDialog, NameDialog } from "./components/Dialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { THEME_ORDER, type ThemePref } from "./components/TopBar";
import { importEnvironmentText } from "./importEnvironment";
import { ImportDialog } from "./components/ImportDialog";
import { open as openFileDialog } from "@tauri-apps/plugin-dialog";
import { detectImportKind, importCollectionText } from "./importCollection";
import { exportCollectionFile } from "./exportCollection";
import { looksLikeCurl, parseCurl, toCurl } from "./curl";
import { KeyValueEditor } from "./components/KeyValueEditor";
import { ResponseViewer } from "./components/ResponseViewer";
import { MethodBadge, Sidebar } from "./components/Sidebar";
import { TopBar } from "./components/TopBar";
import { buildRequest } from "./buildRequest";
import { requestLog } from "./requestLog";
import { EnvironmentsView } from "./components/EnvironmentsView";
import { envApi, type VarScope } from "./environments";
import { mergeVars, resolveDraft, unresolved, type VarMap } from "./variables";
import { BodyEditor } from "./components/BodyEditor";
import { ScriptEditor } from "./components/ScriptEditor";
import { FolderScriptsDialog } from "./components/FolderScriptsDialog";
import { folderScriptsApi, parentFolders } from "./folderScripts";
import { RunnerView } from "./components/RunnerView";
import { bucketItems, type BucketItem } from "./runner/bucket";
import { ConsolePanel, type ConsoleEntry } from "./components/ConsolePanel";
import { applyChanges } from "./scripting/applyChanges";
import { runScript } from "./scripting/runScript";
import type { LogEntry, ScriptResponse, TestResult, VarStore } from "./scripting/sandbox";
import { EmptyState } from "./components/EmptyState";
import { fetchOAuthToken, oauthProblem, tokenExpired } from "./oauth";
import { paramsFromUrl, urlFromParams } from "./urlParams";
import {
  api,
  displayName,
  emptyDraft,
  flattenFolders,
  fromFile,
  historyApi,
  joinPath,
  requestPath,
  requestPaths,
  sanitizeName,
  snapshot,
  toFile,
  type HistoryEntry,
  type TreeNode,
} from "./storage";
import { METHODS, type Scripts, type RequestDraft, type SendResponse } from "./types";

type Tab = "params" | "auth" | "headers" | "body" | "pre" | "tests";

const TABS: { id: Tab; label: string }[] = [
  { id: "params", label: "Params" },
  { id: "auth", label: "Authorization" },
  { id: "headers", label: "Headers" },
  { id: "body", label: "Body" },
  { id: "pre", label: "Pre-request" },
  { id: "tests", label: "Tests" },
];

const DEFAULT_COLLECTION = "My Collection";

interface ReqTab {
  id: number;
  /** Relative path of the saved file, or null for an unsaved request. */
  path: string | null;
  draft: RequestDraft;
  /** Snapshot of the draft as last saved (or as created). */
  saved: string;
  response: SendResponse | null;
  error: string | null;
  loading: boolean;
  /** A post-response script that failed; the response is still shown. */
  scriptError: string | null;
  tests: TestResult[];
}

let nextTabId = 1;
const makeTab = (draft: RequestDraft = emptyDraft(), path: string | null = null): ReqTab => ({
  id: nextTabId++,
  path,
  draft,
  saved: snapshot(draft),
  response: null,
  error: null,
  loading: false,
  scriptError: null,
  tests: [],
});

const isDirty = (t: ReqTab) => snapshot(t.draft) !== t.saved;
/** A blank, never-edited, never-sent "Untitled request". */
const isPristine = (t: ReqTab) => t.path === null && !isDirty(t) && !t.response && !t.error && !t.loading;
/** Stand-in draft while no tab is open; never edited (all setters check for an active tab). */
const NO_DRAFT: RequestDraft = emptyDraft();
const tabTitle = (t: ReqTab) => (t.path ? displayName(t.path) : t.draft.url.trim() || "Untitled request");
const filled = (rows: RequestDraft["params"]) => rows.filter((r) => r.name.trim()).length;
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never;
const errorLine = (text: string): LogEntry => ({ level: "error", args: [{ k: "str", v: text }] });

export default function App() {
  const [tabs, setTabs] = useState<ReqTab[]>(() => [makeTab()]);
  const [activeId, setActiveId] = useState(() => tabs[0].id);
  const [sub, setSub] = useState<Tab>("params");
  const [tree, setTree] = useState<TreeNode[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [workspace, setWorkspace] = useState("");
  const [storageError, setStorageError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<ReactNode>(null);
  const [envNames, setEnvNames] = useState<string[]>([]);
  const [activeEnv, setActiveEnv] = useState("");
  const activeEnvRef = useRef(activeEnv);
  activeEnvRef.current = activeEnv;
  const [view, setView] = useState<"requests" | "environments" | "runner">("requests");
  /** Requests collected for the runner. Memory only, gone when the app closes. */
  const [bucket, setBucket] = useState<BucketItem[]>([]);
  /** Bumped when a script changes variables, so screens showing them reload. */
  const [varsRevision, setVarsRevision] = useState(0);
  /** Script output. Kept in memory only, never written to disk. */
  const [consoleLog, setConsoleLog] = useState<ConsoleEntry[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [theme, setTheme] = useState<ThemePref>(() => {
    try {
      const saved = localStorage.getItem("curlio-theme");
      if (saved === "light" || saved === "dark" || saved === "system") return saved;
    } catch {
      /* storage unavailable */
    }
    return "system";
  });

  // "system" follows the OS setting and reacts when it changes.
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = theme === "system" ? (mq.matches ? "dark" : "light") : theme;
    };
    apply();
    try {
      localStorage.setItem("curlio-theme", theme);
    } catch {
      /* storage unavailable */
    }
    if (theme !== "system") return;
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [theme]);

  // `active` is null when every tab has been closed (the empty state is shown then).
  const active = tabs.find((t) => t.id === activeId) ?? tabs[0] ?? null;
  const draft = active?.draft ?? NO_DRAFT;
  const closeDialog = () => setDialog(null);

  const patchTab = useCallback(
    (id: number, patch: Partial<ReqTab> | ((t: ReqTab) => Partial<ReqTab>)) =>
      setTabs((ts) => ts.map((t) => (t.id === id ? { ...t, ...(typeof patch === "function" ? patch(t) : patch) } : t))),
    [],
  );

  const set = <K extends keyof RequestDraft>(key: K, value: RequestDraft[K]) =>
    active && patchTab(active.id, (t) => ({ draft: { ...t.draft, [key]: value } }));

  // The URL text and the Params table are two views of the same query string.
  const setUrl = (url: string) =>
    active &&
    patchTab(active.id, (t) => ({ draft: { ...t.draft, url, params: paramsFromUrl(url, t.draft.params) } }));
  const setParams = (params: RequestDraft["params"]) =>
    active &&
    patchTab(active.id, (t) => ({ draft: { ...t.draft, params, url: urlFromParams(t.draft.url, params) } }));

  // ---- Environments --------------------------------------------------------

  /** Reloads the environment list. `restore` also restores the saved selection. */
  const refreshEnvs = useCallback(async (restore = false) => {
    try {
      const names = await envApi.list();
      setEnvNames(names);
      const saved = restore ? await envApi.getActive() : null;
      // Drop a selection whose file is gone (deleted, renamed or removed outside the app),
      // and forget it in settings too so it does not linger there.
      const want = saved ?? activeEnvRef.current;
      const next = names.includes(want) ? want : "";
      setActiveEnv(next);
      if (next !== want) await envApi.setActive("");
    } catch (e) {
      setStorageError(errText(e));
    }
  }, []);

  const selectEnv = (name: string) => {
    setActiveEnv(name);
    envApi.setActive(name).catch((e) => setStorageError(errText(e)));
  };

  // ---- Workspace -----------------------------------------------------------

  const refresh = useCallback(async () => {
    try {
      const t = await api.listTree();
      setTree(t);
      setStorageError(null);
      return t;
    } catch (e) {
      setStorageError(errText(e));
      return null;
    }
  }, []);

  const refreshHistory = useCallback(async () => {
    try {
      setHistory(await historyApi.list());
    } catch (e) {
      setStorageError(errText(e));
    }
  }, []);

  useEffect(() => {
    api.workspacePath().then(setWorkspace).catch((e) => setStorageError(errText(e)));
    refresh();
    refreshHistory();
    void refreshEnvs(true);
  }, [refresh, refreshHistory, refreshEnvs]);

  /** Opens a tab. An untouched "Untitled request" tab is reused instead of piling up blanks. */
  const addTab = (tab: ReqTab) => {
    setTabs((ts) => {
      const cur = ts.find((t) => t.id === activeId);
      if (cur && isPristine(cur)) return ts.map((t) => (t.id === cur.id ? tab : t));
      return [...ts, tab];
    });
    setActiveId(tab.id);
  };

  const openRequest = async (path: string) => {
    const existing = tabs.find((t) => t.path === path);
    if (existing) return setActiveId(existing.id);
    try {
      addTab(makeTab(fromFile(await api.readRequest(path)), path));
    } catch (e) {
      setStorageError(errText(e));
    }
  };

  const openFromHistory = (entry: HistoryEntry) => {
    const tab = makeTab(fromFile(entry.request));
    // Not saved anywhere yet: mark it dirty so the user can save it into a collection.
    tab.saved = "";
    addTab(tab);
  };

  const deleteHistory = async (id: number) => {
    await historyApi.remove(id).catch((e) => setStorageError(errText(e)));
    refreshHistory();
  };

  const clearHistory = () =>
    setDialog(
      <ConfirmDialog
        title="Clear history"
        message="All local request history will be deleted. Saved requests are not affected."
        confirmLabel="Clear"
        danger
        onClose={closeDialog}
        onConfirm={async () => {
          const err = await guarded(() => historyApi.clear());
          if (err) return err;
          await refreshHistory();
          closeDialog();
          return null;
        }}
      />,
    );

  const newTab = () => {
    const tab = makeTab();
    setTabs((ts) => [...ts, tab]);
    setActiveId(tab.id);
    setSub("params");
  };

  const closeTab = (id: number) => {
    const doClose = () => {
      const remaining = tabs.filter((t) => t.id !== id);
      setTabs(remaining); // may be empty: the empty state is shown
      if (id === activeId && remaining.length) setActiveId(remaining[remaining.length - 1].id);
    };
    const tab = tabs.find((t) => t.id === id);
    if (tab && isDirty(tab)) {
      setDialog(
        <ConfirmDialog
          title="Discard unsaved changes?"
          message={`"${tabTitle(tab)}" has changes that are not saved.`}
          confirmLabel="Discard"
          danger
          onClose={closeDialog}
          onConfirm={async () => {
            doClose();
            closeDialog();
            return null;
          }}
        />,
      );
    } else doClose();
  };

  const guarded = async (fn: () => Promise<void>): Promise<string | null> => {
    try {
      await fn();
      return null;
    } catch (e) {
      return errText(e);
    }
  };

  const newCollection = () =>
    setDialog(
      <NameDialog
        title="New collection"
        confirmLabel="Create"
        onClose={closeDialog}
        onSubmit={async (name) => {
          const n = sanitizeName(name);
          if (!n) return "Invalid name";
          const err = await guarded(() => api.createFolder(n));
          if (!err) {
            await refresh();
            closeDialog();
          }
          return err;
        }}
      />,
    );

  const newFolder = (parent: string) =>
    setDialog(
      <NameDialog
        title="New folder"
        confirmLabel="Create"
        onClose={closeDialog}
        onSubmit={async (name) => {
          const n = sanitizeName(name);
          if (!n) return "Invalid name";
          const err = await guarded(() => api.createFolder(joinPath(parent, n)));
          if (!err) {
            await refresh();
            closeDialog();
          }
          return err;
        }}
      />,
    );

  const newRequest = (folder: string) =>
    setDialog(
      <NameDialog
        title="New request"
        confirmLabel="Create"
        onClose={closeDialog}
        onSubmit={async (name) => {
          const n = sanitizeName(name);
          if (!n) return "Invalid name";
          const path = requestPath(folder, n);
          if (requestPaths(tree).has(path)) return "A request with that name already exists";
          const d = emptyDraft();
          const err = await guarded(() => api.writeRequest(path, toFile(n, d)));
          if (!err) {
            await refresh();
            addTab(makeTab(d, path));
            closeDialog();
          }
          return err;
        }}
      />,
    );

  const rename = (node: TreeNode) =>
    setDialog(
      <NameDialog
        title={`Rename ${node.kind}`}
        confirmLabel="Rename"
        initial={node.name}
        onClose={closeDialog}
        onSubmit={async (name) => {
          const n = sanitizeName(name);
          if (!n) return "Invalid name";
          if (n === node.name) {
            closeDialog();
            return null;
          }
          let newPath = "";
          const err = await guarded(async () => {
            newPath = await api.renameItem(node.path, n);
          });
          if (err) return err;
          // Keep open tabs pointing at the moved files.
          setTabs((ts) =>
            ts.map((t) => {
              if (!t.path) return t;
              if (t.path === node.path) return { ...t, path: newPath };
              if (t.path.startsWith(node.path + "/")) return { ...t, path: newPath + t.path.slice(node.path.length) };
              return t;
            }),
          );
          await refresh();
          closeDialog();
          return null;
        }}
      />,
    );

  const remove = (node: TreeNode) =>
    setDialog(
      <ConfirmDialog
        title={`Delete ${node.kind}`}
        message={
          node.kind === "folder"
            ? `"${node.name}" and everything inside it will be permanently deleted.`
            : `"${node.name}" will be permanently deleted.`
        }
        confirmLabel="Delete"
        danger
        onClose={closeDialog}
        onConfirm={async () => {
          const err = await guarded(() => api.deleteItem(node.path));
          if (err) return err;
          // Open tabs for deleted files become unsaved drafts.
          setTabs((ts) =>
            ts.map((t) =>
              t.path && (t.path === node.path || t.path.startsWith(node.path + "/"))
                ? { ...t, path: null, saved: "" }
                : t,
            ),
          );
          await refresh();
          closeDialog();
          return null;
        }}
      />,
    );

  const save = async () => {
    const tab = active;
    if (!tab) return;
    if (tab.path) {
      const err = await guarded(() => api.writeRequest(tab.path!, toFile(displayName(tab.path!), tab.draft)));
      if (err) return setStorageError(err);
      patchTab(tab.id, { saved: snapshot(tab.draft) });
      refresh();
      return;
    }
    const folders = flattenFolders(tree);
    setDialog(
      <NameDialog
        title="Save request"
        confirmLabel="Save"
        initial={tab.draft.url.trim() ? "" : "New request"}
        folders={folders.length ? folders : undefined}
        label={folders.length ? "Request name" : `Request name (saved in "${DEFAULT_COLLECTION}")`}
        onClose={closeDialog}
        onSubmit={async (name, folder) => {
          const n = sanitizeName(name);
          if (!n) return "Invalid name";
          const target = folders.length ? folder : DEFAULT_COLLECTION;
          const path = requestPath(target, n);
          if (requestPaths(tree).has(path)) return "A request with that name already exists";
          const err = await guarded(async () => {
            if (!folders.length) await api.createFolder(DEFAULT_COLLECTION).catch(() => undefined);
            await api.writeRequest(path, toFile(n, tab.draft));
          });
          if (err) return err;
          patchTab(tab.id, { path, saved: snapshot(tab.draft) });
          await refresh();
          closeDialog();
          return null;
        }}
      />,
    );
  };

  const editScripts = async (node: TreeNode) => {
    try {
      const initial = await folderScriptsApi.read(node.path);
      setDialog(
        <FolderScriptsDialog
          title={`Scripts for ${node.path}`}
          initial={initial}
          onClose={closeDialog}
          onSave={async (scripts) => {
            const err = await guarded(() => folderScriptsApi.write(node.path, scripts));
            if (!err) closeDialog();
            return err;
          }}
        />,
      );
    } catch (e) {
      setStorageError(errText(e));
    }
  };

  // ---- Import / export -----------------------------------------------------

  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const showInfo = (title: string, message: string) =>
    setDialog(<InfoDialog title={title} message={message} onClose={closeDialog} />);

  /** Imports whatever the text is (cURL, collection or environment). Returns an error message, or null on success. */
  const runImport = async (text: string): Promise<string | null> => {
    const kind = detectImportKind(text);
    try {
      if (kind === "curl") {
        const tab = makeTab(parseCurl(text));
        tab.saved = ""; // not saved anywhere yet
        addTab(tab);
        setSub("params");
        closeDialog();
      } else if (kind === "curlio-env" || kind === "postman-env") {
        const r = await importEnvironmentText(text);
        await refreshEnvs();
        showInfo(
          "Environment imported",
          `"${r.name}": ${plural(r.variables, "variable")}. Select it in the top bar to use it.` +
            (r.notes.length ? `\n\n${r.notes.join("\n")}` : ""),
        );
      } else if (kind === "curlio" || kind === "postman") {
        const r = await importCollectionText(text);
        await refresh();
        showInfo(
          "Collection imported",
          `"${r.name}": ${plural(r.requests, "request")}, ${plural(r.folders, "folder")}.` +
            (r.notes.length ? `\n\n${r.notes.join("\n")}` : ""),
        );
      } else {
        return "Format not recognised. Supported: Curlio or Postman (v2.1) collection or environment, cURL command.";
      }
      return null;
    } catch (e) {
      return errText(e);
    }
  };

  const openImport = () => {
    setView("requests");
    setDialog(
      <ImportDialog
        onClose={closeDialog}
        pickFile={async () => {
          const path = await openFileDialog({ multiple: false, filters: [{ name: "JSON", extensions: ["json"] }] });
          if (typeof path !== "string") return null;
          const text = await invoke<string>("read_import_file", { path });
          return { name: path.split(/[\\/]/).pop() ?? path, text };
        }}
        onSubmit={runImport}
      />,
    );
  };

  /** Pasting a cURL command into the URL box fills in the whole request. */
  const onUrlPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text");
    if (!active || !looksLikeCurl(text)) return;
    e.preventDefault();
    try {
      patchTab(active.id, { draft: parseCurl(text) });
      setStorageError(null);
    } catch (err) {
      setStorageError(errText(err));
    }
  };

  const exportCollection = async (node: TreeNode) => {
    try {
      const file = await exportCollectionFile(node);
      setStorageError(null);
      if (file) showInfo("Collection exported", `Saved to ${file}. Share this file; others can load it with Import in Curlio.`);
    } catch (e) {
      setStorageError(`Export failed: ${errText(e)}`);
    }
  };

  const [copied, setCopied] = useState(false);
  const copyCurl = async () => {
    try {
      await navigator.clipboard.writeText(toCurl(draft));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch (e) {
      setStorageError(errText(e));
    }
  };

  // ---- Variables -----------------------------------------------------------

  /** Reads the variables a request in this collection would be sent with. */
  const loadVars = async (collection: string | undefined): Promise<VarMap> => {
    const [g, c, e] = await Promise.all([
      envApi.read("global"),
      collection ? envApi.read("collection", collection) : null,
      activeEnv ? envApi.read("environment", activeEnv) : null,
    ]);
    return mergeVars(g, c, e);
  };

  // For editor suggestions. `view` is a dependency so edits made in Environments are picked up.
  const [editorVars, setEditorVars] = useState<VarMap>({});
  const activeCollection = active?.path?.split("/")[0];
  useEffect(() => {
    let stale = false;
    loadVars(activeCollection)
      .then((v) => !stale && setEditorVars(v))
      .catch((e) => !stale && setStorageError(errText(e)));
    return () => {
      stale = true;
    };
  }, [activeCollection, activeEnv, view, varsRevision]);

  // ---- Console -------------------------------------------------------------

  const addToConsole = (source: string, entries: DistributiveOmit<ConsoleEntry, "source">[]) =>
    entries.length && setConsoleLog((l) => [...l, ...entries.map((e) => ({ ...e, source }))].slice(-500));
  const logRequest = (source: string, request: ReturnType<typeof requestLog>) =>
    addToConsole(source, [{ level: request.level, request }]);

  // ---- Scripts -------------------------------------------------------------

  /** Runs a script, saves its variable changes and shows its output. Returns an error message, or null. */
  const execute = async (
    tabId: number,
    source: string,
    script: string,
    /** The request's collection folder; undefined for an unsaved request. */
    collection: string | undefined,
    response?: ScriptResponse,
  ): Promise<string | null> => {
    if (!script.trim()) return null;
    try {
      const stores: Record<VarStore, [VarScope, string] | null> = {
        environment: activeEnv ? ["environment", activeEnv] : null,
        globals: ["global", ""],
        collectionVariables: collection ? ["collection", collection] : null,
      };
      const read = async (at: [VarScope, string] | null) =>
        at ? mergeVars(await envApi.read(...at)) : null;
      const { changes, logs, tests, error } = await runScript({
        script,
        environment: await read(stores.environment),
        globals: (await read(stores.globals)) ?? {},
        collectionVariables: await read(stores.collectionVariables),
        response,
      });
      addToConsole(source, error ? [...logs, errorLine(error)] : logs);
      if (tests.length) patchTab(tabId, (t) => ({ tests: [...t.tests, ...tests] }));
      for (const name of Object.keys(stores) as VarStore[]) {
        const at = stores[name];
        if (!at || !Object.keys(changes[name] ?? {}).length) continue;
        // Read again right before writing, so edits saved while the script ran are kept.
        await envApi.write(...at, applyChanges(await envApi.read(...at), changes[name]));
        setVarsRevision((n) => n + 1);
      }
      return error;
    } catch (e) {
      addToConsole(source, [errorLine(errText(e))]);
      return errText(e);
    }
  };

  /** The scripts that apply to a request, in run order: collection, folders, then its own. */
  const scriptChain = async (path: string | null, own: Scripts) => {
    const folders = path ? parentFolders(path) : [];
    const inherited = await Promise.all(
      folders.map(async (f) => ({ name: f, scripts: await folderScriptsApi.read(f) })),
    );
    return [...inherited, { name: "", scripts: own }];
  };

  // ---- Sending -------------------------------------------------------------

  const send = async () => {
    if (!active || !draft.url.trim()) return;
    const id = active.id;
    patchTab(id, { loading: true, error: null, scriptError: null, tests: [] });
    const title = tabTitle(active);
    const collection = active.path?.split("/")[0];
    // Pre-request scripts run first, so variables they set are used by this request.
    let chain: Awaited<ReturnType<typeof scriptChain>>;
    try {
      chain = await scriptChain(active.path, draft.scripts);
    } catch (e) {
      patchTab(id, { loading: false, response: null, error: errText(e) });
      return;
    }
    for (const { name, scripts } of chain) {
      const label = name ? `${name} · pre-request` : `${title} · pre-request`;
      const failed = await execute(id, label, scripts.pre, collection);
      if (failed) {
        const where = name ? ` of "${name}"` : "";
        patchTab(id, { loading: false, response: null, error: `Pre-request script${where} failed, request not sent. ${failed}` });
        return;
      }
    }
    // `d` keeps the {{placeholders}} (it is what gets saved and recorded in history);
    // `sent` is the same request with variables filled in, used only for the network call.
    let d = draft;
    let vars: VarMap = {};
    try {
      vars = await loadVars(active.path?.split("/")[0]);
    } catch (e) {
      patchTab(id, { loading: false, response: null, error: `Cannot load variables: ${errText(e)}` });
      return;
    }
    // A variable in the URL with no value can never produce a valid request: say which one.
    const missing = unresolved(d.url, vars);
    if (missing.length) {
      const names = missing.map((n) => `{{${n}}}`).join(", ");
      const hint = activeEnv ? "" : " No environment is selected.";
      patchTab(id, {
        loading: false,
        response: null,
        error: `Variable not set: ${names}.${hint} Define it in Environments (or the collection's variables).`,
      });
      return;
    }
    // OAuth 2.0: fetch a token first when there is none or it has expired.
    if (d.auth.type === "oauth2" && (!d.auth.accessToken || tokenExpired(d.auth))) {
      const resolvedAuth = resolveDraft(d, vars).auth;
      const problem = oauthProblem(resolvedAuth);
      if (problem) {
        patchTab(id, { loading: false, response: null, error: `OAuth 2.0: ${problem}` });
        return;
      }
      try {
        const { accessToken, tokenType, expiresAt } = await fetchOAuthToken(resolvedAuth);
        const token = { accessToken, tokenType, expiresAt };
        d = { ...d, auth: { ...d.auth, ...token } };
        patchTab(id, (t) => ({ draft: { ...t.draft, auth: { ...t.draft.auth, ...token } } }));
      } catch (e) {
        patchTab(id, { loading: false, response: null, error: `OAuth 2.0 token request failed: ${errText(e)}` });
        return;
      }
    }
    const req = buildRequest(resolveDraft(d, vars));
    const record = (res: SendResponse | null) =>
      historyApi
        .add({
          id: Date.now() * 1000 + Math.floor(Math.random() * 1000),
          at: Date.now(),
          method: req.method,
          // Recorded with placeholders, so resolved variable values never reach the history file.
          url: buildRequest(d).url,
          status: res?.status ?? null,
          time_ms: res?.time_ms ?? null,
          size_bytes: res?.size_bytes ?? null,
          request: toFile("", d), // secrets are stripped by toFile
        })
        .then(refreshHistory)
        .catch((e) => setStorageError(errText(e)));
    try {
      const res = await invoke<SendResponse>("send_request", { req });
      patchTab(id, { response: res });
      void record(res);
      logRequest(title, requestLog(d, res));
      // Every level's tests run, even after one of them fails.
      const failures: string[] = [];
      for (const { name, scripts } of chain) {
        const label = name ? `${name} · tests` : `${title} · tests`;
        const failed = await execute(id, label, scripts.test, collection, res);
        if (failed) failures.push(name ? `${name}: ${failed}` : failed);
      }
      if (failures.length) patchTab(id, { scriptError: failures.join("\n") });
    } catch (e) {
      patchTab(id, { response: null, error: String(e) });
      void record(null);
      logRequest(title, requestLog(d, { error: String(e) }));
    } finally {
      patchTab(id, { loading: false });
    }
  };

  // Keyboard shortcuts. The ref keeps the handler pointing at the latest closures.
  const cycleTab = (dir: 1 | -1) => {
    if (tabs.length < 2) return;
    const i = tabs.findIndex((t) => t.id === active?.id);
    setActiveId(tabs[(i + dir + tabs.length) % tabs.length].id);
  };
  const focusUrl = () => {
    setView("requests");
    setTimeout(() => document.querySelector<HTMLInputElement>("input.url")?.select(), 0);
  };
  const showShortcuts = () => setDialog(<ShortcutsDialog onClose={closeDialog} />);
  const views = ["requests", "environments", "runner"] as const;
  const makeShortcuts = () => ({
    save,
    send,
    newTab,
    closeActive: () => active && closeTab(active.id),
    nextTab: () => cycleTab(1),
    prevTab: () => cycleTab(-1),
    focusUrl,
    showShortcuts,
    toggleConsole: () => setConsoleOpen((o) => !o),
    gotoView: (i: number) => setView(views[i]),
  });
  const shortcuts = useRef(makeShortcuts());
  shortcuts.current = makeShortcuts();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      const run = (fn: () => unknown) => {
        e.preventDefault();
        void fn();
      };
      const sc = shortcuts.current;
      if (k === "s") run(sc.save);
      else if (k === "n") run(sc.newTab);
      else if (k === "w") run(sc.closeActive);
      else if (e.key === "Enter") run(sc.send);
      else if (k === "l") run(sc.focusUrl);
      else if (e.key === "Tab") run(e.shiftKey ? sc.prevTab : sc.nextTab);
      else if (e.key === "/") run(sc.showShortcuts);
      else if (e.key === "`") run(sc.toggleConsole);
      else if (e.key >= "1" && e.key <= "3") run(() => sc.gotoView(Number(e.key) - 1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const counts: Partial<Record<Tab, number>> = {
    params: filled(draft.params),
    headers: filled(draft.headers),
    body: draft.body.type === "none" ? 0 : 1,
    auth: draft.auth.type === "none" ? 0 : 1,
    pre: draft.scripts.pre.trim() ? 1 : 0,
    tests: draft.scripts.test.trim() ? 1 : 0,
  };

  return (
    <div className="shell">
      <TopBar
        theme={theme}
        onShortcuts={showShortcuts}
        onToggleTheme={() => setTheme(THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length])}
        environments={envNames}
        activeEnv={activeEnv}
        onSelectEnv={selectEnv}
        view={view}
        onChangeView={setView}
        runnerCount={bucket.length}
        onImport={openImport}
      />
      <EnvironmentsView
        environments={envNames}
        collections={tree.filter((n) => n.kind === "folder").map((n) => n.name)}
        activeEnv={activeEnv}
        visible={view === "environments"}
        revision={varsRevision}
        onChanged={() => void refreshEnvs()}
      />
      <RunnerView
        tree={tree}
        activeEnv={activeEnv}
        visible={view === "runner"}
        bucket={bucket}
        onBucket={setBucket}
        onScript={({ source, logs, error }) => addToConsole(source, error ? [...logs, errorLine(error)] : logs)}
        onVarsChanged={() => setVarsRevision((n) => n + 1)}
      />
      <div className="workspace" style={view === "requests" ? undefined : { display: "none" }}>
        <Sidebar
          tree={tree}
          history={history}
          onOpenHistory={openFromHistory}
          onDeleteHistory={deleteHistory}
          onClearHistory={clearHistory}
          activePath={active?.path ?? null}
          workspace={workspace}
          onOpen={openRequest}
          onNewCollection={newCollection}
          onNewFolder={newFolder}
          onNewRequest={newRequest}
          onRename={rename}
          onDelete={remove}
          onExport={exportCollection}
          onScripts={editScripts}
          onAddToRunner={(node) => setBucket((items) => [...items, ...bucketItems(node)])}
        />
        <main className="main">
          <div className="req-tabs">
            {tabs.map((t) => (
              <div
                key={t.id}
                className={`req-tab${t.id === active?.id ? " active" : ""}`}
                role="button"
                tabIndex={0}
                onClick={() => setActiveId(t.id)}
                onKeyDown={(e) => e.key === "Enter" && setActiveId(t.id)}
                onAuxClick={(e) => e.button === 1 && closeTab(t.id)}
              >
                <MethodBadge method={t.draft.method} />
                <span className="req-tab-name">{tabTitle(t)}</span>
                {isDirty(t) && <span className="dirty-dot" title="Unsaved changes" />}
                <button
                  className="icon-btn small-btn"
                  title="Close tab"
                  aria-label="Close tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    closeTab(t.id);
                  }}
                >
                  <Icon icon={faXmark} />
                </button>
              </div>
            ))}
            <button className="icon-btn" title="New request" aria-label="New request" onClick={newTab}>
              <Icon icon={faPlus} />
            </button>
          </div>

          {active ? (
            <>
              <div className="request-bar">
                <select
                  className={`method-select m-${draft.method.toLowerCase()}`}
                  value={draft.method}
                  aria-label="HTTP method"
                  onChange={(e) => set("method", e.target.value)}
                >
                  {METHODS.map((m) => (
                    <option key={m}>{m}</option>
                  ))}
                </select>
                <input
                  className="url"
                  placeholder="Enter URL or paste cURL  e.g. {{base_url}}/pets"
                  value={draft.url}
                  spellCheck={false}
                  onChange={(e) => setUrl(e.target.value)}
                  onPaste={onUrlPaste}
                  onKeyDown={(e) => e.key === "Enter" && send()}
                />
                <button className="primary" onClick={send} disabled={active.loading}>
                  <Icon icon={active.loading ? faSpinner : faPaperPlane} className={active.loading ? "spin" : undefined} />
                  {active.loading ? "Sending…" : "Send"}
                </button>
                <button className="secondary" onClick={copyCurl} title="Copy as cURL (secret values are left out)">
                  <Icon icon={copied ? faCheck : faCopy} />
                  {copied ? "Copied" : "cURL"}
                </button>
                <button className="secondary" onClick={save} title="Save (Ctrl+S)" disabled={!isDirty(active) && !!active.path}>
                  <Icon icon={faFloppyDisk} />
                  Save
                </button>
              </div>

              <div className="subtabs">
                {TABS.map((t) => (
                  <button key={t.id} className={t.id === sub ? "active" : ""} onClick={() => setSub(t.id)}>
                    {t.label}
                    {counts[t.id] ? <span className="count">{counts[t.id]}</span> : null}
                  </button>
                ))}
              </div>

              <section className="editor">
                {sub === "params" && (
                  <>
                    <div className="section-title">Query params</div>
                    <KeyValueEditor rows={draft.params} onChange={setParams} />
                  </>
                )}
                {sub === "headers" && (
                  <>
                    <div className="section-title">Headers</div>
                    <KeyValueEditor rows={draft.headers} onChange={(r) => set("headers", r)} />
                  </>
                )}
                {sub === "auth" && (
                  <>
                    <AuthEditor auth={draft.auth} onChange={(a) => set("auth", a)} />
                    {draft.auth.type !== "none" && (
                      <p className="muted small">
                        Secret values (token, password, API key value, client secret, access token) are not written to
                        disk when you save. Use a variable such as {"{{token}}"} and set its value
                        in Environments.
                      </p>
                    )}
                  </>
                )}
                {sub === "body" && <BodyEditor key={active.id} vars={editorVars} body={draft.body} onChange={(b) => set("body", b)} />}
                {sub === "pre" && (
                  <ScriptEditor
                    key={`pre-${active.id}`}
                    kind="pre"
                    value={draft.scripts.pre}
                    onChange={(pre) => set("scripts", { ...draft.scripts, pre })}
                  />
                )}
                {sub === "tests" && (
                  <ScriptEditor
                    key={`test-${active.id}`}
                    kind="test"
                    value={draft.scripts.test}
                    onChange={(test) => set("scripts", { ...draft.scripts, test })}
                  />
                )}
              </section>

              {active.scriptError && (
                <div className="script-error" role="alert">
                  <strong>Post-response script failed.</strong> {active.scriptError}
                </div>
              )}

              <ResponseViewer key={active.id} response={active.response} error={active.error} loading={active.loading} tests={active.tests} />
            </>
          ) : (
            <EmptyState
              recent={history.slice(0, 4)}
              onNewRequest={newTab}
              onNewCollection={newCollection}
              onOpenHistory={openFromHistory}
            />
          )}
        </main>
      </div>
      <div>
        {consoleOpen && (
          <ConsolePanel entries={consoleLog} onClear={() => setConsoleLog([])} onClose={() => setConsoleOpen(false)} />
        )}
        <footer className="statusbar">
          <button className="console-toggle" aria-expanded={consoleOpen} onClick={() => setConsoleOpen((o) => !o)}>
            Console
            {consoleLog.length > 0 && <span className="count">{consoleLog.length}</span>}
          </button>
          {storageError && <span className="error-text">{storageError}</span>}
          <span className="spacer" />
          <span>Offline · no telemetry</span>
        </footer>
      </div>
      {dialog}
    </div>
  );
}
