//! 曲线草稿只在松手时提交。折线和节点共用同一组按速度排序的断点。
import { t } from "./i18n";
import { Text, View, signal, windowSize } from "nsh";
import type { JSX } from "nsh";
import { Button, Slider } from "nsh/base";
import { Area, Dot, Grid, Line, Plot, PlotAxis } from "nsh/base/plot";
import { BUTTON, Heading, Icon, LABEL, Metric, PANEL, SUBTLE, Value } from "./components/ui";
import { gainText, speedText } from "./format";
import type { CurvePoint, Snapshot } from "./lib/api";

const DEFAULT = { start: 6, mid: 2.5, high: 5 };
const SPEEDS = [0, 6, 12, 18, 24];
const controls = [
  { key: "start", label: "curve.start", hint: "curve.startHint", max: 20, step: 1 },
  { key: "mid", label: "curve.mid", hint: "curve.midHint", max: 8, step: 0.1 },
  { key: "high", label: "curve.high", hint: "curve.highHint", max: 12, step: 0.1 },
] as const;

function fromPoints(points: CurvePoint[]): typeof DEFAULT {
  if (points.length < 4) return DEFAULT;
  return { start: points[1][0], mid: points[2][1], high: points[3][1] };
}

export function CurvePage(props: {
  points: CurvePoint[];
  save: (points: CurvePoint[]) => boolean;
  status: Snapshot | null;
  details: () => void;
  system: boolean;
}): JSX.Element {
  const draft = signal(fromPoints(props.points));
  function points(): CurvePoint[] {
    const d = draft();
    return [[0, 1], [d.start, 1], [12, d.mid], [24, d.high]];
  }
  function save(): void {
    if (!props.save(points())) draft.set(fromPoints(props.points));
  }
  const compact = () => windowSize().height < 700;
  const maximum = () => Math.max(draft().high, draft().mid, 2);
  const ticks = () => {
    const top = maximum();
    const step = top <= 3 ? 0.5 : top <= 6 ? 1 : top <= 10 ? 2 : 5;
    return Array.from({ length: Math.floor(top / step) }, (_, i) => (i + 1) * step).filter((v) => v >= 1);
  };
  return (
    <View class={compact() ? "gap-2" : "gap-4"}>
      <Heading title={t("nav.curve")} hint={props.system ? t("curve.system") : t("curve.hint")}
        right={
          <Button class={BUTTON} onPress={() => { draft.set(DEFAULT); save(); }}>
            <Icon name="reset" small /><Text class={LABEL}>{t("curve.reset")}</Text>
          </Button>
        }
      />
      <View class={`${PANEL} px-5 ${compact() ? "pt-2" : "pt-4"}`}>
        <View class="flex-row items-center gap-2">
          <Text class="text-sm font-semibold text-foreground">{t("curve.preview")}</Text>
          <View class="flex-1" />
          <View class="w-5 h-0.5 bg-primary rounded-full" /><Text class={SUBTLE}>{t("curve.gain")}</Text>
          <View class="ml-3 flex-row gap-1">
            <View class="w-2 h-px bg-muted-foreground" /><View class="w-2 h-px bg-muted-foreground" />
          </View>
          <Text class={SUBTLE}>{t("curve.start")}</Text>
        </View>
        <View class={compact() ? "pt-2 pl-8 pr-3 pb-5" : "pt-5 pl-8 pr-3 pb-6"}>
          <Plot class={compact() ? "h-24 w-full" : "h-44 w-full"}
            data={points().sort((a, b) => a[0] - b[0]).map(([v, g]) => ({ v, g }))}
            x={(row) => row.v} y={(row) => row.g}
            xScale={{ type: "linear", domain: [0, 24] }}
            yScale={{ type: "linear", domain: [1, maximum()] }} interactive={false}>
            <Grid x={SPEEDS} class="stroke-border" />
            <Grid y={ticks()} class="stroke-border/60" />
            <Grid x={[draft().start]} class="stroke-muted-foreground" style={{ strokeDasharray: "4 4" }} />
            <Area curve="linear" y0={1} backgroundClass="bg-linear-to-b from-primary/25 to-primary/5" />
            <Line curve="linear" class="stroke-primary" style={{ strokeWidth: 2.5 }} />
            <Dot r={4} class="fill-card stroke-primary" style={{ strokeWidth: 2.5 }} />
            <PlotAxis placement="bottom" tickValues={SPEEDS} labelClass={`${SUBTLE} pt-1`} />
            <PlotAxis placement="left" tickValues={ticks()} format={(value) => `${value}x`} labelClass={`${SUBTLE} pr-2`} />
          </Plot>
        </View>
        <Text class={compact() ? "text-xs text-muted-foreground text-center pb-1" : "text-xs text-muted-foreground text-center pb-3"}>{t("curve.axis")}</Text>
        {controls.map((item) => (
          <View class={compact() ? "h-12 flex-row items-center gap-4 border-t border-border" : "h-16 flex-row items-center gap-4 border-t border-border"}>
            <View class="w-32 gap-1">
              <Text class="text-sm font-medium text-foreground">{t(item.label)}</Text>
              <Text class={SUBTLE}>{t(item.hint)}</Text>
            </View>
            <Slider class="flex-1" testID={`curve-${item.key}`} accessibilityLabel={t(item.label)}
              value={draft()[item.key]} min={1} max={item.max} step={item.step}
              onChange={({ value }) => draft.update((d) => ({ ...d, [item.key]: typeof value === "number" ? value : value[0] }))}
              onChangeEnd={save} trackClass="h-8 justify-center" indicatorClass="h-1.5 rounded-full bg-border"
              rangeClass="rounded-full bg-primary" thumbClass="size-4 rounded-full border-2 border-primary bg-card" />
            <Value text={item.key === "start" ? t("curve.unit", { value: draft().start }) : gainText(draft()[item.key])} />
          </View>
        ))}
      </View>
      <View class={`${PANEL} flex-row items-center gap-4 px-5 ${compact() ? "py-2" : "py-4"}`}>
        <Icon name="pulse" active />
        <Metric label={t("curve.speed")} value={speedText(props.status?.stats.velocity ?? 0)} />
        <View class="h-8 w-px bg-border" />
        <Metric label={t("curve.last")} value={gainText(props.status?.stats.gain || 1)} />
        <View class="h-8 w-px bg-border" />
        <Metric label={t("curve.app")} value={props.status?.exe || t("curve.empty")} />
        <Button class="h-8 flex-row gap-1 items-center rounded-lg px-2 hover:bg-accent active:bg-muted" onPress={props.details}>
          <Text class="text-sm font-medium text-primary">{t("curve.stats")}</Text><Icon name="next" small active />
        </Button>
      </View>
    </View>
  );
}
