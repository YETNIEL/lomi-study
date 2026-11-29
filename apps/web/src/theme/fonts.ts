/**
 * Design tokens — font stacks.
 *
 * The UI default is a system sans stack. "Times New Roman" and "Cambria
 * Math" are SELECTABLE stacks, not web fonts: they are Windows system fonts
 * and are only used when the viewer's machine has them installed (via the
 * fallback chain). They are never claimed as bundled web fonts.
 * Certificate display fonts (Cinzel / Cormorant Garamond / Playfair Display
 * / Public Sans) load from Google Fonts with font-display: swap (see
 * index.html); Noto Sans Ethiopic is self-hosted (see src/index.css).
 */

export const FONT_STACKS = {
  sans: '"Public Sans", system-ui, -apple-system, "Segoe UI", "Noto Sans Ethiopic", sans-serif',
  serif: '"Cormorant Garamond", Georgia, "Times New Roman", serif',
  display: '"Cinzel", "Playfair Display", Georgia, serif',
  /** Windows system font — used only if installed on the viewer's machine. */
  times: '"Times New Roman", Times, Georgia, serif',
  /** Windows system font (math) — used only if installed on the viewer's machine. */
  cambriaMath: '"Cambria Math", "Times New Roman", Georgia, serif',
  ethiopic: '"Noto Sans Ethiopic", "Public Sans", system-ui, sans-serif',
} as const;

export type FontStackKey = keyof typeof FONT_STACKS;
