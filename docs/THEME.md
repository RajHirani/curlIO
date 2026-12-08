# Curlio Theme (Google Material palette)

Source of truth for all UI colors. Implement as CSS variables / Tailwind tokens. Support light and dark.

## Brand
| Role | Material color | Hex |
|---|---|---|
| Primary | Blue 700 | #1976D2 |
| Primary light | Blue 400 | #42A5F5 |
| Primary dark | Blue 900 | #0D47A1 |
| Accent / secondary | Teal 500 | #009688 |
| Highlight (logo dot, focus accents) | Amber 600 | #FFB300 |

## Status
| Role | Material color | Hex |
|---|---|---|
| Success (2xx, test pass) | Green 600 | #43A047 |
| Redirect (3xx) | Blue 600 | #1E88E5 |
| Warning (4xx) | Orange 600 | #FB8C00 |
| Error (5xx, test fail) | Red 600 | #E53935 |

## HTTP method badges
GET Green 600 #43A047 · POST Orange 600 #FB8C00 · PUT Blue 600 #1E88E5 · PATCH Purple 500 #9C27B0 · DELETE Red 600 #E53935 · HEAD/OPTIONS Grey 600 #757575

## Light theme
| Token | Hex |
|---|---|
| background | #FAFAFA (Grey 50) |
| surface | #FFFFFF |
| surface-variant (sidebar, panels) | #F5F5F5 (Grey 100) |
| border | #E0E0E0 (Grey 300) |
| text | #212121 (Grey 900) |
| text-muted | #616161 (Grey 700) |

## Dark theme
| Token | Hex |
|---|---|
| background | #121212 |
| surface | #1E1E1E |
| surface-variant (sidebar, panels) | #2A2A2A |
| border | #424242 (Grey 800) |
| text | #EEEEEE (Grey 200) |
| text-muted | #BDBDBD (Grey 400) |
| primary (dark mode) | Blue 300 #64B5F6 |

## Rules
- Primary for main actions (Send, Run), accent for secondary highlights, never more than one primary button per view.
- Status colors only for status meaning.
- Keep text contrast at WCAG AA or better.
- Typography: Roboto (UI), Roboto Mono (code/response bodies). Bundle fonts locally, no CDN.
- Corner radius 8px, 4px grid spacing.
