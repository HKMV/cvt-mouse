//! Windows 单文件发布入口。开发和测试继续用 nsh 自带的宿主。

#![windows_subsystem = "windows"]

use std::process::ExitCode;

use nsh_core::desktop::MainWindowOptions;
use nsh_platform_windows::{AppOptions, AppSource, Bundle, Limits, run_app};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    id: String,
    name: String,
    single_instance: bool,
    window: serde_json::Value,
}

fn main() -> ExitCode {
    cvtmouse::prepare_update();
    let manifest: Manifest =
        serde_json::from_str(include_str!("../nsh.json")).expect("invalid embedded nsh.json");
    let window = MainWindowOptions::from_json(&manifest.window).expect("invalid window options");
    nsh_platform_windows::set_ui_sets(vec![nsh_base::registry(), cvtmouse::__nsh_native_module()]);

    // SAFETY: package.ps1 先核对 CLI 与运行时版本，再用该 CLI 从项目源码构建字节码。
    // 只使用编译进本 exe 的字节，不读取外部文件、环境变量或可写缓存里的代码。
    let code = include_bytes!("../.nsh/standalone/bundle.nshc");
    let mut bundle = unsafe { Bundle::bytecode(code.to_vec()) };
    bundle.app_id = Some(manifest.id.clone());
    bundle.main_window = Some(window);
    let options = AppOptions {
        app_id: manifest.id,
        title: manifest.name,
        single_instance: manifest.single_instance,
        limits: Limits::standalone(),
        ..AppOptions::default()
    };
    run_app(AppSource::Bundle(bundle), options)
}
