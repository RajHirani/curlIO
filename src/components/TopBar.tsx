import { faFileImport, faCircleHalfStroke, faKeyboard, faMoon, faPaperPlane, faPlay, faSliders, faSun } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import logo from "../../docs/logo.svg";

export type ThemePref = "system" | "light" | "dark";
export const THEME_ORDER: ThemePref[] = ["system", "light", "dark"];
const THEME_ICON = { system: faCircleHalfStroke, light: faSun, dark: faMoon };

interface Props {
  theme: ThemePref;
  onToggleTheme: () => void;
  onShortcuts: () => void;
  environments: string[];
  /** Selected environment name, "" for none. */
  activeEnv: string;
  onSelectEnv: (name: string) => void;
  view: "requests" | "environments" | "runner";
  onChangeView: (v: "requests" | "environments" | "runner") => void;
  onImport: () => void;
  /** Requests in the runner bucket. */
  runnerCount: number;
}

export function TopBar({ theme, onToggleTheme, onShortcuts, environments, activeEnv, onSelectEnv, view, onChangeView, onImport, runnerCount }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <img src={logo} width={22} height={22} alt="" />
        <span>Curlio</span>
      </div>
      <nav className="topnav">
        <button className={view === "requests" ? "active" : ""} onClick={() => onChangeView("requests")}>
          <Icon icon={faPaperPlane} />
          Requests
        </button>
        <button className={view === "environments" ? "active" : ""} onClick={() => onChangeView("environments")}>
          <Icon icon={faSliders} />
          Environments
        </button>
        <button className={view === "runner" ? "active" : ""} onClick={() => onChangeView("runner")}>
          <Icon icon={faPlay} />
          Runner{runnerCount > 0 ? ` (${runnerCount})` : ""}
        </button>
        <button onClick={onImport}><Icon icon={faFileImport} />Import</button>
      </nav>
      <div className="topbar-right">
        <select
          className="env-switch"
          value={activeEnv}
          onChange={(e) => onSelectEnv(e.target.value)}
          aria-label="Environment"
        >
          <option value="">No environment</option>
          {environments.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        <button className="icon-btn" onClick={onShortcuts} title="Keyboard shortcuts (Ctrl+/)" aria-label="Keyboard shortcuts">
          <Icon icon={faKeyboard} />
        </button>
        <button className="icon-btn" onClick={onToggleTheme} title={`Theme: ${theme} (click to change)`} aria-label="Change theme">
          <Icon icon={THEME_ICON[theme]} />
        </button>
      </div>
    </header>
  );
}
