//! 从 Cargo.toml 生成版本信息，和 Windows 图标一起编入资源段。

use std::fs;
use std::path::PathBuf;

fn main() {
    // nsh 的开发和测试宿主只依赖本库，不能向它们发送 bin 的链接参数。
    if !cfg!(feature = "standalone") {
        return;
    }
    println!("cargo:rerun-if-changed=assets/icon.ico");
    println!("cargo:rerun-if-changed=app.rc");
    println!("cargo:rerun-if-env-changed=CARGO_PKG_VERSION");

    let version = std::env::var("CARGO_PKG_VERSION").unwrap_or_else(|_| "0.0.0".into());
    let template = fs::read_to_string("app.rc").expect("读不到 app.rc");
    let rc = template
        .replace("@VERSION_QUAD@", &version_quad(&version))
        .replace("@VERSION@", &version);

    let out = PathBuf::from(std::env::var("OUT_DIR").expect("没有 OUT_DIR")).join("app.rc");
    fs::write(&out, rc).expect("写不进生成的 app.rc");

    if cfg!(windows) {
        // 第二个参数是「要不要顺带嵌 manifest」：不嵌，窗口/DPI 由 nsh 的宿主处理。
        let _ = embed_resource::compile(&out, embed_resource::NONE);
    }
}

/// `1.2.3` → `1,2,3,0`；预发布后缀（`1.2.3-beta.1`）只取前三段数字。
///
/// 四段式版本号是 `FILEVERSION` 的硬要求（每段 0..=65535），缺的按 0 补。
fn version_quad(version: &str) -> String {
    let core = version.split(['-', '+']).next().unwrap_or(version);
    let mut parts: Vec<u16> = core
        .split('.')
        .map(|segment| segment.parse::<u16>().unwrap_or(0))
        .collect();
    parts.resize(4, 0);
    parts
        .iter()
        .map(u16::to_string)
        .collect::<Vec<_>>()
        .join(",")
}
