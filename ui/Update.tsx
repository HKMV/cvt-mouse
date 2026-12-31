//! 复用设置页的 250ms 快照。只有发现新版或用户确认下载后才在顶部占用空间。

import { t } from "./i18n";
import { signal, Text, View } from "nsh";
import type { JSX } from "nsh";
import { Button, Progress } from "nsh/base";
import { checkUpdate, downloadUpdate } from "./lib/api";
import type { UpdateState } from "./lib/api";
import { BUTTON as SECONDARY, Icon, LABEL, PRIMARY, SUBTLE } from "./components/ui";

const current = signal<UpdateState>({ phase: "disabled" });
const deferred = signal(false);

export function updateAvailable(): boolean {
  const state = current();
  return state.phase === "available" || (state.phase === "failed" && !!state.version);
}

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
            {!received ? t("update.connect") : received === total ? t("update.verify") : t("update.downloading", { version: state.version ?? "" })}
          </Text>
          <Text class={SUBTLE}>{total ? `${percent}% · ${size(received)} / ${size(total)}` : received ? t("update.bytes", { size: size(received) }) : ""}</Text>
        </View>
        {total ? <Progress value={percent} accessibilityLabel={t("update.progress")} trackClass="h-1.5 rounded-full bg-muted" indicatorClass="h-1.5 rounded-full bg-primary" /> : null}
      </View>
    );
  }
  if (state.phase === "installing") {
    return <View class="bg-card px-4 py-3"><Text class={LABEL}>{t("update.install")}</Text></View>;
  }
  if (deferred() || !(state.phase === "available" || (state.phase === "failed" && state.version))) return null;
  return (
    <View class="flex-row items-center gap-3 border-b border-border bg-card px-4 py-3">
      <View class="flex-1 flex-col gap-1">
        <Text class="text-sm font-semibold text-foreground">
          {state.phase === "failed" ? t("update.failed", { version: state.version ?? "" }) : t("update.found", { version: state.version ?? "" })}
        </Text>
        <Text class={state.phase === "failed" ? "text-xs text-destructive" : SUBTLE}>
          {state.phase === "failed" ? state.error : t("update.hint")}
        </Text>
      </View>
      <Button class={SECONDARY} onPress={() => deferred.set(true)}><Text class={LABEL}>{t("update.later")}</Text></Button>
      <Button class={PRIMARY} onPress={downloadUpdate}>
        <Icon name="download" inverse small />
        <Text class="text-xs font-medium text-primary-foreground">{state.phase === "failed" ? t("update.retry") : t("update.download")}</Text>
      </Button>
    </View>
  );
}

export function UpdateNotice(): JSX.Element {
  return <>{notice(current())}</>;
}

function status(state: UpdateState): JSX.Element {
  if (state.phase === "disabled") return null;
  if (state.phase === "checking") return <Text class={SUBTLE}>{t("update.checking")}</Text>;
  if (state.phase === "downloading" || state.phase === "installing") return <Text class={SUBTLE}>{t("update.busy")}</Text>;
  const available = state.phase === "available" || (state.phase === "failed" && state.version);
  return (
    <View class="flex-1 flex-row items-center justify-between gap-2">
      <Text class={SUBTLE}>{available ? t("update.available", { version: state.version ?? "" }) : state.phase === "failed" ? t("update.checkFailed") : t("update.current")}</Text>
      <Button class={SECONDARY} onPress={() => {
        deferred.set(false);
        if (!available) checkUpdate();
      }}>
        <Text class={LABEL}>{available ? t("update.show") : t("update.check")}</Text>
      </Button>
    </View>
  );
}

export function UpdateStatus(props: { version: string }): JSX.Element {
  return (
    <View class="flex-row items-center gap-3">
      <Text class={SUBTLE}>{t("update.version", { version: props.version })}</Text>
      {status(current())}
    </View>
  );
}
