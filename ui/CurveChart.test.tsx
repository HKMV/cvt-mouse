// 滑块轨道在 headless 下无法拖动，直接给每个窗口注入一份独立的曲线配置。
import { expect, open, test } from "nsh/test";
import { settingsModules } from "./testSettings";

function openCurve(start: number, mid: number, high: number) {
  return open("../App.tsx", {
    width: 880, height: 760, locale: "zh-CN",
    modules: settingsModules([[0, 1], [start, 1], [12, mid], [24, high]]),
  });
}

test("默认曲线：读数与纵轴刻度对得上", async () => {
  const app = await openCurve(6, 3.8, 8.1);
  const texts = app.texts();
  expect(texts).toContain("6 格/秒");
  expect(texts).toContain("3.8x");
  expect(texts).toContain("8.1x");
  // 纵轴顶到 8.1，所以最高刻度是 8x。
  expect(texts).toContain("8x");
});

test("把高速倍率调到 12，纵轴刻度和读数跟着变", async () => {
  const app = await openCurve(6, 3.8, 12);
  const texts = app.texts();
  expect(texts).toContain("12.0x");
  // 纵轴跟着换成 5x/10x（大倍率采用 5 倍步长），原来那排 2x/4x/6x/8x 没了。
  expect(texts).toContain("10x");
  expect(texts).not.toContain("8.1x");
  expect(texts).not.toContain("8x");
});

test("把起点调到 2，虚线位置跟着变", async () => {
  const app = await openCurve(2, 3.8, 8.1);
  expect(app.texts()).toContain("2 格/秒");
});

test("中速高于高速时完整显示曲线，恢复默认后同步三个读数", async () => {
  const app = await openCurve(4, 8, 2);
  expect(app.texts()).toContain("8x");
  await app.press("text:恢复默认曲线");
  expect(app.texts()).toContain("6 格/秒");
  expect(app.texts()).toContain("2.5x");
  expect(app.texts()).toContain("5.0x");
  expect(app.texts()).not.toContain("8x");
});
