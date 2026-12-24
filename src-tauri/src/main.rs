// The desktop shell: files, PDF printing, WebDAV requests and the password store.
// Everything about documents themselves lives in ../src.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use serde::Serialize;
use tauri::Manager;
use std::{
    collections::HashMap,
    fs,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    time::{Duration, Instant, UNIX_EPOCH},
};

type Res<T> = Result<T, String>;
fn err<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

fn mtime_of(path: &Path) -> Option<f64> {
    let t = fs::metadata(path).ok()?.modified().ok()?;
    Some(t.duration_since(UNIX_EPOCH).ok()?.as_millis() as f64)
}

/// Write to a temporary file first, so a crash never leaves half a thesis on disk.
fn atomic_write(path: &Path, data: &[u8]) -> Res<()> {
    let path = fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    if let Some(dir) = path.parent() {
        fs::create_dir_all(dir).map_err(err)?;
    }
    let name = path.file_name().ok_or("Invalid file name")?.to_string_lossy();
    let tmp = path.with_file_name(format!(".{name}.tmp"));
    fs::write(&tmp, data).map_err(err)?;
    if let Ok(meta) = fs::metadata(&path) {
        let _ = fs::set_permissions(&tmp, meta.permissions());
    }
    fs::rename(&tmp, &path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        err(e)
    })
}

#[tauri::command(async)]
fn read_file(path: String) -> Res<String> {
    Ok(B64.encode(fs::read(path).map_err(err)?))
}

#[tauri::command(async)]
fn write_file(path: String, data: String) -> Res<Option<f64>> {
    let path = PathBuf::from(path);
    atomic_write(&path, &B64.decode(data).map_err(err)?)?;
    Ok(mtime_of(&path))
}

#[tauri::command(async)]
fn mtime(path: String) -> Option<f64> {
    mtime_of(Path::new(&path))
}

/// The document given on the command line or by "Open with".
#[tauri::command]
fn startup_file() -> Option<String> {
    std::env::args()
        .skip(1)
        .filter_map(|a| fs::canonicalize(a).ok())
        .find(|p| p.is_file())
        .map(|p| p.to_string_lossy().trim_start_matches(r"\\?\").to_string())
}

#[tauri::command(async)]
fn open_link(url: String) -> Res<()> {
    let ok = ["https://", "http://", "mailto:"].iter().any(|s| url.starts_with(s));
    if !ok {
        return Err("Only web and mail links can be opened".into());
    }
    open::that(url).map_err(err)
}

/* ---------- PDF ---------- */

fn find_chromium() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("COLOFON_BROWSER") {
        return Some(p.into());
    }
    let mut full: Vec<PathBuf> = vec![];
    if cfg!(target_os = "windows") {
        for var in ["ProgramFiles(x86)", "ProgramFiles", "LocalAppData"] {
            if let Ok(base) = std::env::var(var) {
                for p in [
                    r"Microsoft\Edge\Application\msedge.exe",
                    r"Google\Chrome\Application\chrome.exe",
                    r"BraveSoftware\Brave-Browser\Application\brave.exe",
                ] {
                    full.push(Path::new(&base).join(p));
                }
            }
        }
    } else if cfg!(target_os = "macos") {
        for app in ["Google Chrome", "Chromium", "Microsoft Edge", "Brave Browser"] {
            full.push(format!("/Applications/{app}.app/Contents/MacOS/{app}").into());
        }
    } else {
        let path = std::env::var_os("PATH").unwrap_or_default();
        for name in [
            "chromium", "chromium-browser", "google-chrome", "google-chrome-stable",
            "microsoft-edge", "brave-browser",
        ] {
            full.extend(std::env::split_paths(&path).map(|d| d.join(name)));
        }
    }
    full.into_iter().find(|p| p.is_file())
}

fn print_headless(browser: &Path, page: &Path, out: &Path, work: &Path) -> Res<()> {
    let made = work.join("out.pdf");
    let url = format!("file://{}{}", if cfg!(windows) { "/" } else { "" },
        page.to_string_lossy().replace('\\', "/").replace('%', "%25").replace('#', "%23").replace('?', "%3F").replace(' ', "%20"));
    let mut cmd = Command::new(browser);
    cmd.args(["--headless=new", "--disable-gpu", "--no-first-run", "--no-pdf-header-footer"])
        .arg("--disable-extensions")
        .arg(format!("--user-data-dir={}", work.join("profile").display()))
        .arg(format!("--print-to-pdf={}", made.display()));
    if std::env::var("COLOFON_NO_SANDBOX").is_ok() {
        cmd.arg("--no-sandbox");
    }
    let mut child = cmd.arg(url).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(err)?;
    let start = Instant::now();
    loop {
        if child.try_wait().map_err(err)?.is_some() {
            break;
        }
        if start.elapsed() > Duration::from_secs(180) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("Printing took longer than three minutes".into());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    // On Windows the browser may hand the work to another process and return at once,
    // so wait for a complete file rather than for the program to end.
    let patience = Instant::now();
    let pdf = loop {
        let data = fs::read(&made).unwrap_or_default();
        let tail = &data[data.len().saturating_sub(32)..];
        if data.starts_with(b"%PDF") && tail.windows(5).any(|w| w == b"%%EOF") {
            break data;
        }
        if patience.elapsed() > Duration::from_secs(if cfg!(windows) { 60 } else { 3 }) {
            return Err("The browser did not produce a PDF".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    };
    // The page carries this title until every sheet is laid out (see src/export-html.js).
    if contains_text(&pdf, "COLOFON-UNFINISHED") {
        return Err("The browser printed before all pages were ready. Try again.".into());
    }
    atomic_write(out, &pdf)
}

/// Browsers write the title as plain bytes, as UTF-16, or as UTF-16 in hexadecimal.
fn contains_text(pdf: &[u8], text: &str) -> bool {
    let wide: Vec<u8> = text.encode_utf16().flat_map(|c| c.to_be_bytes()).collect();
    let hex: String = wide.iter().map(|b| format!("{b:02X}")).collect();
    let has = |n: &[u8]| pdf.windows(n.len()).any(|w| w.eq_ignore_ascii_case(n));
    has(text.as_bytes()) || has(&wide) || has(hex.as_bytes())
}

/// Print through an installed Chromium, Chrome, Edge or Brave. Without one, open the
/// paginated page in the default browser, which then shows its own print dialog.
#[tauri::command(async)]
fn export_pdf(html: String, path: String) -> Res<String> {
    let stamp = std::time::SystemTime::now().duration_since(UNIX_EPOCH).map_err(err)?.as_nanos();
    let out = PathBuf::from(&path);
    // Snap-packaged browsers on Linux cannot read /tmp or hidden folders, so work beside the output there.
    let base = if cfg!(target_os = "linux") { out.parent().ok_or("Invalid path")?.to_path_buf() } else { std::env::temp_dir() };
    if let Some(browser) = find_chromium() {
        let work = base.join(format!("colofon-export-{stamp}"));
        fs::create_dir_all(&work).map_err(err)?;
        let page = work.join("print.html");
        let result = fs::write(&page, &html).map_err(err)
            .and_then(|_| print_headless(&browser, &page, &out, &work));
        // Windows keeps files locked for a moment after the browser closes.
        for _ in 0..20 {
            if fs::remove_dir_all(&work).is_ok() || !work.exists() {
                break;
            }
            std::thread::sleep(Duration::from_millis(250));
        }
        return result.map(|_| "saved".to_string());
    }
    let page = std::env::temp_dir().join(format!("colofon-print-{stamp}.html"));
    fs::write(&page, html.replace("data-autoprint=\"0\"", "data-autoprint=\"1\"")).map_err(err)?;
    open::that(&page).map_err(err)?;
    Ok("opened".into())
}

/* ---------- Updates ---------- */

/// Raise this when the interface needs a command that older programs do not have.
const SHELL_API: u32 = 1;

#[derive(Serialize)]
struct ShellInfo {
    api: u32,
    version: &'static str,
    os: &'static str,
}

#[tauri::command]
fn shell_info() -> ShellInfo {
    ShellInfo { api: SHELL_API, version: env!("CARGO_PKG_VERSION"), os: std::env::consts::OS }
}

fn ui_dir(app: &tauri::AppHandle) -> Res<PathBuf> {
    Ok(app.path().app_local_data_dir().map_err(err)?.join("interface"))
}

fn version_key(v: &str) -> [u64; 3] {
    let mut out = [0; 3];
    for (slot, part) in out.iter_mut().zip(v.trim().split('.')) {
        *slot = part.parse().unwrap_or(0);
    }
    out
}

/// The installed interface, if it is newer than the built-in one and started properly last time.
#[tauri::command(async)]
fn ui_load(app: tauri::AppHandle, builtin: String) -> Res<Option<String>> {
    let dir = ui_dir(&app)?;
    let (html, version, starting) = (dir.join("app.html"), dir.join("version"), dir.join("starting"));
    let Ok(have) = fs::read_to_string(&version) else { return Ok(None) };
    if starting.exists() || version_key(&have) <= version_key(&builtin) {
        let _ = fs::remove_dir_all(&dir);
        return Ok(None);
    }
    let Ok(text) = fs::read_to_string(&html) else { return Ok(None) };
    fs::write(&starting, b"").map_err(err)?;
    Ok(Some(text))
}

/// The interface calls this once it is up and running.
#[tauri::command(async)]
fn ui_ok(app: tauri::AppHandle) -> Res<()> {
    let _ = fs::remove_file(ui_dir(&app)?.join("starting"));
    Ok(())
}

#[tauri::command(async)]
fn ui_install(app: tauri::AppHandle, version: String, html: String) -> Res<()> {
    let dir = ui_dir(&app)?;
    let _ = fs::remove_file(dir.join("version"));
    atomic_write(&dir.join("app.html"), html.as_bytes())?;
    let _ = fs::remove_file(dir.join("starting"));
    atomic_write(&dir.join("version"), version.as_bytes())
}

/// Back to the interface that came with the program.
#[tauri::command(async)]
fn ui_reset(app: tauri::AppHandle) -> Res<()> {
    let _ = fs::remove_dir_all(ui_dir(&app)?);
    Ok(())
}

/// Windows only: run a downloaded installer over this program, without questions, and restart.
#[tauri::command(async)]
fn run_setup(app: tauri::AppHandle, data: String) -> Res<()> {
    if !cfg!(windows) {
        return Err("Only available on Windows".into());
    }
    let path = std::env::temp_dir().join("Colofon-update-setup.exe");
    fs::write(&path, B64.decode(data).map_err(err)?).map_err(err)?;
    Command::new(path).args(["/P", "/R", "/UPDATE"]).spawn().map_err(err)?;
    app.exit(0);
    Ok(())
}

/* ---------- Network and secrets ---------- */

#[derive(Serialize)]
struct Reply {
    status: u16,
    headers: HashMap<String, String>,
    body: String,
}

#[tauri::command]
async fn http(method: String, url: String, headers: HashMap<String, String>, body: Option<String>, timeout: Option<u64>) -> Res<Reply> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout.unwrap_or(60)))
        .user_agent("Colofon/0.1")
        .build()
        .map_err(err)?;
    let method = reqwest::Method::from_bytes(method.as_bytes()).map_err(err)?;
    let mut req = client.request(method, url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some(b) = body {
        req = req.body(B64.decode(b).map_err(err)?);
    }
    let res = req.send().await.map_err(err)?;
    let status = res.status().as_u16();
    let headers = res.headers().iter()
        .map(|(k, v)| (k.to_string(), v.to_str().unwrap_or("").to_string()))
        .collect();
    Ok(Reply { status, headers, body: B64.encode(res.bytes().await.map_err(err)?) })
}

#[tauri::command(async)]
fn secret_set(account: String, value: String) -> Res<()> {
    let entry = keyring::Entry::new("colofon-sync", &account).map_err(err)?;
    if value.is_empty() {
        let _ = entry.delete_credential();
        return Ok(());
    }
    entry.set_password(&value).map_err(err)
}

#[tauri::command(async)]
fn secret_get(account: String) -> Option<String> {
    keyring::Entry::new("colofon-sync", &account).ok()?.get_password().ok()
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_file, write_file, mtime, startup_file, open_link, export_pdf, http, secret_set, secret_get,
            shell_info, ui_load, ui_ok, ui_install, ui_reset, run_setup
        ])
        .run(tauri::generate_context!())
        .expect("could not start Colofon");
}
