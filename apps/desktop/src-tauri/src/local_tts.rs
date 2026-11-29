//! 本地音色（GPT-SoVITS）引擎托管。
//!
//! 用户把 GPT-SoVITS 运行环境放在一个「引擎根目录」里（默认 `D:\fjk-voice`），
//! 目录结构：
//!
//! ```text
//! <root>\venv\Scripts\python.exe                     Python 3.10 虚拟环境
//! <root>\GPT-SoVITS\api_v2.py                        官方 HTTP API
//! <root>\config\fjk_tts.yaml                         指向微调权重的推理配置
//! <root>\models\<voice>\weights\*.ckpt|*.pth         微调权重
//! <root>\models\<voice>\ref\*.wav + prompt.txt       参考音频与提示文本
//! ```
//!
//! 推理服务是懒加载的：第一次朗读时启动，空闲 15 分钟后自动退出，
//! 关掉 FJK 时也会尝试结束（避免 1.5 GB 的 Python 进程常驻）。

use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

const PORT: u16 = 9880;
const DEFAULT_ROOT: &str = "D:\\fjk-voice";
const DEFAULT_MODEL: &str = "da_fei_yu";
/// 默认音色：大肥鱼 ssr / 人是猫 分支的「温柔」声线。
const DEFAULT_STYLE: &str = "gentle";
/// 默认语速。原速 1.0 读 47 字要 11.8 秒，偏慢；1.12 约 10.5 秒，接近闲聊节奏。
const DEFAULT_SPEED: f32 = 1.12;
/// 语速允许范围，防止配置写成 0 或离谱的值把引擎搞崩。
const MIN_SPEED: f32 = 0.7;
const MAX_SPEED: f32 = 1.6;
/// 旧布局（`ref/dafeiyu_ref.wav`）当作一个叫 legacy 的音色。
const LEGACY_STYLE: &str = "legacy";
const START_TIMEOUT: Duration = Duration::from_secs(180);
const SPEAK_TIMEOUT_SECS: u64 = 150;
const IDLE_TIMEOUT_SECS: u64 = 15 * 60;
/// 单次请求上限。超长内容由前端分段后逐段调用——这里必须**报错**而不是截断：
/// 静默截断会让「完整朗读」少念几千字却看不出来。
const HARD_TEXT_CHARS: usize = 800;
const MAX_AUDIO_BYTES: u64 = 32 * 1024 * 1024;
const LOG_MAX_BYTES: u64 = 256 * 1024;

/// 最近一次使用时间（unix 秒），空闲回收靠它。
static LAST_USE: AtomicU64 = AtomicU64::new(0);
/// 看门狗线程只启动一次。
static WATCHDOG: AtomicBool = AtomicBool::new(false);

fn now_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn app_dir() -> Result<PathBuf, String> {
    let appdata = std::env::var("APPDATA").map_err(|_| "无法获取 APPDATA".to_string())?;
    Ok(PathBuf::from(appdata).join("com.fjk.agent"))
}

fn voice_dir() -> Result<PathBuf, String> {
    let dir = app_dir()?.join("voice");
    fs::create_dir_all(&dir).ok();
    Ok(dir)
}

fn config_path() -> Result<PathBuf, String> {
    Ok(voice_dir()?.join("local.json"))
}

fn pid_path() -> Result<PathBuf, String> {
    Ok(voice_dir()?.join("local.pid"))
}

fn log_path() -> Result<PathBuf, String> {
    Ok(voice_dir()?.join("local.log"))
}

fn cache_dir() -> Result<PathBuf, String> {
    let dir = voice_dir()?.join("cache").join("local");
    fs::create_dir_all(&dir).ok();
    Ok(dir)
}

#[derive(Serialize, Deserialize, Clone)]
pub struct LocalTtsConfig {
    #[serde(default = "default_root")]
    pub root: String,
    #[serde(default = "default_model")]
    pub model: String,
    /// 当前音色（对应 `styles/<id>/` 目录）。默认温柔声线。
    #[serde(default = "default_style")]
    pub style: String,
    /// 语速倍率。1.0 是模型原速；实测原速偏慢，默认 1.12。
    #[serde(default = "default_speed")]
    pub speed: f32,
}

fn default_root() -> String {
    DEFAULT_ROOT.to_string()
}

fn default_model() -> String {
    DEFAULT_MODEL.to_string()
}

fn default_style() -> String {
    DEFAULT_STYLE.to_string()
}

fn default_speed() -> f32 {
    DEFAULT_SPEED
}

impl Default for LocalTtsConfig {
    fn default() -> Self {
        Self {
            root: default_root(),
            model: default_model(),
            style: default_style(),
            speed: default_speed(),
        }
    }
}

/// 一个音色 = 一段参考音频 + 与它逐字对应的参考文本。
/// GPT-SoVITS 零样本克隆靠这两样东西定音色，权重不用换。
struct Style {
    id: String,
    name: String,
    ref_audio: PathBuf,
    prompt: PathBuf,
}

fn read_style_name(dir: &Path, id: &str) -> String {
    fs::read_to_string(dir.join("name.txt"))
        .ok()
        .map(|text| text.trim().to_string())
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| id.to_string())
}

/// 扫描 `models/<model>/styles/` 下所有音色目录。
///
/// 目录里放 ref.wav + prompt.txt（可选 name.txt 起显示名）就会出现在设置页，
/// 用户自己丢一份参考音频进去不用改代码。
fn list_styles(paths: &Paths) -> Vec<Style> {
    let mut styles: Vec<Style> = Vec::new();

    if let Ok(entries) = fs::read_dir(&paths.styles_dir) {
        let mut dirs: Vec<PathBuf> = entries
            .filter_map(|entry| entry.ok())
            .map(|entry| entry.path())
            .filter(|path| path.is_dir())
            .collect();

        dirs.sort();

        for dir in dirs {
            let Some(id) = dir.file_name().map(|name| name.to_string_lossy().to_string()) else {
                continue;
            };

            let ref_audio = dir.join("ref.wav");
            let prompt = dir.join("prompt.txt");

            if !ref_audio.exists() || !prompt.exists() {
                continue;
            }

            let name = read_style_name(&dir, &id);

            styles.push(Style {
                id,
                name,
                ref_audio,
                prompt,
            });
        }
    }

    // 兼容旧布局：styles/ 为空时用 ref/ 下那套原声
    if styles.is_empty() && paths.legacy_ref.exists() {
        styles.push(Style {
            id: LEGACY_STYLE.to_string(),
            name: "原声参考（旧）".to_string(),
            ref_audio: paths.legacy_ref.clone(),
            prompt: paths.legacy_prompt.clone(),
        });
    }

    styles
}

fn find_style(paths: &Paths, id: &str) -> Option<Style> {
    list_styles(paths).into_iter().find(|style| style.id == id)
}

/// 实际生效的音色：配置里的那个，不存在就退到第一个可用的。
fn active_style(paths: &Paths, config: &LocalTtsConfig) -> Option<Style> {
    find_style(paths, &config.style).or_else(|| list_styles(paths).into_iter().next())
}

fn load_config() -> LocalTtsConfig {
    let Ok(path) = config_path() else {
        return LocalTtsConfig::default();
    };

    let Ok(text) = fs::read_to_string(&path) else {
        return LocalTtsConfig::default();
    };

    serde_json::from_str(&text).unwrap_or_default()
}

fn save_config(config: &LocalTtsConfig) -> Result<(), String> {
    let path = config_path()?;
    let text = serde_json::to_string_pretty(config).map_err(|error| format!("序列化配置失败：{error}"))?;
    fs::write(&path, text).map_err(|error| format!("写入配置失败：{error}"))
}

struct Paths {
    root: PathBuf,
    python: PathBuf,
    api: PathBuf,
    yaml: PathBuf,
    weights_gpt: PathBuf,
    weights_sovits: PathBuf,
    styles_dir: PathBuf,
    legacy_ref: PathBuf,
    legacy_prompt: PathBuf,
}

impl Paths {
    fn resolve(config: &LocalTtsConfig) -> Self {
        let root = PathBuf::from(&config.root);
        let model = root.join("models").join(&config.model);

        Self {
            python: root.join("venv").join("Scripts").join("python.exe"),
            api: root.join("GPT-SoVITS").join("api_v2.py"),
            yaml: root.join("config").join("fjk_tts.yaml"),
            weights_gpt: model.join("weights").join("da_fei_yu-e12.ckpt"),
            weights_sovits: model.join("weights").join("da_fei_yu_e15_s300.pth"),
            styles_dir: model.join("styles"),
            legacy_ref: model.join("ref").join("dafeiyu_ref.wav"),
            legacy_prompt: model.join("ref").join("prompt.txt"),
            root,
        }
    }

    fn missing(&self) -> Vec<String> {
        let mut missing: Vec<String> = [
            (&self.python, "Python 虚拟环境"),
            (&self.api, "GPT-SoVITS api_v2.py"),
            (&self.yaml, "推理配置"),
            (&self.weights_gpt, "GPT(s1) 权重"),
            (&self.weights_sovits, "SoVITS 权重"),
        ]
        .iter()
        .filter(|(path, _)| !path.exists())
        .map(|(path, label)| format!("{label}：{}", path.display()))
        .collect();

        if list_styles(self).is_empty() {
            missing.push(format!("音色（参考音频）：{}", self.styles_dir.display()));
        }

        missing
    }
}

fn port_open() -> bool {
    let Ok(address) = format!("127.0.0.1:{PORT}").parse::<SocketAddr>() else {
        return false;
    };

    TcpStream::connect_timeout(&address, Duration::from_millis(250)).is_ok()
}

fn read_pid() -> Option<u32> {
    let path = pid_path().ok()?;
    fs::read_to_string(path).ok()?.trim().parse().ok()
}

fn taskkill(pid: u32) {
    let mut command = Command::new("taskkill");
    command
        .arg("/PID")
        .arg(pid.to_string())
        .arg("/T")
        .arg("/F")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .stdin(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let _ = command.status();
}

/// 进程映像是否为 python.exe（用于确认端口占用者确实是我们拉起的引擎）。
fn is_python_pid(pid: u32) -> bool {
    let mut command = Command::new("tasklist");
    command
        .arg("/FI")
        .arg(format!("PID eq {pid}"))
        .arg("/FO")
        .arg("CSV")
        .arg("/NH")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    match command.output() {
        Ok(output) => String::from_utf8_lossy(&output.stdout).to_lowercase().contains("python"),
        Err(_) => false,
    }
}

/// 找到监听 9880 的进程。
///
/// uv 建出来的 venv 里 `python.exe` 是个转发器：真正加载模型的是它的子进程。
/// 只按 pid 文件杀转发器会留下孤儿进程（实测会一直占着显存），所以要按端口兜底。
fn port_owner_pid() -> Option<u32> {
    let mut command = Command::new("netstat");
    command
        .arg("-ano")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = command.output().ok()?;
    let text = String::from_utf8_lossy(&output.stdout);

    for line in text.lines() {
        if !line.contains(&format!(":{PORT} ")) || !line.contains("LISTENING") {
            continue;
        }

        if let Some(pid) = line.split_whitespace().last().and_then(|value| value.parse::<u32>().ok()) {
            return Some(pid);
        }
    }

    None
}

/// 结束托管进程（pid 文件记录的那个 + 端口占用者），并清掉 pid。
pub fn kill_server() {
    let had_pid = read_pid();

    if let Some(pid) = had_pid {
        taskkill(pid);
    }

    // 兜底：只有我们确实记录过 pid 时才按端口清孤儿，避免误杀别人的服务
    if had_pid.is_some() {
        for _ in 0..6 {
            if !port_open() {
                break;
            }

            let Some(owner) = port_owner_pid() else {
                break;
            };

            if !is_python_pid(owner) {
                break;
            }

            taskkill(owner);
            std::thread::sleep(Duration::from_millis(350));
        }
    }

    if let Ok(path) = pid_path() {
        let _ = fs::remove_file(path);
    }

    LAST_USE.store(0, Ordering::Relaxed);
}

fn tail_log(lines: usize) -> String {
    let Ok(path) = log_path() else {
        return String::new();
    };

    let Ok(text) = fs::read_to_string(path) else {
        return String::new();
    };

    let collected: Vec<&str> = text.lines().rev().take(lines).collect();

    collected
        .into_iter()
        .rev()
        .collect::<Vec<_>>()
        .join("\n")
        .chars()
        .take(600)
        .collect()
}

#[derive(Serialize)]
pub struct StyleInfo {
    pub id: String,
    pub name: String,
}

#[derive(Serialize)]
pub struct LocalTtsStatus {
    pub configured: bool,
    pub ready: bool,
    pub running: bool,
    pub root: String,
    pub python: String,
    pub api: String,
    pub port: u16,
    pub style: String,
    pub style_name: String,
    pub styles: Vec<StyleInfo>,
    pub speed: f32,
    pub missing: Vec<String>,
    pub detail: String,
}

/// 配置里的语速夹到合法区间（老配置可能是别的值甚至是 0）。
fn clamp_speed(config: &LocalTtsConfig) -> f32 {
    let speed = config.speed;

    if !speed.is_finite() {
        return DEFAULT_SPEED;
    }

    speed.clamp(MIN_SPEED, MAX_SPEED)
}

fn status_of(config: &LocalTtsConfig) -> LocalTtsStatus {
    let paths = Paths::resolve(config);
    let missing = paths.missing();
    let running = port_open();
    let ready = missing.is_empty();

    let styles = list_styles(&paths);
    let active = active_style(&paths, config);
    let style_id = active.as_ref().map(|style| style.id.clone()).unwrap_or_default();
    let style_name = active.as_ref().map(|style| style.name.clone()).unwrap_or_default();

    let detail = if !ready {
        "引擎不完整（缺文件）".to_string()
    } else if running {
        format!("运行中（本地 GPT-SoVITS · {style_name}）")
    } else {
        "已就绪，首次朗读时自动启动（约 20–60 秒）".to_string()
    };

    LocalTtsStatus {
        configured: PathBuf::from(&config.root).is_dir(),
        ready,
        running,
        root: config.root.clone(),
        python: paths.python.display().to_string(),
        api: paths.api.display().to_string(),
        port: PORT,
        style: style_id,
        style_name,
        styles: styles
            .into_iter()
            .map(|style| StyleInfo {
                id: style.id,
                name: style.name,
            })
            .collect(),
        speed: clamp_speed(config),
        missing,
        detail,
    }
}

#[tauri::command(async)]
pub fn voice_local_status() -> LocalTtsStatus {
    status_of(&load_config())
}

#[tauri::command(async)]
pub fn voice_local_set_style(style: String) -> Result<LocalTtsStatus, String> {
    let id = style.trim().to_string();

    if id.is_empty() {
        return Err("音色为空".to_string());
    }

    let mut config = load_config();
    let paths = Paths::resolve(&config);

    if find_style(&paths, &id).is_none() {
        return Err(format!("没有这个音色：{id}"));
    }

    config.style = id;
    save_config(&config)?;

    Ok(status_of(&config))
}

#[tauri::command(async)]
pub fn voice_local_set_speed(speed: f32) -> Result<LocalTtsStatus, String> {
    if !speed.is_finite() {
        return Err("语速不是有效数字".to_string());
    }

    if !(MIN_SPEED..=MAX_SPEED).contains(&speed) {
        return Err(format!("语速需要在 {MIN_SPEED}–{MAX_SPEED} 之间"));
    }

    let mut config = load_config();
    config.speed = speed;
    save_config(&config)?;

    Ok(status_of(&config))
}

#[tauri::command(async)]
pub fn voice_local_set_root(root: String) -> Result<LocalTtsStatus, String> {
    let trimmed = root.trim().to_string();

    if trimmed.is_empty() {
        return Err("路径为空".to_string());
    }

    let dir = PathBuf::from(&trimmed);

    if !dir.is_dir() {
        return Err(format!("目录不存在：{}", dir.display()));
    }

    let mut config = load_config();
    config.root = trimmed;
    save_config(&config)?;

    Ok(status_of(&config))
}

fn start_watchdog() {
    if WATCHDOG.swap(true, Ordering::SeqCst) {
        return;
    }

    std::thread::spawn(|| loop {
        std::thread::sleep(Duration::from_secs(30));

        let last = LAST_USE.load(Ordering::Relaxed);

        if last > 0 && port_open() && now_secs().saturating_sub(last) > IDLE_TIMEOUT_SECS {
            kill_server();
        }
    });
}

/// 启动推理服务（幂等：已在监听就直接返回）。
pub fn ensure_running(config: &LocalTtsConfig) -> Result<(), String> {
    if port_open() {
        return Ok(());
    }

    let paths = Paths::resolve(config);
    let missing = paths.missing();

    if !missing.is_empty() {
        return Err(format!("本地音色引擎未就绪：{}", missing.join("；")));
    }

    // 上次残留的 pid 先清掉，避免端口被占却看不到进程
    if let Some(pid) = read_pid() {
        taskkill(pid);
        let _ = fs::remove_file(pid_path()?);
    }

    let log = log_path()?;

    if let Ok(meta) = fs::metadata(&log) {
        if meta.len() > LOG_MAX_BYTES as u64 {
            let _ = fs::remove_file(&log);
        }
    }

    let stdout = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log)
        .map_err(|error| format!("创建日志失败：{error}"))?;
    let stderr = stdout.try_clone().map_err(|error| format!("创建日志失败：{error}"))?;

    let mut command = Command::new(&paths.python);
    command
        .arg(&paths.api)
        .arg("-c")
        .arg(&paths.yaml)
        .arg("-a")
        .arg("127.0.0.1")
        .arg("-p")
        .arg(PORT.to_string())
        .current_dir(paths.root.join("GPT-SoVITS"))
        .env("PYTHONUTF8", "1")
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::from(stdout))
        .stderr(Stdio::from(stderr));

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let child = command
        .spawn()
        .map_err(|error| format!("启动 Python 失败：{error}（{}）", paths.python.display()))?;
    let pid = child.id();

    let _ = fs::write(pid_path()?, pid.to_string());
    start_watchdog();

    let deadline = Instant::now() + START_TIMEOUT;

    while Instant::now() < deadline {
        if port_open() {
            LAST_USE.store(now_secs(), Ordering::Relaxed);
            return Ok(());
        }

        std::thread::sleep(Duration::from_millis(600));
    }

    kill_server();

    let tail = tail_log(12);

    Err(if tail.is_empty() {
        format!("本地音色引擎启动超时（{} 秒），日志：{}", START_TIMEOUT.as_secs(), log.display())
    } else {
        format!("本地音色引擎启动超时，最后的日志：{tail}")
    })
}

#[tauri::command(async)]
pub fn voice_local_start() -> Result<LocalTtsStatus, String> {
    let config = load_config();
    ensure_running(&config)?;
    Ok(status_of(&config))
}

#[tauri::command(async)]
pub fn voice_local_stop() -> LocalTtsStatus {
    kill_server();
    let config = load_config();
    let mut status = status_of(&config);

    // 端口释放有延迟，等最多 2 秒再报告
    for _ in 0..10 {
        if !port_open() {
            break;
        }
        std::thread::sleep(Duration::from_millis(200));
    }

    status.running = port_open();
    status
}

#[tauri::command]
pub fn voice_local_open_dir() -> Result<String, String> {
    let config = load_config();
    let paths = Paths::resolve(&config);

    Command::new("explorer")
        .arg(paths.root.display().to_string())
        .spawn()
        .map_err(|error| format!("打开目录失败：{error}"))?;

    Ok(paths.root.display().to_string())
}

fn hash_text(text: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;

    for byte in text.as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x1000_0000_01b3);
    }

    format!("{hash:016x}")
}

/// 用 curl 发 JSON 请求（仓库里没有 HTTP 客户端依赖，Windows 自带 curl）。
fn curl_post_json(
    url: &str,
    body_path: &Path,
    out_path: &Path,
    timeout_secs: u64,
) -> Result<u16, String> {
    let mut command = Command::new("curl.exe");
    command
        .arg("-s")
        .arg("-S")
        .arg("--max-time")
        .arg(timeout_secs.to_string())
        .arg("-X")
        .arg("POST")
        .arg("-H")
        .arg("Content-Type: application/json")
        .arg("--data-binary")
        .arg(format!("@{}", body_path.display()))
        .arg("-o")
        .arg(out_path.display().to_string())
        .arg("-w")
        .arg("%{http_code}")
        .arg(url)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let output = command
        .output()
        .map_err(|error| format!("调用 curl 失败：{error}"))?;

    let code_text = String::from_utf8_lossy(&output.stdout).trim().to_string();
    let code: u16 = code_text.parse().unwrap_or(0);

    if code == 0 {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(format!("连接本地引擎失败：{err}"));
    }

    Ok(code)
}

/// 合成语音并返回 wav 字节。
#[tauri::command(async)]
pub fn voice_local_speak(text: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(synth(&text)?))
}

/// 校验收到的文本：不再静默截断，超长直接报错，让调用方分段。
fn clamp_text(text: &str) -> Result<String, String> {
    let cleaned: String = text.trim().chars().collect();

    if cleaned.is_empty() {
        return Err("文本为空".to_string());
    }

    let length = cleaned.chars().count();

    if length > HARD_TEXT_CHARS {
        return Err(format!(
            "文本太长（{length} 字，单次上限 {HARD_TEXT_CHARS} 字）；请分段后逐段朗读"
        ));
    }

    Ok(cleaned)
}

/// 合成主流程（不含 Tauri 层，方便自测）。
pub fn synth(text: &str) -> Result<Vec<u8>, String> {
    let cleaned = clamp_text(text)?;

    let config = load_config();
    let paths = Paths::resolve(&config);

    let style = active_style(&paths, &config)
        .ok_or_else(|| format!("没有可用音色（{} 里缺少 ref.wav + prompt.txt）", paths.styles_dir.display()))?;

    ensure_running(&config)?;

    let speed = clamp_speed(&config);
    let dir = cache_dir()?;
    // 缓存键带上音色与语速：换声线/改语速后不会放出上一版音频
    let key = hash_text(&format!("{}::{speed:.2}::{cleaned}", style.id));
    let cached = dir.join(format!("{key}.wav"));

    if let Ok(meta) = fs::metadata(&cached) {
        if meta.len() > 44 && meta.len() <= MAX_AUDIO_BYTES {
            let bytes = fs::read(&cached).map_err(|error| format!("读取缓存失败：{error}"))?;
            LAST_USE.store(now_secs(), Ordering::Relaxed);
            return Ok(bytes);
        }
    }

    let prompt = fs::read_to_string(&style.prompt)
        .map_err(|error| format!("读取提示文本失败：{error}"))?
        .trim()
        .to_string();

    let body = serde_json::json!({
        "text": cleaned,
        "text_lang": "zh",
        "ref_audio_path": style.ref_audio.display().to_string(),
        "prompt_text": prompt,
        "prompt_lang": "zh",
        "top_k": 15,
        "top_p": 1.0,
        "temperature": 1.0,
        "text_split_method": "cut5",
        "batch_size": 1,
        "speed_factor": speed,
        "seed": -1,
        "media_type": "wav",
        "streaming_mode": false,
        "parallel_infer": true,
        "repetition_penalty": 1.35
    });

    let body_path = dir.join(format!("{key}.json"));
    fs::write(&body_path, body.to_string()).map_err(|error| format!("写入请求失败：{error}"))?;

    let temp = dir.join(format!("{key}.tmp.wav"));

    let code = curl_post_json(
        &format!("http://127.0.0.1:{PORT}/tts"),
        &body_path,
        &temp,
        SPEAK_TIMEOUT_SECS,
    )?;

    let _ = fs::remove_file(&body_path);

    if code != 200 {
        let detail = fs::read_to_string(&temp).unwrap_or_default();
        let _ = fs::remove_file(&temp);

        return Err(format!(
            "本地合成失败（HTTP {code}）：{}",
            detail.trim().chars().take(200).collect::<String>()
        ));
    }

    let bytes = fs::read(&temp).map_err(|error| format!("读取合成结果失败：{error}"))?;

    if bytes.len() <= 44 {
        let _ = fs::remove_file(&temp);
        return Err("本地合成结果为空".to_string());
    }

    if bytes.len() as u64 > MAX_AUDIO_BYTES {
        let _ = fs::remove_file(&temp);
        return Err("本地合成结果过大".to_string());
    }

    let _ = fs::rename(&temp, &cached);
    LAST_USE.store(now_secs(), Ordering::Relaxed);

    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hash_is_deterministic() {
        assert_eq!(hash_text("你好"), hash_text("你好"));
        assert_ne!(hash_text("你好"), hash_text("你好呀"));
        assert_eq!(hash_text("你好").len(), 16);
    }

    #[test]
    fn default_config_points_to_d_drive() {
        let config = LocalTtsConfig::default();
        assert_eq!(config.root, DEFAULT_ROOT);
        assert_eq!(config.model, DEFAULT_MODEL);
        assert_eq!(config.style, "gentle");
        assert!((config.speed - 1.12).abs() < 1e-6);
    }

    #[test]
    fn older_config_without_new_fields_gets_defaults() {
        let config: LocalTtsConfig =
            serde_json::from_str(r#"{"root":"E:\\voice","model":"demo"}"#).unwrap();

        assert_eq!(config.style, "gentle");
        assert!((config.speed - DEFAULT_SPEED).abs() < 1e-6);
    }

    #[test]
    fn speed_is_clamped_to_sane_range() {
        let too_slow = LocalTtsConfig {
            speed: 0.0,
            ..LocalTtsConfig::default()
        };
        let too_fast = LocalTtsConfig {
            speed: 9.0,
            ..LocalTtsConfig::default()
        };

        assert!((clamp_speed(&too_slow) - MIN_SPEED).abs() < 1e-6);
        assert!((clamp_speed(&too_fast) - MAX_SPEED).abs() < 1e-6);
    }

    #[test]
    fn config_roundtrip_json() {
        let config = LocalTtsConfig {
            root: "E:\\voice".to_string(),
            model: "demo".to_string(),
            style: "cute".to_string(),
            speed: 1.25,
        };

        let text = serde_json::to_string(&config).unwrap();
        let back: LocalTtsConfig = serde_json::from_str(&text).unwrap();

        assert_eq!(back.root, "E:\\voice");
        assert_eq!(back.model, "demo");
        assert_eq!(back.style, "cute");
        assert!((back.speed - 1.25).abs() < 1e-6);
    }

    #[test]
    fn missing_files_are_reported() {
        let config = LocalTtsConfig {
            root: "Z:\\definitely-not-here".to_string(),
            model: "none".to_string(),
            style: "gentle".to_string(),
            speed: DEFAULT_SPEED,
        };

        let paths = Paths::resolve(&config);
        let missing = paths.missing();

        // 5 个引擎文件 + 1 条「没有可用音色」
        assert_eq!(missing.len(), 6);
        assert!(missing.last().unwrap().contains("音色"));
    }

    #[test]
    fn hash_differs_per_style() {
        assert_ne!(hash_text("gentle::1.12::你好"), hash_text("cute::1.12::你好"));
        assert_ne!(hash_text("gentle::1.00::你好"), hash_text("gentle::1.12::你好"));
    }

    #[test]
    fn overlong_text_is_rejected_not_truncated() {
        let long = "诗".repeat(HARD_TEXT_CHARS + 1);

        let error = clamp_text(&long).unwrap_err();

        assert!(error.contains(&format!("{HARD_TEXT_CHARS} 字")));
        assert!(error.contains("分段"));
    }

    #[test]
    fn text_at_the_limit_is_accepted_whole() {
        let exact = "诗".repeat(HARD_TEXT_CHARS);

        let cleaned = clamp_text(&exact).unwrap();

        // 一个字都不能少
        assert_eq!(cleaned.chars().count(), HARD_TEXT_CHARS);
    }

    /// 真机联调：需要本机装好引擎（默认 D:\fjk-voice）。默认忽略，手动执行：
    ///   cargo test --offline live_local_synth -- --ignored --nocapture
    #[test]
    #[ignore]
    fn live_local_synth() {
        let started = Instant::now();
        let bytes = synth("你好呀，今天也要开开心心的。").expect("synth failed");

        assert!(bytes.len() > 1000, "wav too small: {}", bytes.len());
        assert_eq!(&bytes[0..4], b"RIFF");

        kill_server();
        println!("wav {} bytes in {:?}", bytes.len(), started.elapsed());
    }
}
