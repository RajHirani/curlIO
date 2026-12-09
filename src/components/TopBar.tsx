import { faFileImport, faMoon, faPaperPlane, faPlay, faSliders, faSun } from "@fortawesome/free-solid-svg-icons";
import { Icon } from "./Icon";
import logo from "../../docs/logo.svg";

interface Props {
  theme: "light" | "dark";
  onToggleTheme: () => void;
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

export function TopBar({ theme, onToggleTheme, environments, activeEnv, onSelectEnv, view, onChangeView, onImport, runnerCount }: Props) {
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
        <button className="icon-btn" onClick={onToggleTheme} title="Toggle theme" aria-label="Toggle theme">
          <Icon icon={theme === "dark" ? faSun : faMoon} />
        </button>
      </div>
    </header>
  );
}
