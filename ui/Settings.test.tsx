import { expect, open, test } from "nsh/test";
import { settingsModules } from "./testSettings";

const WINDOW = { width: 880, height: 760, locale: "zh-CN", modules: settingsModules() };

test("默认页显示曲线，设置与诊断可独立切换", async () => {
  const app = await open("../App.tsx", WINDOW);
  expect(app.texts()).toContain("CvtMouse");
  expect(app.texts()).toContain("鼠标无级变速");
  expect(app.texts()).toContain("曲线预览");
  expect(app.texts()).not.toContain("日志级别");
  await app.press("id:nav-mode");
  expect(app.texts()).toContain("变速模式");
  await app.press("id:nav-apps");
  expect(app.texts()).toContain("跳过列表");
  await app.press("text:添加应用");
  expect(app.texts()).toContain("取消");
  await app.press("text:取消");
  expect(app.texts()).not.toContain("取消");
  await app.press("id:nav-logs");
  for (const label of ["日志级别", "界面", "文件", "调试"]) expect(app.texts()).toContain(label);
  await app.press("id:nav-about");
  expect(app.texts()).toContain("当前支持滚轮变速，指针移动变速仍在计划中。");
  await app.press("id:nav-curve");
  expect(app.texts()).toContain("曲线预览");
});

test("从曲线页进入统计并运行自检", async () => {
  const app = await open("../App.tsx", WINDOW);
  await app.press("text:查看统计");
  expect(app.texts()).toContain("原样放行");
  expect(app.texts()).toContain("注入失败");
  expect(app.texts()).not.toContain("自检结果");
  await app.press("text:运行自检");
  expect(app.texts()).toContain("自检结果");
});

test("最小窗口的深色与浅色模式都能访问曲线和更新页", async () => {
  const app = await open("../App.tsx", { width: 720, height: 560, locale: "zh-CN", modules: settingsModules(), colorScheme: "dark" });
  expect(app.texts()).toContain("高速倍率");
  await app.press("text:查看统计");
  await app.press("id:nav-about");
  await app.setColorScheme("light");
  expect(app.texts()).toContain("运行环境");
  await app.press("id:nav-curve");
  expect(app.texts()).toContain("加速起点");
});
