//! 只读取本项目的 GitHub 正式版。版本、文件名和压缩包内路径都不由 UI 传入。

use std::io::{self, Cursor, Read};
use std::path::Path;
use std::time::Duration;

use semver::Version;
use sha2::{Digest, Sha256};
use tempfile::TempPath;
use ureq::tls::{RootCerts, TlsConfig, TlsProvider};
use zip::ZipArchive;

use crate::sys::update::file_version;
use crate::update::UpdateError;

const RELEASES: &str = "https://github.com/HKMV/cvt-mouse/releases";
const MAX_ZIP: u64 = 64 * 1024 * 1024;
const MAX_EXE: u64 = 128 * 1024 * 1024;
const EXE_ENTRY: &str = "CvtMouse/CvtMouse.exe";

fn client(redirects: u32, seconds: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .user_agent(concat!("CvtMouse/", env!("CARGO_PKG_VERSION")))
        .https_only(true)
        .tls_config(
            TlsConfig::builder()
                .provider(TlsProvider::NativeTls)
                .root_certs(RootCerts::PlatformVerifier)
                .build(),
        )
        .max_redirects(redirects)
        .timeout_connect(Some(Duration::from_secs(10)))
        .timeout_per_read(Some(Duration::from_secs(20)))
        .timeout_global(Some(Duration::from_secs(seconds)))
        .build()
        .into()
}

fn stable_version(tag: &str) -> Option<Version> {
    let version = Version::parse(tag.strip_prefix('v')?).ok()?;
    (version.pre.is_empty() && version.build.is_empty()).then_some(version)
}

fn tag_location(location: &str) -> Option<Version> {
    let path = location
        .strip_prefix("https://github.com")
        .unwrap_or(location);
    stable_version(path.strip_prefix("/HKMV/cvt-mouse/releases/tag/")?)
}

/// 优先读取跳转目标，不消耗 GitHub API 匿名额度。只有跳转不可用时再查 API。
pub fn latest() -> Result<Version, UpdateError> {
    if let Ok(response) = client(0, 15).get(format!("{RELEASES}/latest")).call()
        && response.status().is_redirection()
        && let Some(location) = response
            .headers()
            .get("location")
            .and_then(|v| v.to_str().ok())
        && let Some(version) = tag_location(location)
    {
        return Ok(version);
    }
    let mut response = client(3, 15)
        .get("https://api.github.com/repos/HKMV/cvt-mouse/releases/latest")
        .call()
        .map_err(|e| UpdateError::Check(e.to_string()))?;
    let mut bytes = Vec::new();
    response
        .body_mut()
        .as_reader()
        .take(512 * 1024)
        .read_to_end(&mut bytes)
        .map_err(|_| UpdateError::ReadVersion)?;
    let info: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| UpdateError::BadVersion)?;
    info["tag_name"]
        .as_str()
        .and_then(stable_version)
        .filter(|_| info["draft"] == false && info["prerelease"] == false)
        .ok_or(UpdateError::NoStable)
}

fn checksum(sums: &str, name: &str) -> Result<[u8; 32], UpdateError> {
    let mut hashes = sums.lines().filter_map(|line| {
        let (hash, path) = line.split_once("  ")?;
        (path.strip_prefix("./").unwrap_or(path) == name).then_some(hash)
    });
    match (hashes.next(), hashes.next()) {
        (Some(hash), None) if hash.len() == 64 && hash.bytes().all(|c| c.is_ascii_hexdigit()) => {
            let mut bytes = [0; 32];
            for (i, byte) in bytes.iter_mut().enumerate() {
                *byte = u8::from_str_radix(&hash[i * 2..i * 2 + 2], 16)
                    .map_err(|_| UpdateError::BadHash)?;
            }
            Ok(bytes)
        }
        _ => Err(UpdateError::NoHash),
    }
}

fn read_zip(
    mut reader: impl Read,
    total: Option<u64>,
    expected: &[u8; 32],
    mut progress: impl FnMut(u64, Option<u64>),
) -> Result<Vec<u8>, UpdateError> {
    if total.is_some_and(|size| size == 0 || size > MAX_ZIP) {
        return Err(UpdateError::Size);
    }
    let mut data = Vec::with_capacity(total.unwrap_or(0) as usize);
    let mut digest = Sha256::new();
    let mut buffer = [0; 32 * 1024];
    loop {
        let n = reader
            .read(&mut buffer)
            .map_err(|_| UpdateError::Interrupted)?;
        if n == 0 {
            break;
        }
        let received = (data.len() + n) as u64;
        if received > total.unwrap_or(MAX_ZIP) {
            return Err(UpdateError::Size);
        }
        digest.update(&buffer[..n]);
        data.extend_from_slice(&buffer[..n]);
        progress(received, total);
    }
    if data.is_empty() || total.is_some_and(|size| size != data.len() as u64) {
        return Err(UpdateError::Incomplete);
    }
    if digest.finalize().as_slice() != expected {
        return Err(UpdateError::Hash);
    }
    Ok(data)
}

/// 只读取指定的常规文件，永远不把压缩包中的路径拼入本地路径。
fn extract(data: &[u8], dir: &Path, version: &Version) -> Result<TempPath, UpdateError> {
    let mut zip = ZipArchive::new(Cursor::new(data)).map_err(|_| UpdateError::Open)?;
    let mut entry = zip.by_name(EXE_ENTRY).map_err(|_| UpdateError::Missing)?;
    let size = entry.size();
    if !entry.is_file() || entry.is_symlink() || entry.encrypted() || !(1..=MAX_EXE).contains(&size)
    {
        return Err(UpdateError::Invalid);
    }
    let mut file = tempfile::Builder::new()
        .prefix(".cvtmouse-")
        .suffix(".exe")
        .tempfile_in(dir)
        .map_err(|_| UpdateError::NoWrite)?;
    let count = io::copy(&mut entry.by_ref().take(size + 1), &mut file)
        .map_err(|_| UpdateError::Extract)?;
    if count != size {
        return Err(UpdateError::Truncated);
    }
    file.as_file().sync_all().map_err(|_| UpdateError::Save)?;
    let path = file.into_temp_path();
    if file_version(&path).as_ref() != Some(version) {
        return Err(UpdateError::Mismatch);
    }
    Ok(path)
}

/// 从已确认的固定 tag 下载校验清单和 Windows x64 包，避免检查后发布版本发生变化。
pub fn download(
    version: &Version,
    dir: &Path,
    progress: impl FnMut(u64, Option<u64>),
) -> Result<TempPath, UpdateError> {
    let base = format!("{RELEASES}/download/v{version}");
    let name = format!("CvtMouse-v{version}-windows-x64.zip");
    let http = client(5, 180);
    let sums = http
        .get(format!("{base}/SHA256SUMS.txt"))
        .call()
        .map_err(|_| UpdateError::GetChecksum)?
        .body_mut()
        .with_config()
        .limit(64 * 1024)
        .read_to_string()
        .map_err(|_| UpdateError::ReadChecksum)?;
    let expected = checksum(&sums, &name)?;
    let mut response = http
        .get(format!("{base}/{name}"))
        .call()
        .map_err(|_| UpdateError::Connect)?;
    if response.status() != 200 {
        return Err(UpdateError::Response);
    }
    let total = response
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok()?.parse().ok());
    let data = read_zip(response.body_mut().as_reader(), total, &expected, progress)?;
    extract(&data, dir, version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_only_our_stable_release_tags() {
        let expected = Version::new(1, 10, 0);
        assert_eq!(
            tag_location(&format!("{RELEASES}/tag/v1.10.0")),
            Some(expected.clone())
        );
        assert!(expected > Version::new(1, 9, 9));
        for bad in [
            "v1.0.0-rc.1",
            "v1.0.0+test",
            "v2.0.0/other",
            "v0.1",
            "v2.0.0?x",
        ] {
            assert!(tag_location(&format!("{RELEASES}/tag/{bad}")).is_none());
        }
        assert!(tag_location("https://example.org/HKMV/cvt-mouse/releases/tag/v9.0.0").is_none());
    }

    #[test]
    fn checksum_must_uniquely_match_the_asset() {
        let line = format!("{}  ./app.zip\n", "ab".repeat(32));
        assert_eq!(checksum(&line, "app.zip").unwrap(), [0xab; 32]);
        assert!(checksum(&line, "other.zip").is_err());
        assert!(checksum(&line.repeat(2), "app.zip").is_err());
        assert!(checksum("1234  app.zip", "app.zip").is_err());
    }

    #[test]
    fn rejects_corruption_truncation_and_oversize() {
        let bytes = vec![0x21; 100_000];
        let hash = Sha256::digest(&bytes).into();
        let mut steps = Vec::new();
        let got = read_zip(&bytes[..], None, &hash, |n, total| steps.push((n, total))).unwrap();
        assert_eq!(bytes, got);
        assert_eq!(steps.last(), Some(&(100_000, None)));
        assert!(steps.windows(2).all(|p| p[0].0 < p[1].0));
        assert!(read_zip(&bytes[..], Some(100_001), &hash, |_, _| {}).is_err());
        assert!(read_zip(&bytes[..], Some(MAX_ZIP + 1), &hash, |_, _| {}).is_err());
        assert!(read_zip(&bytes[..], None, &[0; 32], |_, _| {}).is_err());
    }

    #[test]
    fn rejects_unexpected_zip_entries_and_non_executables() {
        let dir = tempfile::tempdir().unwrap();
        for name in ["../CvtMouse.exe", "CvtMouse.exe", EXE_ENTRY] {
            let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
            zip.start_file(name, zip::write::SimpleFileOptions::default())
                .unwrap();
            io::Write::write_all(&mut zip, b"MZnot a valid exe").unwrap();
            let data = zip.finish().unwrap().into_inner();
            assert!(extract(&data, dir.path(), &Version::new(0, 1, 6)).is_err());
            assert_eq!(dir.path().read_dir().unwrap().count(), 0);
        }
    }

    #[test]
    #[ignore = "需要联网，下载已发布的 Windows x64 安装包并核对产品版本"]
    fn github_release_smoke() {
        let version = Version::new(0, 1, 6);
        let latest = latest().unwrap();
        println!("GitHub latest v{latest}");
        assert!(latest >= version);
        let dir = tempfile::tempdir().unwrap();
        let path = download(&version, dir.path(), |_, _| {}).unwrap();
        assert_eq!(file_version(&path), Some(version));
        println!("verified exe {} bytes", path.metadata().unwrap().len());
    }
}
