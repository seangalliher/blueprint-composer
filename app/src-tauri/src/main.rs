#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod library_links;

use std::{
    env,
    io::{BufRead, BufReader},
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::mpsc,
    thread,
    time::Duration,
};
use tauri::{WebviewUrl, WebviewWindowBuilder};

struct LocalServer(Child);
impl Drop for LocalServer {
    fn drop(&mut self) {
        // Closing stdin gives the API time to dispose Studio and close SQLite.
        drop(self.0.stdin.take());
        for _ in 0..4800 {
            if matches!(self.0.try_wait(), Ok(Some(_))) {
                return;
            }
            thread::sleep(Duration::from_millis(100));
        }
        let _ = self.0.kill();
        let _ = self.0.wait();
    }
}

fn start() -> Result<LocalServer, Box<dyn std::error::Error>> {
    let base = PathBuf::from(env::var_os("LOCALAPPDATA").ok_or("Windows profile unavailable")?)
        .join("ProcessBlueprintComposer");
    let install = env::current_exe()?
        .parent()
        .ok_or("Missing install path")?
        .to_path_buf();
    let mut command = Command::new(install.join("runtime/node.exe"));
    command
        .current_dir(install.join("app"))
        .arg("dist-server/index.js")
        .env_clear()
        .env("PORT", "48173")
        .env("PBC_DEV_ORIGINS", "")
        .env("PBC_DESKTOP", "1")
        .env("PBC_GUIDED_SANDBOX", "1")
        .env("PBC_DATA_DIR", base.join("workspace"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped());
    for key in [
        "SYSTEMROOT",
        "LOCALAPPDATA",
        "APPDATA",
        "USERPROFILE",
        "TEMP",
        "TMP",
        "COMSPEC",
        "WINDIR",
        "USERNAME",
        "HOMEDRIVE",
        "HOMEPATH",
        "PROGRAMFILES",
        "PROGRAMFILES(X86)",
        "PROGRAMDATA",
        "PATHEXT",
    ] {
        if let Some(value) = env::var_os(key) {
            command.env(key, value);
        }
    }
    let remember = env::var("PBC_STUDIO_PERSIST_SIGN_IN").as_deref() == Ok("1")
        && !env::args().any(|arg| arg == "--smoke");
    command.env("PBC_STUDIO_PERSIST_SIGN_IN", if remember { "1" } else { "0" });
    command.env(
        "PATH",
        env::join_paths([
            install.join("runtime"),
            PathBuf::from(env::var("SYSTEMROOT")?).join("System32"),
        ])?,
    );
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    let mut server = LocalServer(command.spawn()?);
    let output = server.0.stdout.take().ok_or("No API output")?;
    let (send, recv) = mpsc::channel();
    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if line == "Process Blueprint API listening on http://127.0.0.1:48173" {
                let _ = send.send(());
            }
        }
    });
    recv.recv_timeout(Duration::from_secs(30))?;
    Ok(server)
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let _server = start()?;
    static READY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    tauri::Builder::default()
        .setup(|app| {
            let url = "http://127.0.0.1:48173/?view=portfolio&section=Home".parse()?;
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url))
                .title("Company Composer · Alpha")
                .inner_size(1360.0, 880.0)
                .min_inner_size(850.0, 590.0)
                .on_document_title_changed(|window, title| {
                    if env::args().any(|arg| arg == "--smoke")
                        && title == "Home · Company Composer"
                    {
                        READY.store(true, std::sync::atomic::Ordering::Relaxed);
                        let _ = window.close();
                    }
                })
                .on_new_window(|url, _| {
                    if url.scheme() == "https"
                        && url.port().is_none()
                        && (library_links::allowed(url.as_str())
                        || url.as_str() == "https://companycomposer.com/"
                        || url.as_str() == "https://creativecommons.org/licenses/by/4.0/"
                        || matches!(
                            url.host_str(),
                            Some(
                                "learn.microsoft.com"
                                    | "copilotstudio.microsoft.com"
                                    | "make.powerautomate.com"
                                    | "coworkcookbook.com"
                                    | "nptnlopppecostweb.azurewebsites.net"
                                    | "aka.ms"
                            )
                        ))
                    {
                        let _ = Command::new(
                            PathBuf::from(env::var_os("SYSTEMROOT").unwrap_or_default())
                                .join("explorer.exe"),
                        )
                        .arg(url.as_str())
                        .spawn();
                    }
                    tauri::webview::NewWindowResponse::Deny
                })
                .on_navigation(|url| {
                    url.scheme() == "http"
                        && url.host_str() == Some("127.0.0.1")
                        && url.port() == Some(48173)
                })
                .build()?;
            Ok(())
        })
        .build(tauri::generate_context!())?
        .run_return(|_, _| {});
    if env::args().any(|arg| arg == "--smoke") && !READY.load(std::sync::atomic::Ordering::Relaxed)
    {
        return Err("Portfolio did not finish loading".into());
    }
    Ok(())
}
