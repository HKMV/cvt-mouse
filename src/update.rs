//! 单文件程序的更新流程。只有 src/main.rs 启用，开发宿主和测试进程不能更新自身。

mod error;
use crate::i18n::tr;
pub(crate) use error::UpdateError;

use std::path::{Path, PathBuf};
use std::process::{self, Command};
use std::sync::{Mutex, MutexGuard, OnceLock};

use semver::Version;
use serde::Serialize;

use crate::infra::{log, release};
use crate::sys::update::{file_version, move_new, wait_for_exit};

const CURRENT: &str = env!("CARGO_PKG_VERSION");
const PARENT: &str = "--cvtmouse-updated-from=";
static APP: OnceLock<PathBuf> = OnceLock::new();
static PREVIOUS: OnceLock<PathBuf> = OnceLock::new();
static STATE: Mutex<State> = Mutex::new(State::Disabled);

#[derive(Clone, Serialize)]
#[serde(tag = "phase", rename_all = "camelCase")]
pub(crate) enum State {
    Disabled,
    Checking,
    Current,
    Available {
        version: String,
    },
    Downloading {
        version: String,
        received: u64,
        total: Option<u64>,
    },
    Installing,
    Failed {
        error: UpdateError,
        version: Option<String>,
    },
}

fn state() -> MutexGuard<'static, State> {
    STATE.lock().unwrap_or_else(|e| e.into_inner())
}

pub(crate) fn snapshot() -> State {
    state().clone()
}

fn backup(exe: &Path, pid: u32) -> PathBuf {
    let mut name = exe.as_os_str().to_owned();
    name.push(format!(".old-{pid}"));
    name.into()
}

/// 在 nsh 获取单实例锁之前登记真实程序路径。新进程先等旧进程完全退出。
pub fn prepare_update() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    if let Some(pid) = std::env::args_os()
        .nth(1)
        .and_then(|arg| arg.to_str()?.strip_prefix(PARENT)?.parse::<u32>().ok())
        .filter(|pid| *pid != 0 && *pid != process::id())
    {
        let old = backup(&exe, pid);
        if file_version(&old).is_some_and(|v| newer(CURRENT, &v)) && wait_for_exit(pid) {
            // 等 Backend.boot 真正执行之后再清理备份。启动过程中出错时保留旧版。
            let _ = PREVIOUS.set(old);
        }
    }
    let _ = APP.set(exe);
}

fn newer(candidate: &str, current: &Version) -> bool {
    Version::parse(candidate).is_ok_and(|v| v.pre.is_empty() && v.build.is_empty() && v > *current)
}

fn fail(error: UpdateError, version: Option<String>) {
    log::warn(tr!(
        "更新失败，{error}",
        "更新失敗，{error}",
        "Update failed: {error}"
    ));
    *state() = State::Failed { error, version };
}

/// 启动检查只运行一次，手动检查与后台下载互斥。
pub(crate) fn check(automatic: bool) {
    let mut guard = state();
    if APP.get().is_none()
        || (automatic && !matches!(*guard, State::Disabled))
        || matches!(
            *guard,
            State::Checking | State::Downloading { .. } | State::Installing
        )
    {
        return;
    }
    *guard = State::Checking;
    drop(guard);
    if std::thread::Builder::new()
        .name("update-check".into())
        .spawn(move || {
            if automatic
                && let Some(old) = PREVIOUS.get()
                && let Err(e) = std::fs::remove_file(old)
            {
                log::warn(tr!(
                    "清理更新备份失败（{e}）",
                    "無法清除更新備份（{e}）",
                    "Could not remove update backup ({e})"
                ));
            }
            match release::latest() {
                Ok(latest) => {
                    let current = Version::parse(CURRENT).expect("Cargo package version");
                    if latest > current {
                        log::info(tr!(
                            "发现新版本 v{latest}",
                            "發現新版本 v{latest}",
                            "Version {latest} is available"
                        ));
                        *state() = State::Available {
                            version: latest.to_string(),
                        };
                    } else {
                        log::debug(tr!(
                            "当前版本 v{CURRENT}，GitHub 正式版 v{latest}，无需更新",
                            "目前版本 v{CURRENT}，GitHub 正式版 v{latest}，無需更新",
                            "Current version {CURRENT}, latest release {latest}. No update needed."
                        ));
                        *state() = State::Current;
                    }
                }
                Err(e) => fail(e, None),
            }
        })
        .is_err()
    {
        fail(UpdateError::StartCheck, None);
    }
}

/// 仅用户点击后调用。只接受后台刚查到的版本，连续点击不会启动多个下载。
pub(crate) fn download() {
    let Some(exe) = APP.get() else { return };
    let mut guard = state();
    let version = match &*guard {
        State::Available { version }
        | State::Failed {
            version: Some(version),
            ..
        } => version.clone(),
        _ => return,
    };
    *guard = State::Downloading {
        version: version.clone(),
        received: 0,
        total: None,
    };
    drop(guard);
    let retry = version.clone();
    if std::thread::Builder::new()
        .name("update-download".into())
        .spawn(move || {
            if let Err(e) = apply(exe, &version) {
                fail(e, Some(version));
            }
        })
        .is_err()
    {
        fail(UpdateError::StartDownload, Some(retry));
    }
}

/// 托盘退出时取消未完成的下载，已经进入替换阶段则等待交接结束。
pub(crate) fn cancel_on_exit() {
    *state() = State::Disabled;
}

fn apply(exe: &Path, version: &str) -> Result<(), UpdateError> {
    let dir = exe.parent().ok_or(UpdateError::Folder)?;
    let target = Version::parse(version).map_err(|_| UpdateError::Target)?;
    log::info(tr!(
        "开始下载 CvtMouse v{version}",
        "開始下載 CvtMouse v{version}",
        "Downloading CvtMouse v{version}"
    ));
    let staged = release::download(&target, dir, |bytes, length| {
        if let State::Downloading {
            received, total, ..
        } = &mut *state()
        {
            *received = bytes;
            *total = length;
        }
    })?;
    let mut guard = state();
    if !matches!(*guard, State::Downloading { .. }) {
        return Ok(());
    }
    *guard = State::Installing;
    let pid = process::id();
    let old = backup(exe, pid);
    // 持锁完成短暂的替换和启动，防止托盘退出恰好打断两次改名。
    replace(exe, &staged, &old, || {
        Command::new(exe)
            .arg(format!("{PARENT}{pid}"))
            .spawn()
            .map(|_| ())
    })?;
    crate::runtime::shutdown();
    process::exit(0)
}

/// 运行中的 EXE 允许改名。移入或启动失败时将原文件放回，旧进程继续运行。
fn replace(
    exe: &Path,
    staged: &Path,
    old: &Path,
    launch: impl FnOnce() -> std::io::Result<()>,
) -> Result<(), UpdateError> {
    move_new(exe, old).map_err(|_| UpdateError::Backup)?;
    let restore =
        || move_new(old, exe).map_err(|_| UpdateError::Restore(old.display().to_string()));
    if let Err(e) = move_new(staged, exe) {
        restore()?;
        return Err(UpdateError::Move(e.to_string()));
    }
    if let Err(e) = launch() {
        move_new(exe, staged).map_err(|_| UpdateError::LaunchBackup(old.display().to_string()))?;
        restore()?;
        return Err(UpdateError::Launch(e.to_string()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handoff_only_accepts_a_higher_stable_version() {
        let current = Version::new(0, 1, 9);
        assert!(newer("0.1.10", &current));
        for version in ["0.1.9", "0.1.8", "0.2.0-rc.1", "invalid"] {
            assert!(!newer(version, &current));
        }
    }

    #[test]
    fn restores_original_when_move_or_launch_fails() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("滚轮 工具.exe");
        let old = backup(&exe, 1);
        let staged = dir.path().join("stage.exe");
        std::fs::write(&exe, b"original").unwrap();
        assert!(replace(&exe, &staged, &old, || panic!("must not launch")).is_err());
        assert_eq!(std::fs::read(&exe).unwrap(), b"original");
        std::fs::write(&staged, b"next").unwrap();
        assert!(replace(&exe, &staged, &old, || Err(std::io::Error::other("busy"))).is_err());
        assert_eq!(std::fs::read(&exe).unwrap(), b"original");
        assert_eq!(std::fs::read(&staged).unwrap(), b"next");
        assert!(!old.exists());
    }

    #[test]
    fn preserves_neighbors_and_never_overwrites_a_backup() {
        let dir = tempfile::tempdir().unwrap();
        let exe = dir.path().join("mouse.exe");
        let old = backup(&exe, 1);
        let staged = dir.path().join("stage.exe");
        let sibling = dir.path().join("settings.json");
        std::fs::write(&sibling, b"unchanged").unwrap();
        std::fs::write(&exe, b"original").unwrap();
        std::fs::write(&old, b"existing").unwrap();
        std::fs::write(&staged, b"next").unwrap();
        assert!(replace(&exe, &staged, &old, || Ok(())).is_err());
        assert_eq!(std::fs::read(&old).unwrap(), b"existing");
        let other = backup(&exe, 2);
        replace(&exe, &staged, &other, || Ok(())).unwrap();
        assert_eq!(std::fs::read(&other).unwrap(), b"original");
        assert_eq!(std::fs::read(&exe).unwrap(), b"next");
        assert_eq!(std::fs::read(&sibling).unwrap(), b"unchanged");
    }
}
