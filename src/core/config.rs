//! 配置的结构、默认值与校验。
//!
//! 字段名用 camelCase：这份 JSON 既是磁盘格式，也是界面提交草稿的格式，
//! 两边同一套名字，省掉一次翻译。
//!
//! 这里**不碰文件系统**：读盘和落盘在 [`crate::infra::store`]，所以本模块的
//! 校验逻辑可以直接单测。

use crate::i18n::tr;
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use super::curve::{Curve, DEFAULT_CURVE};

/// 变速的实现方式。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// 全局钩子拦下来重注入（默认，能智能变速）。
    #[default]
    Hook,
    /// 直接改 Windows 的「每格滚几行」（兼容模式，不装钩子）。
    System,
}

/// 日志级别：从「只说错误」到「什么都记」。
///
/// 声明顺序就是严重程度的顺序，所以过滤可以直接比大小：一条记录的级别 `<=` 阈值
/// 就该输出。序列化成小写字符串（`"info"`），界面用同一套名字。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Error,
    Warn,
    #[default]
    Info,
    Debug,
}

/// 保存用户选择，不把跟随系统解析出的临时语言写回配置。
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Language {
    #[serde(rename = "zh-CN")]
    Simplified,
    #[serde(rename = "zh-TW")]
    Traditional,
    #[serde(rename = "en")]
    English,
    #[default]
    #[serde(other, rename = "system")]
    System,
}

impl Language {
    pub fn resolve(self, system: &str) -> &str {
        match self {
            Self::System => system,
            Self::Simplified => "zh-CN",
            Self::Traditional => "zh-TW",
            Self::English => "en",
        }
    }
}

/// 一份配置。
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Config {
    pub language: Language,
    /// 总开关。
    pub enabled: bool,
    /// 实现方式。
    pub mode: Mode,
    /// 变速曲线断点 `[[格/秒, 倍率], …]`。
    pub curve: Vec<(f32, f32)>,
    /// 按应用覆盖的倍率，键是小写的 exe 名。
    pub apps: BTreeMap<String, f32>,
    /// 完全不接管的进程（游戏、远程桌面这类）。
    pub skip: Vec<String>,
    /// 按住这些键时不改（保留原生行为：Ctrl+滚轮缩放）。
    pub pass_ctrl: bool,
    pub pass_alt: bool,
    pub pass_shift: bool,
    /// 平滑输出：一次大跳拆成若干小格按节拍发（无级感）。关掉更跟手，但会跳。
    pub smooth: bool,
    /// 兼容模式用的「每格行数」。
    pub system_lines: u32,
    /// 进兼容模式之前系统的原始行数，退出时还原。
    pub original_lines: Option<u32>,
    /// 界面上的日志（内存环形缓冲）只留这一级及以上。
    ///
    /// 默认 `Info`：逐格决策行是 `Debug`，平时不该把界面刷满。
    pub log_level: Level,
    /// 写文件的日志只留这一级及以上。
    ///
    /// 默认 `Debug`：出问题时事后能查（`measure.ps1` 这类实测脚本也读这些行）。
    pub log_file_level: Level,
}

impl Default for Config {
    fn default() -> Self {
        Config {
            language: Language::System,
            enabled: true,
            mode: Mode::Hook,
            curve: DEFAULT_CURVE.to_vec(),
            apps: BTreeMap::new(),
            skip: Vec::new(),
            pass_ctrl: true,
            pass_alt: true,
            pass_shift: true,
            smooth: true,
            system_lines: 3,
            original_lines: None,
            log_level: Level::Info,
            log_file_level: Level::Debug,
        }
    }
}

impl Config {
    /// 校验一份（可能是界面送来的）配置。
    ///
    /// 错误文案是给用户直接看的：说清哪个值不对、该在什么范围。
    pub fn validate(&self) -> Result<(), String> {
        if self.curve.len() < 2 {
            return Err(tr!(
                "曲线至少要有两个断点",
                "曲線至少需要兩個節點",
                "The curve requires at least two points"
            ));
        }
        for (velocity, gain) in &self.curve {
            if !velocity.is_finite() || *velocity < 0.0 || *velocity > 200.0 {
                return Err(tr!(
                    "速度断点要在 0 到 200 格/秒之间，现在是 {velocity}",
                    "速度節點必須介於 0 到 200 格/秒之間，目前為 {velocity}",
                    "Speed must be between 0 and 200 notches/s, got {velocity}"
                ));
            }
            if !gain.is_finite() || *gain < 0.1 || *gain > 20.0 {
                return Err(tr!(
                    "倍率要在 0.1 到 20 之间，现在是 {gain}",
                    "倍率必須介於 0.1 到 20 之間，目前為 {gain}",
                    "Multiplier must be between 0.1 and 20, got {gain}"
                ));
            }
        }
        for (exe, gain) in &self.apps {
            if exe.trim().is_empty() {
                return Err(tr!(
                    "按应用规则里的程序名不能为空",
                    "應用程式規則中的程式名稱不可空白",
                    "The executable name in an app rule cannot be empty"
                ));
            }
            if !gain.is_finite() || *gain < 0.1 || *gain > 20.0 {
                return Err(tr!(
                    "{exe} 的倍率要在 0.1 到 20 之间，现在是 {gain}",
                    "{exe} 的倍率必須介於 0.1 到 20 之間，目前為 {gain}",
                    "Multiplier for {exe} must be between 0.1 and 20, got {gain}"
                ));
            }
        }
        if self.mode == Mode::System && !(1..=25).contains(&self.system_lines) {
            return Err(tr!(
                "兼容模式的每格行数要在 1 到 25 之间",
                "相容模式的每格行數必須介於 1 到 25 之間",
                "Compatibility mode requires 1 to 25 lines per notch"
            ));
        }
        Ok(())
    }

    /// 这份配置对应的曲线。
    pub fn curve(&self) -> Curve {
        Curve::new(self.curve.clone())
    }

    /// 某个进程的倍率（没单独配置就是 1.0）。
    pub fn app_gain(&self, exe: &str) -> f32 {
        self.apps.get(&exe.to_ascii_lowercase()).copied().unwrap_or(1.0)
    }

    /// 这个进程是不是完全不接管。
    pub fn is_skipped(&self, exe: &str) -> bool {
        self.skip.iter().any(|item| item.eq_ignore_ascii_case(exe))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn language_is_optional_and_round_trips() {
        for input in [
            r#"{"enabled":false}"#,
            r#"{"enabled":false,"language":"fr"}"#,
        ] {
            let config: Config = serde_json::from_str(input).unwrap();
            assert!(!config.enabled);
            assert_eq!(config.language, Language::System);
            assert_eq!(config.language.resolve("zh-TW"), "zh-TW");
        }
        for tag in ["system", "en", "zh-CN", "zh-TW"] {
            let config: Config =
                serde_json::from_value(serde_json::json!({"language":tag})).unwrap();
            assert_eq!(serde_json::to_value(&config).unwrap()["language"], tag);
        }
    }

    #[test]
    fn default_config_is_valid() {
        Config::default().validate().unwrap();
    }

    #[test]
    fn gain_out_of_range_is_rejected() {
        let mut config = Config::default();
        config.curve = vec![(0.0, 1.0), (12.0, 50.0)];
        let error = config.validate().unwrap_err();
        assert!(error.contains("倍率"), "错误文案要说清是倍率：{error}");
    }

    #[test]
    fn system_mode_lines_must_be_in_range() {
        let mut config = Config::default();
        config.mode = Mode::System;
        config.system_lines = 0;
        assert!(config.validate().is_err());
    }

    #[test]
    fn app_gain_lookup_ignores_case() {
        let mut config = Config::default();
        config.apps.insert("code.exe".to_string(), 2.0);
        assert_eq!(config.app_gain("CODE.EXE"), 2.0);
        assert_eq!(config.app_gain("other.exe"), 1.0);
    }

    #[test]
    fn log_levels_default_to_quiet_ui_and_verbose_file() {
        // 界面默认只要 Info 及以上（逐格决策行是 Debug，不该刷界面）；
        // 文件默认到 Debug（事后排查、实测脚本都要读这些行）。
        let config = Config::default();
        assert_eq!(config.log_level, Level::Info);
        assert_eq!(config.log_file_level, Level::Debug);
    }

    #[test]
    fn level_order_goes_from_quiet_to_loud() {
        // 过滤用的是 `记录级别 <= 阈值`，所以这个顺序就是「阈值」的语义，别改。
        assert!(Level::Error < Level::Warn);
        assert!(Level::Warn < Level::Info);
        assert!(Level::Info < Level::Debug);
    }

    #[test]
    fn level_is_written_as_a_lowercase_word() {
        let text = serde_json::to_string(&Level::Debug).unwrap();
        assert_eq!(text, "\"debug\"");
        assert_eq!(serde_json::from_str::<Level>("\"warn\"").unwrap(), Level::Warn);
        // 拼错不该静默变成默认值：整个配置解析失败，由 store 退回默认并记一条 warn。
        assert!(serde_json::from_str::<Level>("\"verbose\"").is_err());
    }
}
