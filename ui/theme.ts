//! 通过 nsh 主题令牌统一开发宿主、单文件入口和系统深浅色。
import { setTheme } from "nsh";

export function applyTheme(): void {
  setTheme({ cssVars: {
    light: {
      background: "#f5f7fb", card: "#ffffff", foreground: "#182236", "card-foreground": "#182236",
      sidebar: "#ffffff", border: "#e1e6ef", input: "#cbd4e2", muted: "#edf1f7",
      "muted-foreground": "#58677e", primary: "#315bdb", "primary-foreground": "#ffffff",
      accent: "#eef2fa", "sidebar-accent": "#e9efff", ring: "#315bdb", "chart-2": "#119669",
      destructive: "#bc3540",
    },
    dark: {
      background: "#10141d", card: "#191f2b", foreground: "#eef2fa", "card-foreground": "#eef2fa",
      sidebar: "#151a24", border: "#2d3647", input: "#495872", muted: "#252f40",
      "muted-foreground": "#a7b5cc", primary: "#91afff", "primary-foreground": "#101d40",
      accent: "#273143", "sidebar-accent": "#213358", ring: "#91afff", "chart-2": "#48d6a3",
      destructive: "#ff919b",
    },
  }});
}
