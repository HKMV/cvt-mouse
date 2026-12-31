//! 钩子、注入线程和后台更新共享当前语言。读取不加锁、不访问磁盘。
use std::sync::atomic::{AtomicU8, Ordering};

static LANGUAGE: AtomicU8 = AtomicU8::new(0);

pub(crate) fn set_locale(tag: &str) {
    LANGUAGE.store(
        match tag {
            "zh-CN" => 0,
            "zh-TW" => 1,
            _ => 2,
        },
        Ordering::Relaxed,
    );
}

pub(crate) fn locale_tag() -> &'static str {
    match LANGUAGE.load(Ordering::Relaxed) {
        0 => "zh-CN",
        1 => "zh-TW",
        _ => "en",
    }
}

// format! 在编译期校验每种语言的参数，只生成当前语言的文本。
macro_rules! tr {
    ($zh:literal, $tw:literal, $en:literal $(, $arg:expr)* $(,)?) => {
        match $crate::i18n::locale_tag() {
            "zh-CN" => format!($zh $(, $arg)*),
            "zh-TW" => format!($tw $(, $arg)*),
            _ => format!($en $(, $arg)*),
        }
    };
}
pub(crate) use tr;
