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

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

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
