//! 窗口外壳和各设置页共享的状态。组件只挂载一次，动态值在 JSX 内读取。
import { cleanup, effect, Image, Scroll, signal, Text, View, windowSize } from "nsh";
import type { JSX, ScrollRef } from "nsh";
import { Button, NumberInput, Slider, Switch, Tooltip } from "nsh/base";
import type { ResizeEdge } from "nsh/desktop";
import { windowState } from "nsh/desktop";
import { currentLocale, languageNames, languages, preference, t } from "./i18n";
import type { Language } from "./i18n";
import * as api from "./lib/api";
import { UpdateNotice, UpdateStatus, syncUpdate, updateAvailable } from "./Update";
import { BUTTON, PRIMARY, LABEL, SUBTLE, Caption, Card, Heading, Icon, Metric, Row, Value } from "./components/ui";
import { CurvePage } from "./CurvePage";
import { bindWindow, installTray, interceptClose, acceptRelaunch } from "./lib/desktop";
import { gainText, speedText } from "./format";

const WIN_BTN = "h-9 w-11 flex-row items-center justify-center hover:bg-border";
const WIN_GLYPH = "text-foreground";
const WIN_ICON = { fontFamily: "Segoe Fluent Icons", fontSize: 10 };
const TIP = "max-w-64 rounded-md bg-foreground px-2 py-1";
const TIP_TEXT = "text-xs text-background";
const SEG_ON = "h-7 flex-row items-center justify-center rounded-md px-3 bg-card";
const SEG_OFF = "h-7 flex-row items-center justify-center rounded-md px-3 hover:bg-border active:bg-input";
const SWITCH_TRACK = "h-5 w-9 flex-row items-center rounded-full bg-input px-0.5 checked:bg-primary";
const SWITCH_THUMB = "size-4 rounded-full bg-card checked:translate-x-4";
const ACTIVE = "text-xs font-semibold text-primary";
type Page = "curve" | "mode" | "apps" | "stats" | "logs" | "about";
const page = signal<Page>("curve");
let panel: ScrollRef | undefined;
function navigate(next: Page): void {
  panel?.scrollTo({ y: 0, animated: false });
  page.set(next);
}

const boot = api.boot();
const meta = boot.meta;
preference.set(boot.config.language);
const appIcon = `data:image/svg+xml,${encodeURIComponent(meta.iconSvg)}`;
const config = signal<api.Config>(boot.config);
const snap = signal<api.Snapshot | null>(null);
const tested = signal<api.SelfTest | null>(null);
const message = signal<{ ok: boolean; text: string } | null>(null);
let clearMessage: ReturnType<typeof setTimeout> | undefined;

function notify(error?: string): void {
  const ok = error === undefined;
  if (clearMessage !== undefined) clearTimeout(clearMessage);
  message.set({ text: error ?? "", ok });
  clearMessage = setTimeout(() => message.set(null), ok ? 2000 : 7000);
}

// 全局快捷键和保护性停用也会改变开关，下一次保存不能覆盖这些变化。
setInterval(() => {
  try {
    const next = api.snapshot();
    if (next.enabled !== config().enabled) config.set({ ...config(), enabled: next.enabled });
    snap.set(next);
    syncUpdate(next.update);
  } catch {
    // 短暂读取失败时保留上一帧，下一拍重试。
  }
}, 250);

function applyConfig(next: api.Config): boolean {
  const result = api.save(next);
  if (!result.ok) {
    notify(result.error ?? t("save.fail"));
    return false;
  }
  if (config().curve !== next.curve) tested.set(null);
  config.set(next);
  notify();
  return true;
}

function setEnabled(enabled: boolean): void {
  const result = api.setEnabled(enabled);
  if (result.ok) config.set({ ...config(), enabled });
  else notify(result.error ?? t("save.toggle"));
}

function relaunchElevated(): void {
  const result = api.relaunchElevated();
  if (!result.ok) notify(result.error ?? t("admin.fail"));
}

function WindowButtons(): JSX.Element {
  /** 最大化状态下该显示「还原」图标，跟系统标题栏一致。 */
  const maximized = () => windowState()?.mode === "maximized";
  return (
    <View class="flex-row items-center">
      <View
        class={WIN_BTN}
        desktop={{ windowControl: "minimize" }}
        tooltip={
          <Tooltip class={TIP}>
            <Text class={TIP_TEXT}>{t("window.minimize")}</Text>
          </Tooltip>
        }
      >
        <Text class={WIN_GLYPH} style={WIN_ICON}>{"\uE921"}</Text>
      </View>
      <View
        class={WIN_BTN}
        desktop={{ windowControl: "maximize" }}
        tooltip={
          <Tooltip class={TIP}>
            <Text class={TIP_TEXT}>{maximized() ? t("window.restore") : t("window.maximize")}</Text>
          </Tooltip>
        }
      >
        <Text class={WIN_GLYPH} style={WIN_ICON}>{maximized() ? "\uE923" : "\uE922"}</Text>
      </View>
      <View
        class={WIN_BTN}
        desktop={{ windowControl: "close" }}
        tooltip={
          // 按 × 的那一刻才需要知道「不是退出」，所以这句话挂在这儿，
          // 默认 500ms 延迟（系统 tooltip 的手感），鼠标一停就出来。
          <Tooltip class={TIP}>
            <Text class={TIP_TEXT}>{t("window.hide")}</Text>
          </Tooltip>
        }
      >
        <Text class={WIN_GLYPH} style={WIN_ICON}>{"\uE8BB"}</Text>
      </View>
    </View>
  );
}

/**
 * 无边框窗口的四边四角。
 *
 * `frame: "none"` 之后系统不再提供拖边改大小的热区，这里补 8 条细边：
 * 4 条边 4px，4 个角 12px，绝对定位压在内容上面，`windowResize` 交给平台。
 * 直接写进根视图的子节点位置——nsh 的组件不能返回多个根元素。
 */
const RESIZE_EDGES: { cls: string; edge: ResizeEdge }[] = [
  { cls: "absolute left-0 right-0 top-0 h-1", edge: "top" },
  { cls: "absolute left-0 right-0 bottom-0 h-1", edge: "bottom" },
  { cls: "absolute left-0 top-0 bottom-0 w-1", edge: "left" },
  { cls: "absolute right-0 top-0 bottom-0 w-1", edge: "right" },
  { cls: "absolute left-0 top-0 size-3", edge: "topLeft" },
  { cls: "absolute right-0 top-0 size-3", edge: "topRight" },
  { cls: "absolute left-0 bottom-0 size-3", edge: "bottomLeft" },
  { cls: "absolute right-0 bottom-0 size-3", edge: "bottomRight" },
];

function hookFailed(): boolean {
  return config().mode === "hook" && snap()?.installed === false;
}

function Header(): JSX.Element {
  return (
    <View class="h-14 flex-row items-center gap-3 border-b border-border bg-card pl-5 pr-1" desktop={{ windowDrag: true }}>
      <Image src={appIcon} class="size-7" />
      <Text class="text-lg font-semibold text-foreground">CvtMouse</Text>
      <View class="h-4 w-px bg-border" />
      <Text class="text-sm text-muted-foreground">{t("name")}</Text>
      <View class="flex-1 flex-row justify-end gap-1 items-center">
        {message()?.ok ? <Icon name="check" small active /> : null}
        <Text class={ACTIVE}>{message()?.ok ? t("save.ok") : ""}</Text>
      </View>
      <View class="flex-row items-center gap-2">
        <View class={hookFailed() ? "size-2 rounded-full bg-destructive" : config().enabled ? "size-2 rounded-full bg-chart-2" : "size-2 rounded-full bg-muted-foreground"} />
        <Text class="text-sm font-medium text-foreground">{hookFailed() ? t("state.hook") : config().enabled ? t("state.on") : t("state.off")}</Text>
        <Switch accessibilityLabel={t("state.toggle")} testID="master" checked={config().enabled} onChange={({ checked }) => setEnabled(checked)} trackClass={SWITCH_TRACK} thumbClass={SWITCH_THUMB} />
      </View>
      <View class="ml-2 h-5 w-px bg-border" />
      <WindowButtons />
    </View>
  );
}

function NavItem(props: { id: Page }): JSX.Element {
  const active = () => page() === props.id;
  return (
    <Button testID={`nav-${props.id}`} selected={active()} onPress={() => navigate(props.id)}
      class={active() ? "h-11 flex-row items-center gap-3 rounded-lg px-3 bg-sidebar-accent" : "h-11 flex-row items-center gap-3 rounded-lg px-3 hover:bg-accent active:bg-muted"}>
      <Icon name={props.id} active={active()} />
      <Text class={active() ? "text-sm font-semibold text-primary" : "text-sm font-medium text-foreground"}>{t(`nav.${props.id}`)}</Text>
      {props.id === "about" && updateAvailable() ? <View class="size-2 rounded-full bg-primary" /> : null}
    </Button>
  );
}

function Sidebar(): JSX.Element {
  return (
    <View class="w-44 gap-1 bg-sidebar border-r border-border px-3 pt-6 pb-5">
      <Text class="text-xs font-medium text-muted-foreground pl-3 pb-2">{t("nav.settings")}</Text>
      <NavItem id="curve" />
      <NavItem id="mode" />
      <NavItem id="apps" />
      <Text class="text-xs font-medium text-muted-foreground pl-3 pt-5 pb-2">{t("nav.tools")}</Text>
      <NavItem id="stats" />
      <NavItem id="logs" />
      <View class="flex-1" />
      <View class="h-px bg-border mx-2 mb-2" />
      <NavItem id="about" />
      <Text class="text-xs text-muted-foreground pl-3">{`CvtMouse  v${meta.version}`}</Text>
    </View>
  );
}

function Toggle(props: { field: "smooth" | "passCtrl" | "passShift" | "passAlt"; label: string; hint: string }): JSX.Element {
  return (
    <Row label={props.label} hint={props.hint}>
      <Switch accessibilityLabel={props.label} testID={props.field} checked={config()[props.field]}
        onChange={({ checked }) => applyConfig({ ...config(), [props.field]: checked })}
        trackClass={SWITCH_TRACK} thumbClass={SWITCH_THUMB} />
    </Row>
  );
}

function ModePage(): JSX.Element {
  const hook = () => config().mode === "hook";
  return (
    <View class="gap-4">
      <Heading title={t("nav.mode")} hint={t("mode.hint")} />
      <Card title={t("mode.title")} hint={hook() ? t("mode.dynamic") : t("mode.fixed")}
        right={
          <View class="flex-row rounded-lg bg-muted gap-1 p-1">
            {(["hook", "system"] as const).map((item) => (
              <Button class={config().mode === item ? SEG_ON : SEG_OFF} selected={config().mode === item}
                onPress={() => { if (config().mode !== item) applyConfig({ ...config(), mode: item }); }}>
                <Text class={config().mode === item ? ACTIVE : LABEL}>{item === "hook" ? t("mode.hook") : t("mode.system")}</Text>
              </Button>
            ))}
          </View>
        }>
        <View class="h-px bg-border" />
        {hook() ? <Toggle label={t("mode.smooth")} hint={t("mode.smoothHint")} field="smooth" /> : (
          <Row label={t("mode.lines")} hint={t("mode.original", { count: config().originalLines ?? meta.systemLines })}>
            <Slider class="w-44" accessibilityLabel={t("mode.lines")} min={1} max={25} step={1} value={config().systemLines}
              onChange={({ value }) => applyConfig({ ...config(), systemLines: Math.round(typeof value === "number" ? value : value[0]) })}
              trackClass="h-8 justify-center" indicatorClass="h-1.5 rounded-full bg-border" rangeClass="rounded-full bg-primary" thumbClass="size-4 rounded-full border-2 border-primary bg-card" />
            <Value text={t("mode.count", { count: config().systemLines })} />
          </Row>
        )}
      </Card>
      {hook() ? (
        <Card title={t("keys.title")} hint={t("keys.hint")}>
          <Toggle field="passCtrl" label={t("keys.wheel", { key: "Ctrl" })} hint={t("keys.ctrl")} />
          <Toggle field="passAlt" label={t("keys.wheel", { key: "Alt" })} hint={t("keys.alt")} />
          <Toggle field="passShift" label={t("keys.wheel", { key: "Shift" })} hint={t("keys.shift")} />
        </Card>
      ) : <Caption>{t("mode.disabled")}</Caption>}
      {hook() && !meta.elevated ? (
        <View class="flex-row items-center gap-3 p-4 bg-muted rounded-xl">
          <Icon name="shield" />
          <Text class="flex-1 text-xs text-muted-foreground">{t("admin.hint")}</Text>
          <Button class={BUTTON} onPress={relaunchElevated}><Text class={LABEL}>{t("admin.restart")}</Text></Button>
        </View>
      ) : null}
    </View>
  );
}
function AppsPage(): JSX.Element {
  // 点击按钮时光标还在设置窗口上。留出移动光标的时间，离开本页则取消。
  const picking = signal<"apps" | "skip" | null>(null);
  const seconds = signal(0);
  let timer: ReturnType<typeof setInterval> | undefined;
  function cancel(): void {
    if (timer !== undefined) clearInterval(timer);
    picking.set(null);
  }
  cleanup(cancel);
  function pick(field: "apps" | "skip"): void {
    if (picking()) return;
    picking.set(field);
    seconds.set(3);
    timer = setInterval(() => {
      if (page() !== "apps") return cancel();
      seconds.update((n) => n - 1);
      if (seconds() > 0) return;
      cancel();
      const { exe } = api.foreground();
      if (!exe) return notify(t("apps.unknown"));
      const current = config();
      if (field === "apps") {
        if (current.apps[exe] !== undefined) return notify(t("apps.exists"));
        applyConfig({ ...current, apps: { ...current.apps, [exe]: 1 } });
      } else {
        if (current.skip.includes(exe)) return notify(t("apps.ignored"));
        applyConfig({ ...current, skip: [...current.skip, exe] });
      }
    }, 1000);
  }
  function remove(exe: string): void {
    const apps = { ...config().apps };
    delete apps[exe];
    applyConfig({ ...config(), apps });
  }
  return (
    <View class="gap-4">
      <Heading title={t("nav.apps")} hint={config().mode === "system" ? t("apps.disabled") : t("apps.hint")} />
      {picking() ? (
        <View class="flex-row items-center gap-3 bg-sidebar-accent rounded-lg p-3">
          <Text class="flex-1 text-sm text-primary">{t("apps.pick", { count: seconds() })}</Text>
          <Button class={BUTTON} onPress={cancel}><Text class={LABEL}>{t("cancel")}</Text></Button>
        </View>
      ) : null}
      <Card title={t("apps.gain")} hint={t("apps.gainHint")} right={
        <Button class={PRIMARY} disabled={!!picking()} onPress={() => pick("apps")}><Icon name="add" inverse small /><Text class="text-xs font-medium text-primary-foreground">{t("apps.add")}</Text></Button>
      }>
        {Object.keys(config().apps).length === 0 ? <Caption>{t("apps.none")}</Caption> : Object.entries(config().apps).map(([exe, gain]) => (
          <View class="flex-row gap-3 items-center pt-3 border-t border-border">
            <Text class="flex-1 text-sm text-foreground">{exe}</Text>
            {config().skip.includes(exe) ? <Caption>{t("apps.skipped")}</Caption> : null}
            <NumberInput class="w-24 h-8 rounded-lg border border-input bg-card text-foreground px-2" accessibilityLabel={t("apps.value", { exe })}
              value={gain} min={0.1} max={20} step={0.1}
              onChange={({ value }) => { if (value !== null) applyConfig({ ...config(), apps: { ...config().apps, [exe]: value } }); }} />
            <Button class={BUTTON} onPress={() => remove(exe)}><Text class="text-xs text-destructive">{t("delete")}</Text></Button>
          </View>
        ))}
      </Card>
      <Card title={t("apps.skip")} hint={t("apps.skipHint")} right={
        <Button class={BUTTON} disabled={!!picking()} onPress={() => pick("skip")}><Icon name="add" small /><Text class={LABEL}>{t("apps.addSkip")}</Text></Button>
      }>
        {!config().skip.length ? <Caption>{t("apps.empty")}</Caption> : config().skip.map((exe) => (
          <View class="flex-row items-center gap-3 pt-3 border-t border-border">
            <Text class="flex-1 text-sm text-foreground">{exe}</Text>
            <Button class={BUTTON} onPress={() => applyConfig({ ...config(), skip: config().skip.filter((item) => item !== exe) })}><Text class={LABEL}>{t("remove")}</Text></Button>
          </View>
        ))}
      </Card>
    </View>
  );
}

function notches(units: number): string {
  return t("stats.notches", { count: (units / 120).toFixed(1) });
}

function StatsPage(): JSX.Element {
  const stats = () => snap()?.stats;
  const ratio = () => {
    const s = stats();
    return s?.inUnits ? `${(s.outUnits / s.inUnits).toFixed(2)}x` : "—";
  };
  return (
    <View class="gap-4">
      <Heading title={t("nav.stats")} hint={t("stats.hint")} right={
        <Button class={PRIMARY} onPress={() => tested.set(api.selfTest())}>
          <Icon name="pulse" small inverse /><Text class="text-xs font-medium text-primary-foreground">{t("stats.test")}</Text>
        </Button>
      } />
      <Card title={t("stats.latest")} hint={snap()?.exe || t("stats.unknown")}>
        <View class="flex-row gap-3">
          <Metric label={t("stats.speed")} value={speedText(stats()?.velocity ?? 0)} />
          <Metric label={t("stats.gain")} value={gainText(stats()?.gain || 1)} />
          <Metric label={t("stats.delta")} value={`${stats()?.lastDelta ?? 0}`} />
        </View>
      </Card>
      <Card title={t("stats.total")}>
        <View class="flex-row gap-3">
          <Metric label={t("stats.in")} value={notches(stats()?.inUnits ?? 0)} />
          <Metric label={t("stats.out")} value={notches(stats()?.outUnits ?? 0)} />
          <Metric label={t("stats.ratio")} value={ratio()} />
        </View>
        <View class="h-px bg-border" />
        <View class="flex-row gap-3">
          <Metric label={t("stats.events")} value={`${stats()?.events ?? 0}`} />
          <Metric label={t("stats.passed")} value={`${stats()?.passed ?? 0}`} />
          <Metric label={t("stats.failed")} value={`${stats()?.injectFailed ?? 0}`} danger={(stats()?.injectFailed ?? 0) > 0} />
        </View>
      </Card>
      {tested() ? (
        <Card title={t("stats.result")} hint={t("stats.summary", { ms: tested()!.burst.intervalMs, input: tested()!.burst.detents, output: tested()!.burst.out })}>
          {tested()!.steps.map((step, index) => (
            <View class="flex-row gap-2">
              <Text class="w-10 text-xs text-muted-foreground">{`#${index + 1}`}</Text>
              <Text class="flex-1 text-xs text-foreground">{speedText(step.velocity)}</Text>
              <Text class="flex-1 text-xs text-foreground">{gainText(step.gain)}</Text>
              <Text class="flex-1 text-xs text-foreground">{t("stats.step", { count: step.out })}</Text>
            </View>
          ))}
        </Card>
      ) : <Caption>{t("stats.simulate")}</Caption>}
    </View>
  );
}

const levels = ["error", "warn", "info", "debug"] as const;
function LevelPicker(props: { field: "logLevel" | "logFileLevel"; label: string }): JSX.Element {
  return (
    <Row label={props.label}>
      <View class="flex-row gap-1 rounded-lg bg-muted p-1">
        {levels.map((level) => (
          <Button class={config()[props.field] === level ? SEG_ON : SEG_OFF} selected={config()[props.field] === level}
            onPress={() => applyConfig({ ...config(), [props.field]: level })}>
            <Text class={config()[props.field] === level ? ACTIVE : LABEL}>{t(`level.${level}`)}</Text>
          </Button>
        ))}
      </View>
    </Row>
  );
}

function LogsPage(): JSX.Element {
  return (
    <View class="gap-4">
      <Heading title={t("nav.logs")} hint={t("logs.hint")} />
      <Card title={t("logs.level")}>
        <LevelPicker label={t("logs.ui")} field="logLevel" />
        <LevelPicker label={t("logs.file")} field="logFileLevel" />
        <Button class="h-7 flex-row items-center gap-1" onPress={() => navigate("about")}><Text class={ACTIVE}>{t("logs.path")}</Text><Icon name="next" active small /></Button>
      </Card>
      <Card title={t("logs.recent")} hint={t("logs.limit")} right={
        <Button class={BUTTON} onPress={() => api.clearLogs()}><Text class={LABEL}>{t("logs.clear")}</Text></Button>
      }>
        {!snap()?.logs.length ? <Caption>{t("logs.empty")}</Caption> : (
          <View class="gap-2 bg-background rounded-lg p-3">
            {snap()!.logs.slice(-30).reverse().map((line) => (
              <Text class={line.includes(" ERROR ") ? "text-xs text-destructive" : "text-xs text-foreground"}>{line}</Text>
            ))}
          </View>
        )}
      </Card>
    </View>
  );
}

function selectLanguage(language: Language): void {
  if (language === preference()) return;
  const result = api.saveLanguage(language);
  if (!result.ok) return notify(result.error ?? t("save.fail"));
  preference.set(language);
  config.set({ ...config(), language });
  notify();
}

function LanguagePicker(): JSX.Element {
  return (
    <Card title={t("language.title")} right={<Caption>{t("language.current", { name: languageNames[currentLocale()] })}</Caption>}>
      <View class="flex-row gap-1 rounded-lg p-1 bg-muted">
        {languages.map((item) => (
          <Button testID={`language-${item}`} selected={preference() === item} onPress={() => selectLanguage(item)}
            class={preference() === item ? "flex-1 h-8 items-center justify-center rounded-md bg-card" : "flex-1 h-8 items-center justify-center rounded-md hover:bg-border active:bg-input"}>
            <Text class={preference() === item ? ACTIVE : LABEL}>{item === "system" ? t("language.system") : languageNames[item]}</Text>
          </Button>
        ))}
      </View>
    </Card>
  );
}

function AboutPage(): JSX.Element {
  return (
    <View class="gap-4">
      <Heading title={t("nav.about")} hint={t("about.hint")} />
      <LanguagePicker />
      <Card title="CvtMouse" hint={t("about.description")} right={<Image src={appIcon} class="size-12" />}>
        <UpdateStatus version={meta.version} />
      </Card>
      <Card title={t("about.env")}>
        <Row label={t("about.role")}><Caption>{meta.elevated ? t("about.admin") : t("about.user")}</Caption></Row>
        <Row label={t("about.close")}><Caption>{t("about.tray")}</Caption></Row>
        <View class="gap-1"><Text class={LABEL}>{t("about.config")}</Text><Caption>{meta.configPath}</Caption></View>
        <View class="gap-1"><Text class={LABEL}>{t("about.logs")}</Text><Caption>{meta.logDir}</Caption></View>
      </Card>
    </View>
  );
}

function content(): JSX.Element {
  switch (page()) {
    case "curve": return <CurvePage points={config().curve} status={snap()} system={config().mode === "system"}
      save={(curve) => applyConfig({ ...config(), curve })} details={() => navigate("stats")} />;
    case "mode": return <ModePage />;
    case "apps": return <AppsPage />;
    case "stats": return <StatsPage />;
    case "logs": return <LogsPage />;
    case "about": return <AboutPage />;
  }
}

export function Settings(): JSX.Element {
  effect(() => api.setMessageLocale(currentLocale()));
  bindWindow();
  interceptClose();
  installTray({ enabled: () => config().enabled, onToggle: () => setEnabled(!config().enabled) });
  acceptRelaunch();
  return (
    <View class="relative flex-1 bg-background">
      <Header />
      <UpdateNotice />
      {message()?.ok === false || hookFailed() ? (
        <View class="bg-card px-5 py-2 border-b border-border">
          <Text class="text-xs text-destructive">{message()?.ok === false ? message()?.text : t("state.error")}</Text>
        </View>
      ) : null}
      <View class="flex-1 flex-row">
        <Sidebar />
        <Scroll ref={(node) => { panel = node; }} class="flex-1" contentOffset={{ x: 0, y: 0 }}>
          <View class={windowSize().width < 820 || windowSize().height < 700 ? "p-4" : "p-6"}>
            {content()}
          </View>
        </Scroll>
      </View>
      {RESIZE_EDGES.map((item) => <View class={item.cls} desktop={{ windowResize: item.edge }} />)}
    </View>
  );
}
