//! nsh 边界：界面（`ui/`）能调的每一个方法。
//!
//! 约定和 tun2proxy-gui 那套一致：
//!
//! * 读数据返回**一份 JSON 文本**；
//! * 动作返回 `{"ok":true}` 或 `{"ok":false,"error":"…"}`，错误文案已经能直接
//!   显示给用户。
//!
//! 界面只认这些方法，不碰 Win32。注册（`#[native_module]`）留在 crate 根的
//! `lib.rs`，因为那是 nsh 的硬约束；实现全在这里，`lib.rs` 才能只剩几行。

use crate::i18n::tr;
use nsh_core::prelude::*;
use serde_json::json;

use crate::core::config::{Config, Mode};
use crate::core::curve::{Accumulator, Meter};
use crate::infra::{log, store};
use crate::runtime;
use crate::sys::win32;

/// 程序版本。
const VERSION: &str = env!("CARGO_PKG_VERSION");

/// 后端接口（JS 侧的名字是 `Backend`）。
#[module]
pub struct Backend;

fn ok() -> String {
    json!({ "ok": true }).to_string()
}

fn fail(error: impl Into<String>) -> String {
    json!({ "ok": false, "error": error.into() }).to_string()
}

/// 把一份配置落到系统上并生效。
fn apply_config(mut config: Config) -> Result<(), String> {
    config.validate()?;
    match config.mode {
        Mode::System => {
            if config.original_lines.is_none() {
                config.original_lines = Some(win32::wheel_lines());
            }
            if !win32::set_wheel_lines(config.system_lines) {
                return Err(tr!(
                    "改系统滚轮行数失败（SystemParametersInfo 返回 0）",
                    "無法變更系統滾輪行數（SystemParametersInfo 傳回 0）",
                    "Could not set the system scroll lines (SystemParametersInfo returned 0)"
                ));
            }
            log::info(tr!(
                "兼容模式：系统每格 {} 行（原值 {:?}）",
                "相容模式：系統每格 {} 行（原值 {:?}）",
                "Compatibility mode: {} lines per notch (previously {:?})",
                config.system_lines,
                config.original_lines
            ));
        }
        Mode::Hook => {
            // 从兼容模式切回来：把系统那个值还原，否则会和钩子叠加。
            if let Some(original) = config.original_lines.take() {
                win32::set_wheel_lines(original);
                log::info(tr!(
                    "已还原系统每格 {original} 行",
                    "已還原系統每格 {original} 行",
                    "Restored the system setting of {original} lines per notch"
                ));
            }
        }
    }
    store::save_config(&config)?;
    runtime::reload(config);
    Ok(())
}

#[module]
impl Backend {
    /// 界面启动时调一次：配置、权限、路径、系统当前的每格行数。
    pub fn boot(system_locale: String) -> String {
        crate::i18n::set_locale(&system_locale);
        log::start();
        let config = store::load_config();
        crate::i18n::set_locale(config.language.resolve(&system_locale));
        // 门槛要在下面这几行之前落地，否则启动时的记录会按默认级别走。
        log::set_levels(config.log_level, config.log_file_level);
        log::info(tr!(
            "CvtMouse {VERSION} 启动（{}）",
            "CvtMouse {VERSION} 啟動（{}）",
            "CvtMouse {VERSION} started ({})",
            if win32::is_elevated() {
                tr!("管理员权限", "系統管理員權限", "administrator")
            } else {
                tr!("普通权限", "一般權限", "standard user")
            }
        ));
        if config.mode == Mode::System {
            if !win32::set_wheel_lines(config.system_lines) {
                log::warn(tr!(
                    "兼容模式：改系统滚轮行数失败",
                    "相容模式：無法變更系統滾輪行數",
                    "Compatibility mode: could not set system scroll lines"
                ));
            }
        }
        runtime::install(config.clone());
        crate::update::check(true);
        json!({
            "config": config,
            "meta": {
                "version": VERSION,
                "iconSvg": include_str!("../../ui/logo.svg"),
                "elevated": win32::is_elevated(),
                "configPath": store::config_path().to_string_lossy(),
                "logDir": log::dir().to_string_lossy(),
                "systemLines": win32::wheel_lines(),
            }
        })
        .to_string()
    }

    /// 手动选择语言时保存枚举值，自动模式下的系统变更不写盘。
    pub fn save_language(language: String) -> String {
        let setting =
            serde_json::from_value(serde_json::Value::String(language)).unwrap_or_default();
        match runtime::save_language(setting) {
            Ok(()) => ok(),
            Err(e) => fail(e),
        }
    }

    /// 首选语言变更时只更新后续消息的语言，不重置滚轮状态或写入配置。
    pub fn set_locale(locale: String) {
        crate::i18n::set_locale(&locale);
    }

    /// 这一刻的实时状态：开关、钩子、统计、最近日志。
    pub fn snapshot() -> String {
        let config = runtime::config();
        let stats = runtime::stats();
        json!({
            "update": crate::update::snapshot(),
            "enabled": config.enabled,
            "mode": config.mode,
            "installed": runtime::installed(),
            "exe": stats.exe,
            "appGain": config.app_gain(&stats.exe),
            "stats": {
                "events": stats.events,
                "inUnits": stats.in_units,
                "outUnits": stats.out_units,
                "passed": stats.passed,
                "swallowed": stats.swallowed,
                "velocity": stats.velocity,
                "gain": stats.gain,
                "lastDelta": stats.last_delta,
                "injectFailed": runtime::inject_failed(),
            },
            "logs": log::recent(),
        })
        .to_string()
    }

    /// 手动重新检查正式版本。
    pub fn check_update() {
        crate::update::check(false);
    }

    /// 用户确认下载后，自动校验、替换并重启。
    pub fn download_update() {
        crate::update::download();
    }

    /// 保存一份草稿配置（界面把整份 JSON 送回来）。
    pub fn save(draft: String) -> String {
        match serde_json::from_str::<Config>(&draft) {
            Ok(config) => match apply_config(config) {
                Ok(()) => ok(),
                Err(error) => fail(error),
            },
            Err(error) => fail(tr!(
                "配置格式不对：{error}",
                "設定格式錯誤：{error}",
                "Invalid configuration: {error}"
            )),
        }
    }

    /// 总开关。
    pub fn set_enabled(on: bool) -> String {
        runtime::set_enabled(on);
        ok()
    }

    /// 退出前调用：让钩子线程的消息循环收到 `WM_QUIT` 并返回。
    ///
    /// 不调用的话，那个线程会一直卡在 `GetMessageW` 里，进程关不干净。
    pub fn shutdown() -> String {
        crate::update::cancel_on_exit();
        runtime::shutdown();
        log::info(tr!("钩子已卸载", "已移除滾輪攔截", "Scroll hook removed"));
        ok()
    }

    /// 光标下那个窗口的程序名（「把当前程序加进列表」用）。
    pub fn foreground() -> String {
        json!({ "exe": win32::exe_under_cursor() }).to_string()
    }

    /// 清空内存里的日志（磁盘文件保留）。
    pub fn clear_logs() -> String {
        log::clear();
        ok()
    }

    /// 以管理员身份重新拉起自己。成功后界面应当退出，否则会有两个窗口。
    pub fn relaunch_elevated() -> String {
        if win32::is_elevated() {
            return fail(tr!(
                "已经是管理员权限了",
                "已具有系統管理員權限",
                "Already running as administrator"
            ));
        }
        if win32::relaunch_elevated() {
            log::info(tr!(
                "已请求以管理员身份重启",
                "已要求以系統管理員身分重新啟動",
                "Requested restart as administrator"
            ));
            ok()
        } else {
            fail(tr!(
                "提权被取消，或者启动失败",
                "已取消提升權限或啟動失敗",
                "Elevation canceled or restart failed"
            ))
        }
    }

    /// 系统当前的「每格滚几行」。
    pub fn system_lines() -> String {
        json!({ "lines": win32::wheel_lines() }).to_string()
    }

    /// 直接把系统行数改成 `lines`（不走钩子的兼容手段）。
    pub fn set_system_lines(lines: u32) -> String {
        if !(1..=25).contains(&lines) {
            return fail(tr!(
                "每格行数要在 1 到 25 之间",
                "每格行數必須介於 1 到 25 之間",
                "Lines per notch must be between 1 and 25"
            ));
        }
        if win32::set_wheel_lines(lines) {
            log::info(tr!(
                "系统每格行数改成 {lines}",
                "系統每格行數改為 {lines}",
                "Set system lines per notch to {lines}"
            ));
            ok()
        } else {
            fail(tr!(
                "改系统滚轮行数失败",
                "無法變更系統滾輪行數",
                "Failed to set system lines per notch"
            ))
        }
    }

    /// 自检：拿当前曲线跑一遍确定的输入，把每一步的倍率与输出格数摊开。
    ///
    /// 不碰真实鼠标，所以可以在界面里随时点，也是「曲线到底怎么算的」的证据。
    pub fn self_test() -> String {
        let config = runtime::config();
        let curve = config.curve();

        let probes: Vec<f32> = vec![3.3, 6.0, 9.0, 12.0, 18.0, 24.0, 33.0];
        let curve_rows: Vec<_> = probes
            .iter()
            .map(|velocity| json!({ "velocity": velocity, "gain": curve.gain(*velocity) }))
            .collect();

        // 模拟：每 40ms 滚一格，连滚 12 格。
        let mut meter = Meter::default();
        let mut acc = Accumulator::default();
        let mut steps = Vec::new();
        let mut out_total = 0;
        let mut at = 1_000u64;
        for _ in 0..12 {
            at += 40;
            let velocity = meter.velocity(at, 1);
            let gain = curve.gain(velocity);
            let out = acc.push(1, gain);
            out_total += out;
            steps.push(json!({ "velocity": velocity, "gain": gain, "out": out }));
        }

        log::info(tr!(
            "自检：连滚 12 格（40ms 一格）→ 输出 {out_total} 格",
            "自我測試：連續捲動 12 格（每格 40ms）→ 輸出 {out_total} 格",
            "Self-test: 12 notches at 40 ms intervals → {out_total} output notches"
        ));
        json!({
            "curve": curve_rows,
            "burst": { "detents": 12, "intervalMs": 40, "out": out_total },
            "steps": steps,
        })
        .to_string()
    }
}
