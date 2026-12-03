import { computed, onMounted, onUnmounted, ref, watch } from "vue";

export type SchemePreference = "auto" | "light" | "dark";
export type ThemePaletteId = "nothing" | "monica" | "ocean" | "forest" | "sakura" | "amber";
export type ThemeVariant = "monochrome" | "expressive";

export type ThemePalette = {
  id: ThemePaletteId;
  color: string;
  darkColor: string;
  accent: string;
  light: Record<string, string>;
  dark: Record<string, string>;
};

export const palettes: ThemePalette[] = [
  palette("nothing", "#1a1a1a", "#ffffff", "#d71921", ["#f4f4f1", "#ffffff", "#e9e9e4", "#e3e3dd"], ["#090909", "#141414", "#1f1f1f", "#2b2b2b"]),
  palette("monica", "#0b6f69", "#7be2d4", "#f5c84c", ["#eff6f3", "#ffffff", "#dfece7", "#c3e8de"], ["#0d1413", "#16201e", "#1f2e2b", "#23423d"]),
  palette("ocean", "#1565a8", "#9ecaff", "#24c6dc", ["#f0f6fc", "#ffffff", "#dfe9f5", "#c8e0fa"], ["#0c131a", "#141f29", "#1d2d3c", "#21405a"]),
  palette("forest", "#2b6a3c", "#a8d9aa", "#b6d86f", ["#f1f6ec", "#ffffff", "#e2ecdc", "#cde6c4"], ["#0f150e", "#172116", "#202e20", "#2a402a"]),
  palette("sakura", "#9a3d5d", "#ffb0c8", "#f2b6c8", ["#fbf3f6", "#fffbfd", "#efe2e7", "#ffd8e4"], ["#191014", "#26171e", "#36202a", "#522b3a"]),
  palette("amber", "#7b5800", "#ffd96e", "#ffd35a", ["#faf5e8", "#fffdfa", "#ede3cb", "#f4dfa4"], ["#161209", "#221b0e", "#312714", "#4a3917"])
];

const schemeKey = "monica.scheme";
const paletteKey = "monica.palette";
const media = window.matchMedia("(prefers-color-scheme: dark)");

export const schemePreference = ref<SchemePreference>(readScheme());
export const paletteId = ref<ThemePaletteId>(readPalette());
export const prefersDark = ref(media.matches);

export const activePalette = computed(() => palettes.find((item) => item.id === paletteId.value) ?? palettes[0]);
export const activeScheme = computed(() => (schemePreference.value === "auto" ? (prefersDark.value ? "dark" : "light") : schemePreference.value));
export const themeColor = computed(() => activePalette.value.color);
export const themeVariant = computed<ThemeVariant>(() => (paletteId.value === "nothing" ? "monochrome" : "expressive"));

export function setScheme(value: SchemePreference) {
  schemePreference.value = value;
}

export function setPalette(value: ThemePaletteId) {
  paletteId.value = value;
}

export function useThemePreferences() {
  let dispose: (() => void) | undefined;
  onMounted(() => {
    dispose = initializeThemePreferences();
  });
  onUnmounted(() => dispose?.());
}

/** Also used by standalone extension windows, without a Vue component lifecycle. */
export function initializeThemePreferences(): () => void {
  schemePreference.value = readScheme();
  paletteId.value = readPalette();
  prefersDark.value = media.matches;
  applyTheme();
  media.addEventListener("change", updatePreferredScheme);
  window.addEventListener("storage", synchronizeTheme);
  return () => {
    media.removeEventListener("change", updatePreferredScheme);
    window.removeEventListener("storage", synchronizeTheme);
  };
}

function synchronizeTheme(event: StorageEvent) {
  if (event.storageArea !== localStorage || event.key !== null && event.key !== schemeKey && event.key !== paletteKey) return;
  schemePreference.value = readScheme();
  paletteId.value = readPalette();
}

watch([schemePreference, paletteId, activeScheme], applyTheme);
watch(schemePreference, (value) => {
  try { localStorage.setItem(schemeKey, value); } catch { /* Preference stays usable in memory. */ }
});
watch(paletteId, (value) => {
  try { localStorage.setItem(paletteKey, value); } catch { /* Preference stays usable in memory. */ }
});

function applyTheme() {
  const root = document.documentElement;
  const colors = activePalette.value[activeScheme.value];
  root.dataset.theme = activeScheme.value;
  root.dataset.palette = paletteId.value;
  root.style.setProperty("--app-bg", colors["bg"]);
  root.style.setProperty("--app-surface", colors["surface"]);
  root.style.setProperty("--app-surface-high", colors["surfaceHigh"]);
  root.style.setProperty("--app-selected", colors["selected"]);
  root.style.setProperty("--app-primary", activeScheme.value === "dark" ? activePalette.value.darkColor : activePalette.value.color);
  root.style.setProperty("--app-accent", activePalette.value.accent);
}

function updatePreferredScheme(event: MediaQueryListEvent) {
  prefersDark.value = event.matches;
}

function readScheme(): SchemePreference {
  try {
    const value = localStorage.getItem(schemeKey);
    if (value === "auto" || value === "light" || value === "dark") return value;
  } catch { /* Fall back to the default scheme. */ }
  return "auto";
}

function readPalette(): ThemePaletteId {
  try {
    const value = localStorage.getItem(paletteKey);
    if (palettes.some((item) => item.id === value)) return value as ThemePaletteId;
  } catch { /* Fall back to the default palette. */ }
  return "monica";
}

function palette(id: ThemePaletteId, color: string, darkColor: string, accent: string, light: string[], dark: string[]): ThemePalette {
  return {
    id,
    color,
    darkColor,
    accent,
    light: colorSet(light),
    dark: colorSet(dark)
  };
}

function colorSet(values: string[]) {
  return {
    bg: values[0],
    surface: values[1],
    surfaceHigh: values[2],
    selected: values[3]
  };
}
