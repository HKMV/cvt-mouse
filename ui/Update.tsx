//! 复用设置页的 250ms 快照。只有发现新版或用户确认下载后才在顶部占用空间。

import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button, Progress } from "nsh/base";
import { checkUpdate, downloadUpdate } from "./lib/api";
import type { UpdateState } from "./lib/api";

const current = signal<UpdateState>({ phase: "disabled" });
const deferred = signal(false);
const SECONDARY = "h-7 flex-row items-center justify-center rounded-full border border-border px-3 hover:bg-accent";
const PRIMARY = "h-8 flex-row items-center justify-center rounded-full bg-primary px-4";
const LABEL = "text-xs text-foreground";
const SUBTLE = "text-xs text-muted-foreground";

export function syncUpdate(next: UpdateState): void {
  const previous = current();
  if (previous.phase !== next.phase ||
      (next.phase === "downloading" && previous.phase === "downloading" && previous.received !== next.received) ||
      (next.phase === "failed" && previous.phase === "failed" && previous.error !== next.error) ||
      (next.phase === "available" && previous.phase === "available" && previous.version !== next.version)) {
    current.set(next);
  }
}

function size(bytes: number): string {
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

function notice(state: UpdateState): JSX.Element {
  if (state.phase === "downloading") {
    const { received, total } = state;
    const percent = total ? Math.floor(received * 100 / total) : 0;
    return (
      <View class="flex-col gap-2 border-b border-border bg-card px-4 py-3">
        <View class="flex-row items-center justify-between">
          <Text class="text-sm font-medium text-foreground">
            {!received ? "正在连接下载服务器…" : received === total ? "正在校验更新包…" : `正在下载 v${state.version}`}
          </Text>
          <Text class={SUBTLE}>{total ? `${percent}% · ${size(received)} / ${size(total)}` : received ? `已下载 ${size(received)}` : ""}</Text>
        </View>
        {total ? <Progress value={percent} accessibilityLabel="更新下载进度" trackClass="h-1.5 rounded-full bg-muted" indicatorClass="h-1.5 rounded-full bg-primary" /> : null}
      </View>
    );
  }
  if (state.phase === "installing") {
    return <View class="bg-card px-4 py-3"><Text class={LABEL}>正在安装并重启 CvtMouse…</Text></View>;
  }
  if (deferred() || !(state.phase === "available" || (state.phase === "failed" && state.version))) return null;
  return (
    <View class="flex-row items-center gap-3 border-b border-border bg-card px-4 py-3">
      <View class="flex-1 flex-col gap-1">
        <Text class="text-sm font-semibold text-foreground">
          {state.phase === "failed" ? `更新 v${state.version} 失败` : `发现新版本 v${state.version}`}
        </Text>
        <Text class={state.phase === "failed" ? "text-xs text-destructive" : SUBTLE}>
          {state.phase === "failed" ? state.error : "下载完成后将自动安装并重启，保留当前设置。"}
        </Text>
      </View>
      <Button class={SECONDARY} onPress={() => deferred.set(true)}><Text class={LABEL}>稍后</Text></Button>
      <Button class={PRIMARY} onPress={downloadUpdate}>
        <Text class="text-xs font-medium text-primary-foreground">{state.phase === "failed" ? "重试下载" : "下载更新"}</Text>
      </Button>
    </View>
  );
}

export function UpdateNotice(): JSX.Element {
  return <>{notice(current())}</>;
}

function status(state: UpdateState): JSX.Element {
  if (state.phase === "disabled") return null;
  if (state.phase === "checking") return <Text class={SUBTLE}>正在检查更新…</Text>;
  if (state.phase === "downloading" || state.phase === "installing") return <Text class={SUBTLE}>正在更新…</Text>;
  const available = state.phase === "available" || (state.phase === "failed" && state.version);
  return (
    <View class="flex-1 flex-row items-center gap-2">
      <Text class={SUBTLE}>{available ? `可更新至 v${state.version}` : state.phase === "failed" ? "检查更新失败" : "已是最新版本"}</Text>
      <Button class={SECONDARY} onPress={() => {
        deferred.set(false);
        if (!available) checkUpdate();
      }}>
        <Text class={LABEL}>{available ? "查看更新" : "检查更新"}</Text>
      </Button>
    </View>
  );
}

export function UpdateStatus(props: { version: string }): JSX.Element {
  return (
    <View class="flex-row items-center gap-3">
      <Text class={SUBTLE}>{`版本 ${props.version}`}</Text>
      {status(current())}
    </View>
  );
}
