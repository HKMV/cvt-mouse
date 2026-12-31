import { afterAll, beforeAll, expect, open, test } from "nsh/test";
import { catalog, resolveLanguage } from "./i18n";
import * as api from "./lib/api";
import { settingsModules } from "./testSettings";

const original = api.boot().config;
const windowOptions = { width: 720, height: 560, locale: "zh-HK" };

beforeAll(() => {
  if (original.language !== "system") expect(api.saveLanguage("system").ok).toBe(true);
});
afterAll(() => {
  expect(api.saveLanguage(original.language).ok).toBe(true);
});

test("按首选语言顺序匹配，中文脚本标记优先于地区", () => {
  for (const tag of ["zh-TW", "zh-HK", "zh_MO", "zh-Hant-CN", "zh-CHT"]) {
    expect(resolveLanguage([tag])).toBe("zh-TW");
  }
  expect(resolveLanguage(["fr", "zh-Hans-HK", "en"])).toBe("zh-CN");
  expect(resolveLanguage(["en-GB", "zh-CN"])).toBe("en");
  expect(resolveLanguage(["de", "ja"])).toBe("en");
  expect(resolveLanguage([])).toBe("en");
});

test("三语词条非空，参数名和数量一致", () => {
  const placeholders = (s: string) => (s.match(/%\{\w+\}/g) ?? []).sort().join();
  for (const row of Object.values(catalog)) {
    expect(row.length).toBe(3);
    for (const entry of row) {
      expect(entry.trim().length > 0).toBe(true);
      expect(placeholders(entry)).toBe(placeholders(row[0]));
    }
  }
});

test("跟随系统即时切换，手动语言不受系统变更影响，重开后可切回自动", async () => {
  const app = await open("../App.tsx", windowOptions);
  expect(app.texts()).toContain("曲線預覽");
  await app.setLocaleSettings({ languages: ["ja-JP", "en-US"] });
  expect(app.texts()).toContain("Curve preview");
  await app.setLocaleSettings({ languages: ["zh-CN"] });
  expect(app.texts()).toContain("曲线预览");
  await app.press("id:nav-about");
  await app.press("id:language-zh-TW");
  expect(app.texts()).toContain("介面語言");
  await app.press("id:language-zh-CN");
  expect(app.texts()).toContain("界面语言");
  await app.press("id:language-en");
  await app.setLocaleSettings({ languages: ["zh-TW"] });
  for (const text of ["Using English", "System", "繁體中文", "简体中文", "English"]) expect(app.texts()).toContain(text);
  for (const [page, label] of [["curve", "Threshold"], ["mode", "Scroll mode"], ["apps", "Exclusions"], ["logs", "Log levels"], ["stats", "Session totals"]]) {
    await app.press(`id:nav-${page}`);
    expect(app.texts()).toContain(label);
    expect(app.texts().join(" ").includes("%{")).toBe(false);
  }
  await app.press("text:Run self-test");
  expect(app.texts()).toContain("Self-test results");
  expect(app.texts().join(" ").includes("Input: 12 notches")).toBe(true);
  const reopened = await open("../App.tsx", windowOptions);
  expect(reopened.texts()).toContain("Curve preview");
  await reopened.press("id:nav-about");
  await reopened.press("id:language-system");
  expect(reopened.texts()).toContain("目前使用繁體中文");
});

test("原生参数校验随语言切换并保留进程名和倍率", () => {
  const invalid = { ...original, apps: { "editor.exe": 25 } };
  for (const [tag, message] of [["zh-CN", "倍率要在"], ["zh-TW", "倍率必須介於"], ["en", "Multiplier for"]]) {
    api.setMessageLocale(tag);
    const result = api.save(invalid);
    expect(result.ok).toBe(false);
    for (const text of [message, "editor.exe", "25"]) expect(result.error?.includes(text)).toBe(true);
  }
});

test("切换系统语言后，更新提示和进度保留版本及字节数", async () => {
  async function withUpdate(update: api.UpdateState) {
    const modules = settingsModules();
    const app = await open("../App.tsx", {
      ...windowOptions,
      clock: {},
      modules: {
        "cvtmouse/native": {
          ...modules["cvtmouse/native"],
          "Backend.snapshot": JSON.stringify({ ...api.snapshot(), update }),
        },
      },
    });
    await app.clock!.runFor(300);
    return app;
  }
  const app = await withUpdate({ phase: "available", version: "1.2.3" });
  expect(app.texts()).toContain("發現新版本 v1.2.3");
  await app.setLocaleSettings({ languages: ["en-GB"] });
  expect(app.texts()).toContain("Version 1.2.3 is available");
  expect(app.texts()).toContain("Download update");
  await app.press("text:Later");
  await app.press("id:nav-about");
  expect(app.texts()).toContain("v1.2.3 available");
  await app.press("text:View update");
  expect(app.texts()).toContain("Download update");
  const progress = await withUpdate({ phase: "downloading", version: "1.2.3", received: 1048576, total: 4194304 });
  expect(progress.texts()).toContain("正在下載 v1.2.3");
  await progress.setLocaleSettings({ languages: ["zh-CN"] });
  expect(progress.texts()).toContain("正在下载 v1.2.3");
  await progress.setLocaleSettings({ languages: ["en-US"] });
  expect(progress.texts()).toContain("Downloading v1.2.3");
  expect(progress.texts()).toContain("25% · 1.0 MB / 4.0 MB");
});

test("偏好保存失败保留原语言，并用该语言显示错误", async () => {
  const modules = settingsModules();
  const app = await open("../App.tsx", {
    ...windowOptions,
    locale: "en-US",
    modules: {
      "cvtmouse/native": {
        ...modules["cvtmouse/native"],
        "Backend.saveLanguage": JSON.stringify({ ok: false }),
      },
    },
  });
  await app.press("id:nav-about");
  await app.press("id:language-zh-CN");
  expect(app.texts()).toContain("Using English");
  expect(app.texts()).toContain("Could not save settings");
});
