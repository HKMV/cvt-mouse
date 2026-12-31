//! Windows 单文件更新涉及的系统调用。版本资源布局见根目录 app.rc。

use std::io;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use std::ptr;

use semver::Version;
use windows_sys::Win32::Foundation::{CloseHandle, ERROR_INVALID_PARAMETER, WAIT_OBJECT_0};
use windows_sys::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, MoveFileW, VS_FIXEDFILEINFO, VerQueryValueW,
};
use windows_sys::Win32::System::Threading::{
    OpenProcess, PROCESS_SYNCHRONIZE, WaitForSingleObject,
};

fn wide(path: &Path) -> Vec<u16> {
    path.as_os_str().encode_wide().chain(Some(0)).collect()
}

/// 仅识别 CvtMouse 自己的程序资源。读取版本信息不运行目标程序。
pub fn file_version(path: &Path) -> Option<Version> {
    let name = wide(path);
    // SAFETY: 文件名以 NUL 结尾，第二个参数允许为空。
    let size = unsafe { GetFileVersionInfoSizeW(name.as_ptr(), ptr::null_mut()) };
    if !(1..=1024 * 1024).contains(&size) {
        return None;
    }
    let mut data = vec![0u8; size as usize];
    let block = data.as_mut_ptr().cast();
    let mut field = ptr::null_mut();
    let mut len = 0;
    // SAFETY: block 有 size 字节。查询结果指向 data 内部，读取前检查长度，
    // 使用 read_unaligned 避免假设资源的对齐，所有读取均在 data 生命周期内。
    unsafe {
        if GetFileVersionInfoW(name.as_ptr(), 0, size, block) == 0
            || VerQueryValueW(
                block,
                windows_sys::w!("\\StringFileInfo\\080404B0\\ProductName"),
                &mut field,
                &mut len,
            ) == 0
            || len != 9
            || field.is_null()
        {
            return None;
        }
        let product = std::slice::from_raw_parts(field.cast::<u8>(), 18);
        if product != b"C\0v\0t\0M\0o\0u\0s\0e\0\0\0" {
            return None;
        }
        if VerQueryValueW(block, windows_sys::w!("\\"), &mut field, &mut len) == 0
            || (len as usize) < size_of::<VS_FIXEDFILEINFO>()
            || field.is_null()
        {
            return None;
        }
        let info = field.cast::<VS_FIXEDFILEINFO>().read_unaligned();
        (info.dwSignature == 0xfeef04bd).then(|| {
            Version::new(
                (info.dwProductVersionMS >> 16).into(),
                (info.dwProductVersionMS & 0xffff).into(),
                (info.dwProductVersionLS >> 16).into(),
            )
        })
    }
}

/// 目标已存在时拒绝替换，保护程序目录中的其他文件。
pub fn move_new(from: &Path, to: &Path) -> io::Result<()> {
    // SAFETY: 两个临时 UTF-16 路径都以 NUL 结尾，且在调用返回前一直有效。
    if unsafe { MoveFileW(wide(from).as_ptr(), wide(to).as_ptr()) } != 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// nsh 的单实例互斥量在进程退出时才释放，必须在进入新宿主之前等待。
pub fn wait_for_exit(pid: u32) -> bool {
    // SAFETY: 仅申请等待权限，有效句柄在等待结束后关闭一次。
    unsafe {
        let handle = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
        if handle.is_null() {
            return io::Error::last_os_error().raw_os_error()
                == Some(ERROR_INVALID_PARAMETER as i32);
        }
        let exited = WaitForSingleObject(handle, 15_000) == WAIT_OBJECT_0;
        CloseHandle(handle);
        exited
    }
}
