//! 布局、图标和跨页面的控件样式。颜色统一引用系统明暗主题的令牌。
import { Image, Text, View, token } from "nsh";
import type { JSX } from "nsh";

export const BUTTON = "h-8 flex-row gap-2 items-center justify-center rounded-lg px-3 bg-card border border-input hover:bg-accent active:bg-muted";
export const PRIMARY = "h-8 flex-row gap-2 items-center justify-center rounded-lg px-3 bg-primary hover:opacity-90 active:opacity-80";
export const LABEL = "text-xs font-medium text-foreground";
export const SUBTLE = "text-xs text-muted-foreground";
export const PANEL = "rounded-xl border border-border bg-card";

// 统一使用 24 × 24 的线性图标。颜色由侧栏选中态和当前主题决定。
const paths = {
  curve: "M3 19h3c7 0 5-14 12-14h3 M3 4v15h18",
  mode: "M3 7h4m4 0h10M3 17h10m4 0h4M7 4h4v6H7zM13 14h4v6h-4z",
  apps: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
  stats: "M4 20V10m8 10V4m8 16v-7",
  logs: "M6 3h9l4 4v14H5V3h1M9 9h3m-3 4h6m-6 4h5",
  about: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 16v-5m0-3v-.2",
  reset: "M3 4v6h6M4 10a8 8 0 1 1 1 7",
  add: "M5 12h14M12 5v14",
  next: "M9 6l6 6-6 6",
  pulse: "M2 12h5l3-8 4 16 3-8h5",
  download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
  shield: "M12 3l8 3v5q0 6-8 10-8-4-8-10V6zM9 12l2 2 4-4",
  check: "M4 12l5 5L20 6",
};
export type IconName = keyof typeof paths;
function iconUri(name: IconName, tone: "primary" | "muted-foreground" | "primary-foreground"): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="${token(tone).slice(0, 7)}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[name]}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
export function Icon(props: { name: IconName; active?: boolean; inverse?: boolean; small?: boolean }): JSX.Element {
  return <Image class={props.small ? "size-4" : "size-5"} src={iconUri(props.name, props.inverse ? "primary-foreground" : props.active ? "primary" : "muted-foreground")} />;
}

export function Heading(props: { title: string; hint: string; right?: JSX.Element }): JSX.Element {
  return (
    <View class="flex-row items-center gap-4">
      <View class="flex-1 gap-1">
        <Text class="text-2xl font-semibold text-foreground">{props.title}</Text>
        <Text class={SUBTLE}>{props.hint}</Text>
      </View>
      {props.right}
    </View>
  );
}

export function Card(props: { title: string; hint?: string; right?: JSX.Element; children?: JSX.Element }): JSX.Element {
  return (
    <View class={`${PANEL} gap-4 p-5`}>
      <View class="flex-row items-center gap-3">
        <View class="flex-1 gap-1">
          <Text class="text-base font-semibold text-foreground">{props.title}</Text>
          {props.hint ? <Text class={SUBTLE}>{props.hint}</Text> : null}
        </View>
        {props.right}
      </View>
      {props.children}
    </View>
  );
}

export function Row(props: { label: string; hint?: string; children: JSX.Element }): JSX.Element {
  return (
    <View class="flex-row items-center gap-3">
      <View class="flex-1 gap-1">
        <Text class="text-sm font-medium text-foreground">{props.label}</Text>
        {props.hint ? <Text class={SUBTLE}>{props.hint}</Text> : null}
      </View>
      {props.children}
    </View>
  );
}

export function Caption(props: { children: string }): JSX.Element {
  return <Text class={SUBTLE}>{props.children}</Text>;
}

export function Metric(props: { label: string; value: string; danger?: boolean }): JSX.Element {
  return (
    <View class="flex-1 gap-1">
      <Text class={SUBTLE}>{props.label}</Text>
      <Text class={props.danger ? "text-base font-semibold text-destructive" : "text-base font-semibold text-foreground"} style={{ numberOfLines: 1 }}>{props.value}</Text>
    </View>
  );
}

export function Value(props: { text: string }): JSX.Element {
  return (
    <View class="w-20 h-8 items-center justify-center rounded-lg bg-sidebar-accent">
      <Text class="text-sm font-semibold text-primary">{props.text}</Text>
    </View>
  );
}
