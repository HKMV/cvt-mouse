//! 更新错误保留类型与原始参数，切换语言时已有的失败通知也会更新。
use serde::{Serialize, Serializer};
use std::fmt;

#[derive(Clone, Debug)]
pub(crate) enum UpdateError {
    Check(String),
    ReadVersion,
    BadVersion,
    NoStable,
    BadHash,
    NoHash,
    Size,
    Interrupted,
    Incomplete,
    Hash,
    Open,
    Missing,
    Invalid,
    NoWrite,
    Extract,
    Truncated,
    Save,
    Mismatch,
    GetChecksum,
    ReadChecksum,
    Connect,
    Response,
    StartCheck,
    StartDownload,
    Folder,
    Target,
    Backup,
    Restore(String),
    Move(String),
    LaunchBackup(String),
    Launch(String),
}

impl fmt::Display for UpdateError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        macro_rules! tr_update {
            ($zh:literal, $tw:literal, $en:literal) => {
                match crate::i18n::locale_tag() {
                    "en" => write!(f, $en),
                    "zh-TW" => write!(f, $tw),
                    _ => write!(f, $zh),
                }
            };
        }
        match self {
            Self::Check(e) => tr_update!(
                "无法检查 GitHub 更新（{e}）",
                "無法檢查 GitHub 更新（{e}）",
                "Could not check GitHub for updates ({e})"
            ),
            Self::ReadVersion => tr_update!(
                "无法读取版本信息",
                "無法讀取版本資訊",
                "Could not read version information"
            ),
            Self::BadVersion => tr_update!(
                "版本信息格式错误",
                "版本資訊格式錯誤",
                "Invalid version information"
            ),
            Self::NoStable => tr_update!(
                "未找到正式版本",
                "找不到正式版本",
                "No stable release found"
            ),
            Self::BadHash => tr_update!(
                "校验值格式错误",
                "驗證碼格式錯誤",
                "Invalid checksum format"
            ),
            Self::NoHash => tr_update!(
                "发布包的 SHA-256 校验信息缺失或有误",
                "發行檔的 SHA-256 驗證資料遺失或無效",
                "Missing or invalid SHA-256 checksum"
            ),
            Self::Size => tr_update!("更新包大小异常", "更新檔大小異常", "Unexpected update size"),
            Self::Interrupted => tr_update!(
                "下载中断，请重试",
                "下載中斷，請重試",
                "Download interrupted. Please try again."
            ),
            Self::Incomplete => tr_update!(
                "更新包下载不完整",
                "更新檔下載不完整",
                "Incomplete update download"
            ),
            Self::Hash => tr_update!(
                "更新包 SHA-256 校验失败，已取消安装",
                "更新檔 SHA-256 驗證失敗，已取消安裝",
                "SHA-256 verification failed. Installation canceled."
            ),
            Self::Open => tr_update!(
                "无法打开更新包",
                "無法開啟更新檔",
                "Could not open the update archive"
            ),
            Self::Missing => tr_update!(
                "更新包中缺少 CvtMouse.exe",
                "更新檔中缺少 CvtMouse.exe",
                "CvtMouse.exe is missing from the archive"
            ),
            Self::Invalid => tr_update!(
                "更新包中的程序文件异常",
                "更新檔中的程式檔案異常",
                "Invalid executable in the update archive"
            ),
            Self::NoWrite => tr_update!(
                "无法写入程序目录，请检查权限或将程序移到可写目录",
                "無法寫入程式目錄，請檢查權限或移至可寫入的目錄",
                "Cannot write to the app folder. Check permissions or move the app to a writable folder."
            ),
            Self::Extract => tr_update!(
                "解压更新包失败，请检查磁盘空间",
                "解壓縮更新檔失敗，請檢查磁碟空間",
                "Could not extract the update. Check available disk space."
            ),
            Self::Truncated => tr_update!(
                "解压后的程序不完整",
                "解壓縮後的程式不完整",
                "Extracted executable is incomplete"
            ),
            Self::Save => tr_update!(
                "无法保存新版本",
                "無法儲存新版本",
                "Could not save the new version"
            ),
            Self::Mismatch => tr_update!(
                "程序文件与发布版本不符，已取消安装",
                "程式檔案與發行版本不符，已取消安裝",
                "Version mismatch. Installation canceled."
            ),
            Self::GetChecksum => tr_update!(
                "获取更新校验信息失败，请稍后重试",
                "無法取得更新驗證資料，請稍後重試",
                "Could not fetch the checksum. Try again later."
            ),
            Self::ReadChecksum => tr_update!(
                "读取更新校验信息失败",
                "無法讀取更新驗證資料",
                "Could not read the checksum"
            ),
            Self::Connect => tr_update!(
                "连接 GitHub 下载服务器失败，请重试",
                "無法連線至 GitHub 下載伺服器，請重試",
                "Could not connect to GitHub. Please try again."
            ),
            Self::Response => tr_update!(
                "下载服务器未返回完整的更新包",
                "下載伺服器未傳回完整的更新檔",
                "The server returned an incomplete archive"
            ),
            Self::StartCheck => tr_update!(
                "无法启动更新检查",
                "無法啟動更新檢查",
                "Could not start checking for updates"
            ),
            Self::StartDownload => tr_update!(
                "无法启动下载",
                "無法啟動下載",
                "Could not start the download"
            ),
            Self::Folder => tr_update!("找不到程序目录", "找不到程式目錄", "App folder not found"),
            Self::Target => tr_update!("目标版本无效", "目標版本無效", "Invalid target version"),
            Self::Backup => tr_update!(
                "无法备份当前程序，请检查目录权限或文件占用",
                "無法備份目前程式，請檢查目錄權限或檔案是否使用中",
                "Could not back up the app. Check permissions and file locks."
            ),
            Self::Restore(e) => tr_update!(
                "恢复失败，原程序保留在 {e}",
                "還原失敗，原程式保留在 {e}",
                "Restore failed. Original file saved at {e}"
            ),
            Self::Move(e) => tr_update!(
                "替换失败，已恢复旧版（{e}）",
                "替換失敗，已還原舊版（{e}）",
                "Replacement failed. Previous version restored ({e})."
            ),
            Self::LaunchBackup(e) => tr_update!(
                "新版本无法启动，原程序保留在 {e}",
                "無法啟動新版本，原程式保留在 {e}",
                "Could not start the new version. Original file saved at {e}"
            ),
            Self::Launch(e) => tr_update!(
                "启动失败，已恢复旧版（{e}）",
                "啟動失敗，已還原舊版（{e}）",
                "Launch failed. Previous version restored ({e})."
            ),
        }
    }
}

impl Serialize for UpdateError {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}
