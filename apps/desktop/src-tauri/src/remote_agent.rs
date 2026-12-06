//! 手机远程连接（PC Agent）的启停与状态。
//!
//! 只做三件事：查进程、拉起来、停掉。开机自启不在这里做——用户明确选择
//! "重启后手动点一次"，所以桌面端提供按钮即可。

use serde::Serialize;
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;
#[cfg(windows)]
const DETACHED_PROCESS: u32 = 0x0000_0008;

const AGENT_EXE: &str = "fjk-remote-agent.exe";

#[derive(Serialize)]
pub struct RemoteAgentStatus {
    pub running: bool,
    pub exe_path: String,
    pub exe_exists: bool,
    pub config_exists: bool,
    pub config_path: String,
    pub pid: Option<u32>,
}

fn agent_dir() -> Option<PathBuf> {
    let appdata = std::env::var_os("APPDATA")?;
    Some(PathBuf::from(appdata).join("com.fjk.agent"))
}

fn exe_path() -> PathBuf {
    agent_dir()
        .map(|dir| dir.join("bin").join(AGENT_EXE))
        .unwrap_or_else(|| PathBuf::from(AGENT_EXE))
}

fn config_path() -> PathBuf {
    agent_dir()
        .map(|dir| dir.join("remote-agent.json"))
        .unwrap_or_else(|| PathBuf::from("remote-agent.json"))
}

/// 用 tasklist 查进程：按映像名筛，再核对可执行路径，避免误判同名程序。
#[cfg(windows)]
fn find_agent_pid() -> Option<u32> {
    let output = Command::new("tasklist")
        .args(["/FI", &format!("IMAGENAME eq {AGENT_EXE}"), "/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;

    let text = String::from_utf8_lossy(&output.stdout);
    for line in text.lines() {
        let line = line.trim();
        if !line.starts_with('"') {
            continue;
        }
        let fields: Vec<&str> = line.split("\",\"").collect();
        if fields.len() < 2 {
            continue;
        }
        let pid_field = fields[1].trim_matches('"');
        if let Ok(pid) = pid_field.parse::<u32>() {
            return Some(pid);
        }
    }

    None
}

#[cfg(not(windows))]
fn find_agent_pid() -> Option<u32> {
    None
}

#[tauri::command]
pub async fn remote_agent_status() -> Result<RemoteAgentStatus, String> {
    let exe = exe_path();
    let config = config_path();
    let pid = find_agent_pid();

    Ok(RemoteAgentStatus {
        running: pid.is_some(),
        exe_path: exe.to_string_lossy().to_string(),
        exe_exists: exe.is_file(),
        config_exists: config.is_file(),
        config_path: config.to_string_lossy().to_string(),
        pid,
    })
}

#[tauri::command]
pub async fn remote_agent_start() -> Result<RemoteAgentStatus, String> {
    if find_agent_pid().is_some() {
        // 单实例：两个 agent 会互相顶替中继上的控制连接，必须拦住。
        return remote_agent_status().await;
    }

    let exe = exe_path();
    let config = config_path();

    if !exe.is_file() {
        return Err(format!("未找到连接器：{}", exe.to_string_lossy()));
    }
    if !config.is_file() {
        return Err(format!("未找到配置：{}", config.to_string_lossy()));
    }

    let mut command = Command::new(&exe);
    command.arg("-config").arg(&config);

    #[cfg(windows)]
    command
        .creation_flags(CREATE_NO_WINDOW | DETACHED_PROCESS)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null());

    command
        .spawn()
        .map_err(|error| format!("启动失败：{error}"))?;

    // 给进程一点时间出现，避免前端立刻刷新时看到"未运行"。
    for _ in 0..10 {
        std::thread::sleep(std::time::Duration::from_millis(100));
        if find_agent_pid().is_some() {
            break;
        }
    }

    remote_agent_status().await
}

#[tauri::command]
pub async fn remote_agent_stop() -> Result<RemoteAgentStatus, String> {
    if let Some(pid) = find_agent_pid() {
        let mut command = Command::new("taskkill");
        command.args(["/PID", &pid.to_string(), "/F"]);

        #[cfg(windows)]
        command.creation_flags(CREATE_NO_WINDOW);

        let output = command
            .output()
            .map_err(|error| format!("停止失败：{error}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("停止失败：{}", stderr.trim()));
        }
    }

    for _ in 0..10 {
        std::thread::sleep(std::time::Duration::from_millis(100));
        if find_agent_pid().is_none() {
            break;
        }
    }

    remote_agent_status().await
}
