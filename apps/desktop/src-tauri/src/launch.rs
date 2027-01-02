//! The pure parts of starting Gravel, kept free of Tauri so `cargo test` covers them.

use std::path::Path;

use crate::Layout;

/// May this URL load inside the window? Only the shell's own splash page and the
/// local service on exactly the port this launch started.
pub fn is_internal(scheme: &str, host: Option<&str>, port: Option<u16>, api_port: u16) -> bool {
    match scheme {
        "tauri" | "about" | "blob" | "data" => true,
        "http" | "https" => match host {
            Some("127.0.0.1") => port == Some(api_port),
            Some("tauri.localhost") => true,
            _ => false,
        },
        _ => false,
    }
}

pub fn parse_shell_path(stdout: &str) -> &str {
    let Some(start) = stdout.find("__GRAVEL_PATH__") else { return "" };
    let rest = &stdout[start + "__GRAVEL_PATH__".len()..];
    rest.find("__END__").map(|end| rest[..end].trim()).unwrap_or("")
}

pub fn merge_paths(paths: &[&str]) -> String {
    let separator = if cfg!(windows) { ';' } else { ':' };
    let mut seen: Vec<&str> = Vec::new();
    for entry in paths.iter().flat_map(|p| p.split(separator)) {
        if !entry.is_empty() && !seen.contains(&entry) {
            seen.push(entry);
        }
    }
    seen.join(&separator.to_string())
}

pub fn is_http_ok(head: &[u8]) -> bool {
    head.starts_with(b"HTTP/1.0 200") || head.starts_with(b"HTTP/1.1 200")
}

/// Environment for the API process. Empty DATABASE_URL and UPLOAD_DIR mean
/// "inside DATA_DIR" (apps/api/config.py), whatever the person's shell exports.
pub fn api_env(data_dir: &Path, cache_dir: &Path, token: &str, origin: &str, layout: &Layout, search_path: &str) -> Vec<(&'static str, String)> {
    let text = |path: &Path| path.to_string_lossy().into_owned();
    vec![
        ("PATH", search_path.to_string()),
        ("DATA_DIR", text(data_dir)),
        ("DATABASE_URL", String::new()),
        ("UPLOAD_DIR", String::new()),
        ("LOCAL_TOKEN", token.to_string()),
        ("SELF_URL", origin.to_string()),
        ("ALLOWED_ORIGINS", origin.to_string()),
        ("RUNTIME_PATH", text(&layout.runtime)),
        ("WEB_DIR", text(&layout.web)),
        ("SHOW_DOCS", "false".into()),
        ("DEBUG", "false".into()),
        ("PYTHONUNBUFFERED", "1".into()),
        // Compiled Python goes to the cache folder, never into the app itself
        ("PYTHONPYCACHEPREFIX", text(cache_dir)),
    ]
}

/// The scheme of the requests the page makes to the shell itself. They never load:
/// `on_navigation` reads them and cancels the navigation.
pub const SHELL_SCHEME: &str = "gravel";

/// What the page may ask the shell to do.
#[derive(Debug, PartialEq, Eq)]
pub enum ShellRequest {
    /// Start the system's dictation in the text box that has the focus.
    Dictate,
}

/// Reads a `gravel://…` request. Anything unknown is nothing: the navigation is
/// still cancelled, and nothing happens.
pub fn shell_request(scheme: &str, host: Option<&str>) -> Option<ShellRequest> {
    match (scheme, host) {
        (SHELL_SCHEME, Some("dictate")) => Some(ShellRequest::Dictate),
        _ => None,
    }
}

/// One thing the service says is worth telling the person while Gravel is in
/// the background (apps/api/services/notices.py).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Notice {
    pub id: i32,
    pub title: String,
    pub body: String,
    pub project_id: String,
    pub task_id: String,
}

/// The service's answer to "what is new, and how many runs wait for the person?".
#[derive(Debug, PartialEq, Eq)]
pub struct Notices {
    pub cursor: u64,
    pub waiting: i64,
    pub notices: Vec<Notice>,
}

/// More notices than this at once become one that gives the count.
pub const NOTICES_AT_ONCE: usize = 3;

/// The request for the notices after `after`. The first one of a launch leaves
/// `after` out and only learns where the list stands, so nothing old is announced.
pub fn notices_request(token: &str, after: Option<u64>) -> String {
    let query = after.map(|cursor| format!("?after={cursor}")).unwrap_or_default();
    format!("GET /api/overview/notices{query} HTTP/1.0\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nConnection: close\r\n\r\n")
}

/// Reads the service's whole HTTP answer. Anything but a 200 with the expected
/// JSON is nothing; a notice that cannot be read is left out.
pub fn parse_notices(response: &[u8]) -> Option<Notices> {
    if !is_http_ok(response) {
        return None;
    }
    let text = std::str::from_utf8(response).ok()?;
    let body = &text[text.find("\r\n\r\n")? + 4..];
    let value: serde_json::Value = serde_json::from_str(body).ok()?;
    let text_of = |notice: &serde_json::Value, key: &str| notice.get(key).and_then(|v| v.as_str()).map(str::to_owned);
    let notices = value.get("notices")?.as_array()?.iter().filter_map(|notice| {
        Some(Notice {
            id: i32::try_from(notice.get("seq")?.as_i64()?).ok()?,
            title: text_of(notice, "title")?,
            body: text_of(notice, "body")?,
            project_id: text_of(notice, "project_id").unwrap_or_default(),
            task_id: text_of(notice, "task_id").unwrap_or_default(),
        })
    });
    Some(Notices {
        cursor: value.get("cursor")?.as_u64()?,
        waiting: value.get("waiting")?.as_i64()?,
        notices: notices.collect(),
    })
}

/// What to show for one answer: each notice, or one that counts them when many
/// arrive together (Gravel was asleep, or several engineers finished at once).
pub fn to_announce(notices: Vec<Notice>) -> Vec<Notice> {
    if notices.len() <= NOTICES_AT_ONCE {
        return notices;
    }
    let id = notices.last().map(|notice| notice.id).unwrap_or_default();
    vec![Notice {
        id,
        title: "Gravel".into(),
        body: format!("{} updates from your engineers.", notices.len()),
        project_id: String::new(),
        task_id: String::new(),
    }]
}

/// The page a click on a notice opens: its task on the board, or everything
/// that waits when it is not about one task. Ids are only used when they look
/// like ids, so nothing the service sends can lead anywhere else.
pub fn notice_path(notice: &Notice) -> String {
    let is_id = |text: &str| !text.is_empty() && text.len() <= 64 && text.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if is_id(&notice.project_id) && is_id(&notice.task_id) {
        format!("/board?project={}&task={}", notice.project_id, notice.task_id)
    } else {
        "/attention".into()
    }
}

/// The number on the app's icon: how many runs wait for the person, none when nothing does.
pub fn badge(waiting: i64) -> Option<i64> {
    (waiting > 0).then_some(waiting)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn notice(id: i32) -> Notice {
        Notice { id, title: "Ready for your approval".into(), body: "Plan: CSV export · invoices".into(), project_id: "p-1".into(), task_id: "t-1".into() }
    }

    #[test]
    fn the_first_request_of_a_launch_asks_for_nothing_old() {
        let first = notices_request("t0k", None);
        assert!(first.starts_with("GET /api/overview/notices HTTP/1.0\r\n"));
        assert!(first.contains("\r\nAuthorization: Bearer t0k\r\n") && first.ends_with("\r\n\r\n"));
        assert!(notices_request("t0k", Some(7)).starts_with("GET /api/overview/notices?after=7 HTTP/1.0\r\n"));
    }

    #[test]
    fn notices_are_read_from_the_services_answer() {
        let body = r#"{"cursor": 4, "waiting": 2, "notices": [
            {"seq": 4, "kind": "approval", "title": "Ready for your approval", "body": "Plan: CSV export · invoices", "project_id": "p-1", "task_id": "t-1"},
            {"seq": "x", "title": "unreadable"}]}"#;
        let response = format!("HTTP/1.1 200 OK\r\ncontent-type: application/json\r\n\r\n{body}");
        assert_eq!(parse_notices(response.as_bytes()), Some(Notices { cursor: 4, waiting: 2, notices: vec![notice(4)] }));
        // Not signed in, a page instead of JSON, or an answer cut short: nothing
        assert_eq!(parse_notices(b"HTTP/1.1 401 Unauthorized\r\n\r\n{\"detail\":\"Not authenticated\"}"), None);
        assert_eq!(parse_notices(b"HTTP/1.1 200 OK\r\n\r\n<html>"), None);
        assert_eq!(parse_notices(b"HTTP/1.1 200 OK\r\ncontent-type: appl"), None);
    }

    #[test]
    fn many_notices_at_once_become_one() {
        assert_eq!(to_announce(vec![notice(1), notice(2), notice(3)]).len(), 3);
        let one = to_announce((1..=5).map(notice).collect());
        assert_eq!(one.len(), 1);
        assert_eq!((one[0].id, one[0].body.as_str()), (5, "5 updates from your engineers."));
        assert_eq!(notice_path(&one[0]), "/attention");
    }

    #[test]
    fn a_click_opens_the_task_and_never_another_address() {
        assert_eq!(notice_path(&notice(1)), "/board?project=p-1&task=t-1");
        let odd = Notice { task_id: "t-1&next=//evil.example".into(), ..notice(1) };
        assert_eq!(notice_path(&odd), "/attention");
    }

    #[test]
    fn the_icon_shows_a_number_only_when_something_waits() {
        assert_eq!(badge(0), None);
        assert_eq!(badge(3), Some(3));
    }

    #[test]
    fn the_page_can_ask_for_dictation_and_nothing_else() {
        assert_eq!(shell_request("gravel", Some("dictate")), Some(ShellRequest::Dictate));
        assert_eq!(shell_request("gravel", Some("quit")), None);
        assert_eq!(shell_request("gravel", None), None);
        assert_eq!(shell_request("https", Some("dictate")), None);
        // A request to the shell is never a page that loads in the window
        assert!(!is_internal("gravel", Some("dictate"), None, 47810));
    }

    #[test]
    fn only_gravels_own_pages_load_in_the_window() {
        assert!(is_internal("http", Some("127.0.0.1"), Some(47810), 47810));
        assert!(is_internal("tauri", Some("localhost"), None, 47810));
        assert!(is_internal("http", Some("tauri.localhost"), None, 47810));
        // Another local port, a look-alike host and the open web all leave the window
        assert!(!is_internal("http", Some("127.0.0.1"), Some(3000), 47810));
        assert!(!is_internal("http", Some("127.0.0.1.evil.example"), Some(47810), 47810));
        assert!(!is_internal("https", Some("github.com"), None, 47810));
        assert!(!is_internal("file", None, None, 47810));
    }

    #[test]
    fn shell_path_is_read_out_of_noisy_output_and_merged() {
        assert_eq!(parse_shell_path("motd banner\n__GRAVEL_PATH__/a:/b__END__"), "/a:/b");
        assert_eq!(parse_shell_path("nothing useful"), "");
        if !cfg!(windows) {
            assert_eq!(merge_paths(&["/a:/b", "", "/b:/c"]), "/a:/b:/c");
        }
    }

    #[test]
    fn health_needs_a_200() {
        assert!(is_http_ok(b"HTTP/1.1 200 OK"));
        assert!(!is_http_ok(b"HTTP/1.1 503 Serv"));
        assert!(!is_http_ok(b""));
    }

    #[test]
    fn the_service_keeps_its_data_in_the_data_folder() {
        let layout = Layout { api: PathBuf::from("/r/api"), runtime: PathBuf::from("/r/runtime"), web: PathBuf::from("/r/web"), python: PathBuf::from("/r/py") };
        let env = api_env(Path::new("/data"), Path::new("/cache"), "t0k", "http://127.0.0.1:1", &layout, "/bin");
        let get = |key: &str| env.iter().find(|(k, _)| *k == key).map(|(_, v)| v.as_str());
        assert_eq!(get("DATABASE_URL"), Some(""));
        assert_eq!(get("LOCAL_TOKEN"), Some("t0k"));
        assert_eq!(get("WEB_DIR"), Some("/r/web"));
        assert_eq!(get("PYTHONPYCACHEPREFIX"), Some("/cache"));
        assert_eq!(get("ALLOWED_ORIGINS"), Some("http://127.0.0.1:1"));
    }
}
