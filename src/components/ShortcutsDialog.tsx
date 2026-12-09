import { Shell } from "./Dialog";

const MOD = /Mac|iPhone|iPad/.test(navigator.platform) ? "Cmd" : "Ctrl";

const SHORTCUTS: [string, string][] = [
  ["Send request", "Enter"],
  ["Save request", "S"],
  ["New request tab", "N"],
  ["Close tab", "W"],
  ["Next / previous tab", "Tab / Shift+Tab"],
  ["Focus URL bar", "L"],
  ["Requests / Environments / Runner", "1 / 2 / 3"],
  ["Toggle console", "`"],
  ["Show this list", "/"],
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Shell title="Keyboard shortcuts" confirmLabel="OK" hideCancel error={null} busy={false} onConfirm={onClose} onClose={onClose}>
      <table className="shortcuts">
        <tbody>
          {SHORTCUTS.map(([label, keys]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>
                <kbd>{MOD}+{keys}</kbd>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}
