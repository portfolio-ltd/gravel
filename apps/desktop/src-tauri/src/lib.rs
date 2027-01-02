//! Gravel desktop shell.
//!
//! Starts Gravel's local service (the Python API, which also serves the web UI)
//! on 127.0.0.1 behind a token generated for this launch, then shows it in the
//! window. Nothing listens beyond this machine, and only Gravel's own pages load
//! in the window: every other link opens in the browser.

use std::{
    collections::HashMap,
    fs,
    io::{Read, Write},
    net::{Ipv4Addr, SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{mpsc, Mutex},
    thread,
    time::{Duration, Instant},
};

use tauri::{AppHandle, Manager, RunEvent, Url, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_notification::NotificationExt;

mod launch;

/// The `gravel` CLI's default port; used when it is free.
const API_PORT: u16 = 47810;
const START_TIMEOUT: Duration = Duration::from_secs(90);
/// How often the shell asks the service what is new for the person.
const NOTICE_INTERVAL: Duration = Duration::from_secs(5);
/// Clicks are followed for this many of the latest notifications.
const NOTICE_LINKS: usize = 200;

/// Makes links that would open a new window (`target="_blank"`, `window.open`)
/// navigate instead, so `on_navigation` can hand them to the browser.
const LINKS_JS: &str = r#"
document.addEventListener("click", function (event) {
  var a = event.target && event.target.closest ? event.target.closest("a[href]") : null;
  if (!a || a.target !== "_blank") return;
  var href = a.href;
  if (/^https?:/.test(href) && href.indexOf(window.location.origin + "/") !== 0) {
    event.preventDefault();
    window.location.href = href;
  }
}, true);
"#;

struct Backend(Mutex<Option<Child>>);

/// Where a click on a notification leads: the service's address, and the page
/// for each notification that was shown, by its id.
struct NoticeLinks {
    origin: String,
    pages: Mutex<HashMap<i32, String>>,
}

type AnyError = Box<dyn std::error::Error>;

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .manage(Backend(Mutex::new(None)))
        .setup(|app| start(app.handle()).map_err(Into::into))
        .build(tauri::generate_context!())
        .expect("Gravel could not start");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            stop(handle);
        }
    });
}

fn start(app: &AppHandle) -> Result<(), AnyError> {
    let data_dir = data_dir(app)?;
    fs::create_dir_all(&data_dir)?;
    let cache_dir = app.path().app_cache_dir().unwrap_or_else(|_| data_dir.join("cache")).join("python");
    let layout = Layout::find(app)?;
    let port = free_port(API_PORT)?;
    let token = new_token()?;
    let origin = format!("http://127.0.0.1:{port}");

    let log = fs::OpenOptions::new().create(true).append(true).open(data_dir.join("api.log"))?;
    let mut command = Command::new(&layout.python);
    command
        .args(["-m", "uvicorn", "main:app", "--host", "127.0.0.1", "--port", &port.to_string(), "--log-level", "warning"])
        .current_dir(&layout.api)
        .stdin(Stdio::null())
        .stdout(log.try_clone()?)
        .stderr(log);
    for (key, value) in launch::api_env(&data_dir, &cache_dir, &token, &origin, &layout, &shell_path()) {
        command.env(key, value);
    }
    let child = command
        .spawn()
        .map_err(|err| format!("could not run {}: {err}", layout.python.display()))?;
    *app.state::<Backend>().0.lock().unwrap() = Some(child);

    // The page reads this before any of its own code runs (apps/web/lib/connection.ts)
    let init = format!(
        "window.gravel = Object.freeze({{ apiUrl: {origin:?}, token: {token:?}, platform: {platform:?}, version: {version:?}, dictation: {dictation} }});\n{LINKS_JS}",
        platform = std::env::consts::OS,
        version = app.package_info().version.to_string(),
        // "system": the microphone buttons ask the shell for the system's dictation (gravel://dictate)
        dictation = if cfg!(target_os = "macos") { "\"system\"" } else { "null" },
    );
    let handle = app.clone();
    let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Gravel")
        .inner_size(1360.0, 900.0)
        .min_inner_size(900.0, 600.0)
        .initialization_script(&init)
        .on_navigation(move |url| {
            if launch::is_internal(url.scheme(), url.host_str(), url.port(), port) {
                return true;
            }
            if url.scheme() == launch::SHELL_SCHEME {
                if launch::shell_request(url.scheme(), url.host_str()) == Some(launch::ShellRequest::Dictate) {
                    start_dictation(&handle);
                }
                return false;
            }
            if matches!(url.scheme(), "http" | "https" | "mailto") {
                let _ = tauri_plugin_opener::open_url(url.as_str(), None::<&str>);
            }
            false
        })
        .build()?;

    app.manage(NoticeLinks { origin: origin.clone(), pages: Mutex::new(HashMap::new()) });
    let clicked = app.clone();
    app.notification().on_action(move |performed| {
        // "tap": a click on the notification itself
        if let Some(id) = performed.notification().map(|n| n.id()).filter(|_| performed.action_id() == "tap") {
            open_notice(&clicked, id);
        }
    })?;

    let watcher = app.clone();
    thread::spawn(move || match wait_for_health(port, START_TIMEOUT) {
        Ok(()) => {
            let _ = window.navigate(Url::parse(&format!("{origin}/home")).expect("valid local URL"));
            watch_notices(&watcher, port, &token);
        }
        Err(reason) => {
            let message = format!("{reason} The log is at {}.", data_dir.join("api.log").display());
            let _ = window.eval(&format!("window.gravelStartFailed && window.gravelStartFailed({message:?})"));
        }
    });
    Ok(())
}

/// Tells the person what happened while Gravel was not in front of them: a
/// system notification for each new thing, and on the app's icon the number of
/// runs that wait for them. The service decides what is new
/// (apps/api/services/notices.py); this asks it every few seconds for as long
/// as the app runs. While the window has the focus nothing is announced: the
/// page already shows it.
fn watch_notices(app: &AppHandle, port: u16, token: &str) {
    let mut cursor: Option<u64> = None;
    let mut shown: Option<i64> = None;
    loop {
        if let Some(update) = fetch_notices(port, token, cursor) {
            cursor = Some(update.cursor);
            let Some(window) = app.get_webview_window("main") else { return };
            let count = launch::badge(update.waiting);
            if count != shown && window.set_badge_count(count).is_ok() {
                shown = count;
            }
            if !window.is_focused().unwrap_or(false) {
                for notice in launch::to_announce(update.notices) {
                    announce(app, &notice);
                }
            }
        }
        thread::sleep(NOTICE_INTERVAL);
    }
}

fn fetch_notices(port: u16, token: &str, after: Option<u64>) -> Option<launch::Notices> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(500)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(3))).ok()?;
    stream.write_all(launch::notices_request(token, after).as_bytes()).ok()?;
    let mut response = Vec::new();
    // The service closes the connection after its answer; a read that times out still leaves what arrived
    let _ = stream.read_to_end(&mut response);
    launch::parse_notices(&response)
}

fn announce(app: &AppHandle, notice: &launch::Notice) {
    {
        let links = app.state::<NoticeLinks>();
        let mut pages = links.pages.lock().unwrap();
        pages.retain(|id, _| i64::from(*id) > i64::from(notice.id) - NOTICE_LINKS as i64);
        pages.insert(notice.id, launch::notice_path(notice));
    }
    let _ = app.notification().builder().id(notice.id).title(&notice.title).body(&notice.body).show();
}

/// A notification was clicked: bring the window forward on the page it was about.
fn open_notice(app: &AppHandle, id: i32) {
    let links = app.state::<NoticeLinks>();
    let Some(page) = links.pages.lock().unwrap().remove(&id) else { return };
    let Some(window) = app.get_webview_window("main") else { return };
    let _ = window.unminimize();
    let _ = window.show();
    let _ = window.set_focus();
    if let Ok(url) = Url::parse(&format!("{}{page}", links.origin)) {
        let _ = window.navigate(url);
    }
}

/// Starts macOS Dictation in the text box that has the focus: what Edit → Start
/// Dictation does. The system does the listening and types the words; when
/// Dictation is switched off, macOS offers to switch it on.
#[cfg(target_os = "macos")]
fn start_dictation(app: &AppHandle) {
    let _ = app.run_on_main_thread(|| {
        use objc2::{sel, MainThreadMarker};
        use objc2_app_kit::NSApplication;
        if let Some(main_thread) = MainThreadMarker::new() {
            let application = NSApplication::sharedApplication(main_thread);
            // Goes up the responder chain from the focused view to the application
            unsafe { application.sendAction_to_from(sel!(startDictation:), None, None) };
        }
    });
}

#[cfg(not(target_os = "macos"))]
fn start_dictation(_app: &AppHandle) {}

/// Ask the service to shut down cleanly (it stops its runner and removes
/// connection.json), then make sure it is gone.
fn stop(app: &AppHandle) {
    let Some(mut child) = app.state::<Backend>().0.lock().unwrap().take() else { return };
    #[cfg(unix)]
    unsafe {
        libc::kill(child.id() as libc::pid_t, libc::SIGTERM);
    }
    let deadline = Instant::now() + Duration::from_secs(8);
    while Instant::now() < deadline {
        if matches!(child.try_wait(), Ok(Some(_))) {
            return;
        }
        thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    let _ = child.wait();
}

/// Where the database, logs and connection.json live. Matches the API's own
/// default (apps/api/config.py) and the CLI's (apps/runtime/gravel_runtime/cli.py).
fn data_dir(app: &AppHandle) -> Result<PathBuf, AnyError> {
    let base = app.path().data_dir()?;
    Ok(base.join(if cfg!(target_os = "linux") { "gravel" } else { "Gravel" }))
}

/// The API, the runner package, the web UI's files and Python: the repository
/// in development, the app's Resources once packaged.
pub struct Layout {
    pub api: PathBuf,
    pub runtime: PathBuf,
    pub web: PathBuf,
    pub python: PathBuf,
}

impl Layout {
    fn find(app: &AppHandle) -> Result<Self, AnyError> {
        let layout = if cfg!(debug_assertions) {
            let apps = Path::new(env!("CARGO_MANIFEST_DIR")).join("..").join("..");
            let venv = if cfg!(windows) { "Scripts/python.exe" } else { "bin/python" };
            Layout {
                api: apps.join("api"),
                runtime: apps.join("runtime"),
                web: apps.join("web").join("out"),
                python: apps.join("api").join(".venv").join(venv),
            }
        } else {
            let resources = app.path().resource_dir()?;
            let python = if cfg!(windows) { "python/python.exe" } else { "python/bin/python3" };
            Layout {
                api: resources.join("api"),
                runtime: resources.join("runtime"),
                web: resources.join("web"),
                python: resources.join(python),
            }
        };
        for (what, path) in [("Python", &layout.python), ("the web UI", &layout.web.join("index.html"))] {
            if !path.exists() {
                return Err(format!("Gravel can't find {what} at {}. See apps/desktop/README.md.", path.display()).into());
            }
        }
        Ok(layout)
    }
}

fn free_port(preferred: u16) -> Result<u16, AnyError> {
    let bind = |port| TcpListener::bind(SocketAddr::from((Ipv4Addr::LOCALHOST, port)));
    let listener = bind(preferred).or_else(|_| bind(0))?;
    Ok(listener.local_addr()?.port())
}

fn new_token() -> Result<String, AnyError> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|err| format!("no secure random source: {err}"))?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// The PATH of the person's login shell. Apps opened from Finder or a launcher
/// get a bare PATH, so `claude` and `codex` would not be found without this.
fn shell_path() -> String {
    let inherited = std::env::var("PATH").unwrap_or_default();
    if cfg!(windows) {
        return inherited;
    }
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let (sender, receiver) = mpsc::channel();
    thread::spawn(move || {
        let output = Command::new(shell)
            .args(["-ilc", r#"printf '__GRAVEL_PATH__%s__END__' "$PATH""#])
            .stdin(Stdio::null())
            .output();
        let _ = sender.send(output.map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default());
    });
    // A shell profile that hangs must not keep the app from starting
    let from_shell = receiver.recv_timeout(Duration::from_secs(5)).unwrap_or_default();
    launch::merge_paths(&[launch::parse_shell_path(&from_shell), &inherited])
}

fn wait_for_health(port: u16, timeout: Duration) -> Result<(), String> {
    let deadline = Instant::now() + timeout;
    let mut last = String::from("no response");
    while Instant::now() < deadline {
        match health(port) {
            Ok(true) => return Ok(()),
            Ok(false) => last = "the service answered with an error".into(),
            Err(err) => last = err.to_string(),
        }
        thread::sleep(Duration::from_millis(250));
    }
    Err(format!("It did not answer within {} seconds ({last}).", timeout.as_secs()))
}

fn health(port: u16) -> std::io::Result<bool> {
    let address = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut stream = TcpStream::connect_timeout(&address, Duration::from_millis(500))?;
    stream.set_read_timeout(Some(Duration::from_secs(2)))?;
    stream.write_all(b"GET /health HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n")?;
    let mut head = [0u8; 16];
    let read = stream.read(&mut head)?;
    Ok(launch::is_http_ok(&head[..read]))
}
