import type { Config, CurvePoint } from "./lib/api";

// nsh test 默认并行运行多个文件。界面测试使用独立的启动数据，不改磁盘上的曲线或语言。
export function settingsModules(curve: CurvePoint[] = [[0, 1], [6, 1], [12, 2.5], [24, 5]]) {
  const config: Config = {
    language: "system", mode: "hook", enabled: true, curve, apps: {}, skip: [],
    passCtrl: true, passAlt: true, passShift: true, smooth: true, systemLines: 3,
    originalLines: null, logLevel: "info", logFileLevel: "debug",
  };
  const meta = { iconSvg: "<svg/>", version: "1.0.0", elevated: false, configPath: "config.json", logDir: "logs", systemLines: 3 };
  return {
    "cvtmouse/native": {
      "Backend.boot": JSON.stringify({ config, meta }),
      "Backend.save": JSON.stringify({ ok: true }),
    },
  };
}
