//! 称呼与头像：把「Agent」这个名字和头像交给用户自己定。
//!
//! 头像文件放在 `%APPDATA%\com.fjk.agent\avatar`，用户把图片丢进去，
//! 设置页会列出来点选；选中的文件名记在 identity.json。
//! 不引入文件选择对话框（仓库里没有 dialog 插件，也不值得为此加依赖）。

use std::fs;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

const MAX_AVATAR_BYTES: u64 = 8 * 1024 * 1024;
const AVATAR_EXTS: [&str; 7] = ["png", "jpg", "jpeg", "webp", "gif", "bmp", "ico"];

fn app_dir() -> Result<PathBuf, String> {
    let appdata = std::env::var("APPDATA").map_err(|_| "无法获取 APPDATA".to_string())?;
    Ok(PathBuf::from(appdata).join("com.fjk.agent"))
}

pub fn avatar_dir() -> Result<PathBuf, String> {
    let dir = app_dir()?.join("avatar");
    fs::create_dir_all(&dir).map_err(|error| format!("创建头像目录失败：{error}"))?;
    Ok(dir)
}

fn identity_path() -> Result<PathBuf, String> {
    Ok(app_dir()?.join("identity.json"))
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Identity {
    /// 对话框里显示的名字。空 = 用默认「Agent」。
    #[serde(default)]
    pub name: String,
    /// 选中的头像文件名（不是路径）。空 = 不显示头像。
    #[serde(default)]
    pub avatar: String,
}

fn load() -> Identity {
    let Ok(path) = identity_path() else {
        return Identity::default();
    };

    let Ok(text) = fs::read_to_string(&path) else {
        return Identity::default();
    };

    serde_json::from_str(&text).unwrap_or_default()
}

fn save(identity: &Identity) -> Result<(), String> {
    let path = identity_path()?;
    let text = serde_json::to_string_pretty(identity).map_err(|error| format!("序列化失败：{error}"))?;
    fs::write(&path, text).map_err(|error| format!("写入失败：{error}"))
}

#[derive(Serialize)]
pub struct AvatarFile {
    pub name: String,
    pub bytes: u64,
}

#[derive(Serialize)]
pub struct IdentityStatus {
    pub name: String,
    pub avatar: String,
    pub dir: String,
    pub avatars: Vec<AvatarFile>,
}

fn is_avatar(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| AVATAR_EXTS.iter().any(|allowed| ext.eq_ignore_ascii_case(allowed)))
        .unwrap_or(false)
}

fn list_avatars(dir: &Path) -> Vec<AvatarFile> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };

    let mut files: Vec<AvatarFile> = entries
        .filter_map(|entry| entry.ok())
        .map(|entry| entry.path())
        .filter(|path| path.is_file() && is_avatar(path))
        .filter_map(|path| {
            let meta = fs::metadata(&path).ok()?;

            if meta.len() > MAX_AVATAR_BYTES {
                return None;
            }

            Some(AvatarFile {
                name: path.file_name()?.to_string_lossy().to_string(),
                bytes: meta.len(),
            })
        })
        .collect();

    files.sort_by(|left, right| left.name.to_lowercase().cmp(&right.name.to_lowercase()));
    files
}

fn status_of(identity: &Identity) -> IdentityStatus {
    let dir = avatar_dir().unwrap_or_default();
    let avatars = list_avatars(&dir);

    // 选中的文件被删了：不报错，当作未选，避免界面上出现空白头像
    let avatar = if avatars.iter().any(|file| file.name == identity.avatar) {
        identity.avatar.clone()
    } else {
        String::new()
    };

    IdentityStatus {
        name: identity.name.clone(),
        avatar,
        dir: dir.display().to_string(),
        avatars,
    }
}

#[tauri::command]
pub async fn identity_status() -> Result<IdentityStatus, String> {
    Ok(status_of(&load()))
}

#[tauri::command]
pub async fn identity_save(name: String, avatar: String) -> Result<IdentityStatus, String> {
    let trimmed = name.trim().chars().take(24).collect::<String>();

    let mut identity = load();

    if !avatar.trim().is_empty() {
        let dir = avatar_dir()?;
        let candidate = dir.join(avatar.trim());

        if !candidate.is_file() || !is_avatar(&candidate) {
            return Err(format!("找不到这个头像：{}", avatar.trim()));
        }
    }

    identity.name = trimmed;
    identity.avatar = avatar.trim().to_string();
    save(&identity)?;

    Ok(status_of(&identity))
}

/// 读取头像图片字节（前端建 Blob URL 显示）。
#[tauri::command]
pub fn identity_read_avatar(name: String) -> Result<tauri::ipc::Response, String> {
    let trimmed = name.trim();

    if trimmed.is_empty() {
        return Err("头像文件名为空".to_string());
    }

    let dir = avatar_dir()?;
    let candidate = dir.join(trimmed);

    // 只允许读取 avatar 目录里的正常文件，挡掉 ../ 之类
    if candidate.file_name().map(|file| file.to_string_lossy().to_string()) != Some(trimmed.to_string()) {
        return Err("非法的头像文件名".to_string());
    }

    let canonical_dir = dir.canonicalize().map_err(|error| format!("定位头像目录失败：{error}"))?;
    let canonical = candidate
        .canonicalize()
        .map_err(|error| format!("找不到头像：{error}"))?;

    if !canonical.starts_with(&canonical_dir) {
        return Err("头像不在头像目录里".to_string());
    }

    let meta = fs::metadata(&canonical).map_err(|error| format!("读取头像信息失败：{error}"))?;

    if meta.len() > MAX_AVATAR_BYTES {
        return Err("头像文件太大（上限 8 MB）".to_string());
    }

    let bytes = fs::read(&canonical).map_err(|error| format!("读取头像失败：{error}"))?;

    Ok(tauri::ipc::Response::new(bytes))
}

#[tauri::command]
pub fn identity_open_dir() -> Result<String, String> {
    let dir = avatar_dir()?;

    let mut command = Command::new("explorer");
    command
        .arg(dir.display().to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    command
        .spawn()
        .map_err(|error| format!("打开头像目录失败：{error}"))?;

    Ok(dir.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn avatar_extensions_are_recognized() {
        assert!(is_avatar(Path::new("a.PNG")));
        assert!(is_avatar(Path::new("b.jpeg")));
        assert!(!is_avatar(Path::new("c.txt")));
        assert!(!is_avatar(Path::new("d")));
    }

    #[test]
    fn identity_defaults_to_empty() {
        let identity = Identity::default();

        assert!(identity.name.is_empty());
        assert!(identity.avatar.is_empty());
    }

    #[test]
    fn identity_json_roundtrip() {
        let identity = Identity {
            name: "小鱼".to_string(),
            avatar: "avatar.png".to_string(),
        };

        let text = serde_json::to_string(&identity).unwrap();
        let back: Identity = serde_json::from_str(&text).unwrap();

        assert_eq!(back.name, "小鱼");
        assert_eq!(back.avatar, "avatar.png");
    }

    #[test]
    fn missing_fields_fall_back_to_empty() {
        let identity: Identity = serde_json::from_str("{}").unwrap();

        assert!(identity.name.is_empty());
    }

    /// 真机联调：把 APPDATA 指到临时目录，走一遍「放图片 → 选中 → 保存 → 读回字节」。
    /// 会改进程环境变量，所以默认忽略，单独跑：
    ///   cargo test --offline live_identity -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_identity_roundtrip() {
        let temp = std::env::temp_dir().join("fjk-identity-test");
        let _ = fs::remove_dir_all(&temp);
        fs::create_dir_all(&temp).unwrap();

        let previous = std::env::var("APPDATA").ok();
        std::env::set_var("APPDATA", &temp);

        let dir = avatar_dir().unwrap();
        // 内容不重要：这里只验证「扩展名 + 大小」这道筛选和读写链路
        let png: Vec<u8> = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01];
        fs::write(dir.join("face.png"), &png).unwrap();
        fs::write(dir.join("ignore.txt"), b"not an image").unwrap();

        let mut identity = load();
        identity.name = "小鱼".to_string();
        identity.avatar = "face.png".to_string();
        save(&identity).unwrap();

        let status = status_of(&load());
        println!("status: name={} avatar={} files={:?}", status.name, status.avatar, status.avatars.iter().map(|f| f.name.clone()).collect::<Vec<_>>());

        assert_eq!(status.name, "小鱼");
        assert_eq!(status.avatar, "face.png");
        assert_eq!(status.avatars.len(), 1, "非图片文件不该出现在列表里");
        assert_eq!(status.avatars[0].name, "face.png");

        // 选中的文件被删掉：状态里应当自动回退成空，而不是报错
        fs::remove_file(dir.join("face.png")).unwrap();
        let after = status_of(&load());
        assert!(after.avatar.is_empty(), "找不到选中文件时应回退为空");

        match previous {
            Some(value) => std::env::set_var("APPDATA", value),
            None => std::env::remove_var("APPDATA"),
        }

        let _ = fs::remove_dir_all(&temp);
    }
}
