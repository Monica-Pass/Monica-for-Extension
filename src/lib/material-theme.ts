import { argbFromHex, DynamicScheme, Hct, hexFromArgb, MaterialDynamicColors, themeFromSourceColor, Variant } from "@material/material-color-utilities";
import { onUnmounted, watchEffect } from "vue";
import { activeScheme, themeColor, themeVariant, useThemePreferences } from "./theme";

const material = new MaterialDynamicColors();
const colorRoles = [...material.allColors, material.surfaceVariant(), material.shadow(), material.scrim(), material.surfaceTint()];

/** Keep Monica's shipped palettes independent of the color algorithm used by new components. */
export function useMaterialThemePreferences() {
  useThemePreferences();
  const colors = new CSSStyleSheet();
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, colors];
  watchEffect(() => {
    const seed = argbFromHex(themeColor.value);
    const { primary, secondary, tertiary, neutral, neutralVariant, error } = themeFromSourceColor(seed).palettes;
    const scheme = new DynamicScheme({
      sourceColorHct: Hct.fromInt(seed),
      variant: themeVariant.value === "monochrome" ? Variant.MONOCHROME : Variant.EXPRESSIVE,
      contrastLevel: 0,
      isDark: activeScheme.value === "dark",
      specVersion: "2021",
      primaryPalette: primary,
      secondaryPalette: secondary,
      tertiaryPalette: tertiary,
      neutralPalette: neutral,
      neutralVariantPalette: neutralVariant,
      errorPalette: error
    });
    const tokens = colorRoles.map(role =>
      "--md-sys-color-" + role.name.replace(/_/g, "-").toLowerCase() + ":" + hexFromArgb(role.getArgb(scheme)) + ";"
    ).join("");
    // A document rule overrides the component defaults but leaves Nothing's more specific overrides in place.
    colors.replaceSync("m3e-theme{" + tokens + "--m3e-scrollbar-thumb-color:" + hexFromArgb(neutral.tone(60)) + ";}");
  });
  onUnmounted(() => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== colors);
  });
}
