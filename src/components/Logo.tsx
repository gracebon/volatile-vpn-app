import logoDark from "../assets/brand/logo-dark.webp";
import logoLight from "../assets/brand/logo-light.webp";
import markDark from "../assets/brand/mark-dark.webp";
import markLight from "../assets/brand/mark-light.webp";
import { useTheme } from "./ThemeToggle";

// The brand's files (src/assets/brand/, cut from the brand sheet) come in a version for
// light backgrounds and one for dark. "auto" follows the theme, so only the file in use
// is downloaded; "dark" is for surfaces that are dark in both themes.
type Tone = "auto" | "dark";

/** Width over height of the logo files. */
const LOCKUP_RATIO = 358 / 132;

function useDark(tone: Tone): boolean {
  const theme = useTheme();
  return tone === "dark" || theme === "dark";
}

/** The shield on its own, for icon-sized spots. `lazy`: fetched only once it's shown. */
export function LogoMark({ size = 32, tone = "auto", lazy = false }: { size?: number; tone?: Tone; lazy?: boolean }) {
  const dark = useDark(tone);
  return (
    <span className="logo-mark" aria-hidden="true">
      <img src={dark ? markDark : markLight} alt="" width={size} height={size} decoding="async" loading={lazy ? "lazy" : undefined} />
    </span>
  );
}

/**
 * The logo and the name side by side, as drawn. Where only an icon fits (the tablet rail), the mark
 * shows instead. The mark is hidden everywhere else, so it loads lazily: a hidden lazy image is never fetched.
 */
export function Logo({ height = 40, tone = "auto" }: { height?: number; tone?: Tone }) {
  const dark = useDark(tone);
  return (
    <span className="logo">
      <span className="logo-full">
        <img src={dark ? logoDark : logoLight} alt="Volatile VPN" width={Math.round(height * LOCKUP_RATIO)} height={height} decoding="async" />
      </span>
      <span className="logo-compact">
        <LogoMark size={Math.round(height * 0.95)} tone={tone} lazy />
      </span>
    </span>
  );
}
