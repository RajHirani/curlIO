import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";

/**
 * A Font Awesome Free icon (CC BY 4.0, https://fontawesome.com/license/free) as inline SVG.
 * It takes the text color and size. Import icons by name so only those used are bundled.
 */
export function Icon({ icon, className }: { icon: IconDefinition; className?: string }) {
  const [width, height, , , path] = icon.icon;
  return (
    <svg className={className ? `icon ${className}` : "icon"} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path fill="currentColor" d={Array.isArray(path) ? path.join(" ") : path} />
    </svg>
  );
}
