// Source comparison: Fly Island 3.5.0, src-tauri/src/win32/process_job.rs; common Win32 Job Object initialization sequence. Historical incorporation unverified.
// Copyright (C) 2026 flyl1u and contributors (upstream); GPL-3.0.
use super::{wechat, Apartment, Snapshot};
use std::{
    io::{BufRead, BufReader, Write},
    os::windows::{io::AsRawHandle, process::CommandExt},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{mpsc, Mutex},
    time::{Duration, Instant},
};
use windows::Win32::{
    Foundation::{CloseHandle, HANDLE},
    System::{
        JobObjects::*,
        WinRT::{RoInitialize, RO_INIT_MULTITHREADED},
    },
};

pub const ARG: &str = "--afloat-wechat-summary-worker";
const DEADLINE: Duration = Duration::from_secs(2);

pub fn run() {
    if unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.is_err() {
        return;
    }
    let _apartment = Apartment;
    let mut input = std::io::stdin().lock();
    let mut output = std::io::stdout().lock();
    let mut line = String::new();
    while let Ok(count) = input.read_line(&mut line) {
        if count == 0 {
            break;
        }
        let Ok(id) = line.trim_end().parse::<u64>() else {
            break;
        };
        line.clear();
        if serde_json::to_writer(&mut output, &(id, wechat(None))).is_err()
            || output.write_all(b"\n").is_err()
            || output.flush().is_err()
        {
            break;
        }
    }
}

struct Job(HANDLE);
// The job owns a kernel handle. All use is serialized by the supervisor.
unsafe impl Send for Job {}
impl Drop for Job {
    fn drop(&mut self) {
        let _ = unsafe { CloseHandle(self.0) };
    }
}

struct Worker {
    child: Child,
    input: ChildStdin,
    replies: mpsc::Receiver<(u64, Snapshot)>,
    _job: Job,
}

impl Worker {
    fn spawn() -> Option<Self> {
        let mut command = Command::new(std::env::current_exe().ok()?);
        command.arg(ARG);
        Self::spawn_command(command)
    }

    fn spawn_command(mut command: Command) -> Option<Self> {
        let job = Job(unsafe { CreateJobObjectW(None, windows::core::PCWSTR::null()) }.ok()?);
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        unsafe {
            SetInformationJobObject(
                job.0,
                JobObjectExtendedLimitInformation,
                (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
                std::mem::size_of_val(&limits) as u32,
            )
        }
        .ok()?;
        let mut child = command
            .creation_flags(0x08000000) // CREATE_NO_WINDOW
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        if unsafe { AssignProcessToJobObject(job.0, HANDLE(child.as_raw_handle())) }.is_err() {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        let input = child.stdin.take().expect("piped stdin");
        let output = child.stdout.take().expect("piped stdout");
        let (send, replies) = mpsc::sync_channel(1);
        let worker = Self {
            child,
            input,
            replies,
            _job: job,
        };
        std::thread::Builder::new()
            .name("wechat-summary-pipe".into())
            .spawn(move || {
                for line in BufReader::new(output).lines() {
                    let Ok(reply) = line.and_then(|line| {
                        serde_json::from_str(&line).map_err(std::io::Error::other)
                    }) else {
                        break;
                    };
                    if send.send(reply).is_err() {
                        break;
                    }
                }
            })
            .ok()?;
        Some(worker)
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let _ = unsafe { TerminateJobObject(self._job.0, 1) };
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
struct Supervisor {
    worker: Option<Worker>,
    failures: u32,
    retry_at: Option<Instant>,
    sequence: u64,
}

impl Supervisor {
    fn request(&mut self) -> Snapshot {
        self.request_with(Worker::spawn)
    }

    fn request_with(&mut self, spawn: impl FnOnce() -> Option<Worker>) -> Snapshot {
        if let Some(remaining) = self
            .retry_at
            .and_then(|time| time.checked_duration_since(Instant::now()))
        {
            return Snapshot {
                retry_after_ms: remaining.as_millis() as u64 + 1,
                ..Snapshot::status("summary-backoff")
            };
        }
        self.sequence = self.sequence.wrapping_add(1);
        let id = self.sequence;
        if self.worker.is_none() {
            self.worker = spawn();
        }
        if let Some(worker) = self.worker.as_mut() {
            if writeln!(worker.input, "{id}").is_ok() && worker.input.flush().is_ok() {
                if let Ok((reply_id, result)) = worker.replies.recv_timeout(DEADLINE) {
                    if reply_id == id {
                        self.failures = 0;
                        self.retry_at = None;
                        return result;
                    }
                }
            }
        }
        self.worker = None;
        self.failures = (self.failures + 1).min(3);
        self.retry_at = Some(Instant::now() + Duration::from_secs(1 << self.failures));
        Snapshot::status("summary-failed")
    }
}

pub fn read() -> Snapshot {
    static SUPERVISOR: Mutex<Supervisor> = Mutex::new(Supervisor {
        worker: None,
        failures: 0,
        retry_at: None,
        sequence: 0,
    });
    let Ok(mut supervisor) = SUPERVISOR.try_lock() else {
        return Snapshot {
            retry_after_ms: 250,
            ..Snapshot::status("summary-busy")
        };
    };
    supervisor.request()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture(script: &str) -> Option<Worker> {
        let mut command = Command::new("powershell.exe");
        command.args(["-NoProfile", "-NonInteractive", "-Command", script]);
        Worker::spawn_command(command)
    }

    #[test]
    fn hung_summary_releases_worker_and_next_request_recovers() {
        let mut supervisor = Supervisor::default();
        let start = Instant::now();
        let result = supervisor.request_with(|| {
            Some(
                fixture("[Console]::ReadLine() > $null; Start-Sleep -Seconds 30")
                    .expect("fixture worker"),
            )
        });
        assert_eq!(result.status, "summary-failed");
        assert!(start.elapsed() >= DEADLINE);
        assert!(start.elapsed() < Duration::from_secs(15));
        assert!(supervisor.worker.is_none());
        let pending = supervisor.request_with(|| panic!("worker started before backoff expired"));
        assert_eq!(pending.status, "summary-backoff");
        assert!((1..=2000).contains(&pending.retry_after_ms));

        supervisor.retry_at = None;
        let result = supervisor.request_with(|| fixture(r#"
            while ($line = [Console]::ReadLine()) {
                [Console]::WriteLine(('[' + $line + ',{"status":"connected","items":[],"flash":0,"activated":0,"foreground":false}]'))
            }
        "#));
        assert_eq!(result.status, "connected");
        assert_eq!(supervisor.failures, 0);
        assert!(supervisor.retry_at.is_none());
        assert_eq!(
            supervisor
                .request_with(|| panic!("worker not reused"))
                .status,
            "connected"
        );
    }

    #[test]
    fn mismatched_reply_is_never_published() {
        let mut supervisor = Supervisor::default();
        let result = supervisor.request_with(|| fixture(r#"
            [Console]::ReadLine() > $null
            [Console]::WriteLine('[0,{"status":"connected","items":[],"flash":0,"activated":0,"foreground":false}]')
        "#));
        assert_eq!(result.status, "summary-failed");
        assert!(supervisor.worker.is_none());
    }
}
