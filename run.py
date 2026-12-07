"""Single-command launcher for HaulCast (Django API + React/Vite frontend)."""

from __future__ import annotations

import argparse
import os
import shutil
import signal
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from pathlib import Path
from typing import IO

ROOT_DIR = Path(__file__).resolve().parent
BACKEND_DIR = ROOT_DIR / "backend"
FRONTEND_DIR = ROOT_DIR / "frontend"


def _venv_python() -> Path:
    if os.name == "nt":
        return BACKEND_DIR / ".venv" / "Scripts" / "python.exe"
    return BACKEND_DIR / ".venv" / "bin" / "python"


def _npm_executable() -> str:
    candidate = shutil.which("npm.cmd" if os.name == "nt" else "npm") or shutil.which("npm")
    if not candidate:
        raise RuntimeError(
            "npm executable was not found on PATH. Install Node.js 22+ to run the frontend."
        )
    return candidate


def _ensure_env_file(example_path: Path, target_path: Path, label: str) -> None:
    if target_path.exists():
        return
    if not example_path.exists():
        return
    shutil.copyfile(example_path, target_path)
    print(f"[setup] Created {label} from {example_path.name}.")


def _warn_if_missing_api_key(env_path: Path) -> None:
    if not env_path.exists():
        return
    values: dict[str, str] = {}
    for line in env_path.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        k, v = stripped.split("=", 1)
        values[k.strip()] = v.strip().strip('"').strip("'")

    provider = values.get("ROUTING_PROVIDER", "tomtom").lower()
    has_tomtom = bool(values.get("TOMTOM_API_KEY"))
    has_here = bool(values.get("HERE_API_KEY"))
    if provider == "here" and not has_here:
        print(
            "[warn] ROUTING_PROVIDER=here but HERE_API_KEY is empty in backend/.env. "
            "Route analysis will return 503 until configured."
        )
    elif provider != "here" and not has_tomtom and not has_here:
        print(
            "[warn] TOMTOM_API_KEY is empty in backend/.env. "
            "Add your free TomTom API key to enable live geocoding and truck routing."
        )


def _ensure_backend_venv() -> Path:
    venv_py = _venv_python()
    if venv_py.exists():
        return venv_py

    print("[setup] Creating backend Python virtual environment...")
    subprocess.run([sys.executable, "-m", "venv", str(BACKEND_DIR / ".venv")], check=True)
    print("[setup] Installing backend dependencies from backend/requirements.txt...")
    subprocess.run(
        [str(venv_py), "-m", "pip", "install", "-r", str(BACKEND_DIR / "requirements.txt")],
        check=True,
    )
    return venv_py


def _ensure_frontend_deps(npm_bin: str) -> None:
    if (FRONTEND_DIR / "node_modules").exists():
        return
    print("[setup] Installing frontend dependencies via npm install...")
    subprocess.run([npm_bin, "install"], cwd=str(FRONTEND_DIR), check=True)


def _stream_output(prefix: str, pipe: IO[str] | None) -> None:
    if pipe is None:
        return
    for raw_line in iter(pipe.readline, ""):
        line = raw_line.rstrip("\r\n")
        if line:
            print(f"[{prefix}] {line}", flush=True)


def _terminate_process_tree(proc: subprocess.Popen[str], name: str) -> None:
    if proc.poll() is not None:
        return
    print(f"[shutdown] Stopping {name} (PID {proc.pid})...")
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=False,
        )
    else:
        try:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


def _wait_for_http_ready(url: str, timeout_s: float = 30.0) -> bool:
    deadline = time.monotonic() + timeout_s
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if 200 <= resp.status < 500:
                    return True
        except (urllib.error.URLError, TimeoutError, OSError):
            time.sleep(0.35)
    return False


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Run the full HaulCast backend + frontend stack with a single command."
    )
    parser.add_argument(
        "--backend-port",
        type=int,
        default=8000,
        help="Port for the Django API server (default: 8000)",
    )
    parser.add_argument(
        "--frontend-port",
        type=int,
        default=5173,
        help="Port for the Vite React app (default: 5173)",
    )
    parser.add_argument(
        "--prod",
        action="store_true",
        help="Build production bundle and run Vite preview alongside Django.",
    )
    parser.add_argument(
        "--open",
        action="store_true",
        help="Open the application URL in the default browser once ready.",
    )
    parser.add_argument(
        "--no-migrate",
        action="store_true",
        help="Skip automatic Django migrations before startup.",
    )
    args = parser.parse_args()

    _ensure_env_file(BACKEND_DIR / ".env.example", BACKEND_DIR / ".env", "backend/.env")
    _ensure_env_file(FRONTEND_DIR / ".env.example", FRONTEND_DIR / ".env", "frontend/.env")
    _warn_if_missing_api_key(BACKEND_DIR / ".env")

    backend_py = _ensure_backend_venv()
    npm_bin = _npm_executable()
    _ensure_frontend_deps(npm_bin)

    if not args.no_migrate:
        subprocess.run(
            [str(backend_py), "manage.py", "migrate", "--noinput"],
            cwd=str(BACKEND_DIR),
            check=True,
        )

    if args.prod:
        print("[setup] Building optimized production bundle...")
        subprocess.run([npm_bin, "run", "build"], cwd=str(FRONTEND_DIR), check=True)

    backend_url = f"http://127.0.0.1:{args.backend_port}"
    frontend_url = f"http://localhost:{args.frontend_port}"

    backend_env = os.environ.copy()
    backend_env.setdefault(
        "CORS_ALLOWED_ORIGINS",
        f"http://localhost:{args.frontend_port},http://127.0.0.1:{args.frontend_port}",
    )

    frontend_env = os.environ.copy()
    frontend_env["VITE_API_BASE_URL"] = f"{backend_url}/api/v1"

    popen_kwargs: dict[str, object] = {
        "stdout": subprocess.PIPE,
        "stderr": subprocess.STDOUT,
        "text": True,
        "encoding": "utf-8",
        "errors": "replace",
    }
    if os.name != "nt":
        popen_kwargs["start_new_session"] = True

    backend_cmd = [
        str(backend_py),
        "manage.py",
        "runserver",
        f"127.0.0.1:{args.backend_port}",
        "--noreload",
    ]
    frontend_cmd = (
        [
            npm_bin,
            "run",
            "preview",
            "--",
            "--port",
            str(args.frontend_port),
            "--strictPort",
        ]
        if args.prod
        else [
            npm_bin,
            "run",
            "dev",
            "--",
            "--port",
            str(args.frontend_port),
            "--strictPort",
        ]
    )

    print(f"[start] Launching HaulCast backend on {backend_url} ...")
    backend_proc = subprocess.Popen(
        backend_cmd,
        cwd=str(BACKEND_DIR),
        env=backend_env,
        **popen_kwargs,
    )
    print(f"[start] Launching HaulCast frontend on {frontend_url} ...")
    frontend_proc = subprocess.Popen(
        frontend_cmd,
        cwd=str(FRONTEND_DIR),
        env=frontend_env,
        **popen_kwargs,
    )

    t_be = threading.Thread(target=_stream_output, args=("backend", backend_proc.stdout), daemon=True)
    t_fe = threading.Thread(target=_stream_output, args=("frontend", frontend_proc.stdout), daemon=True)
    t_be.start()
    t_fe.start()

    shutting_down = False

    def _handle_signal(_sig: int, _frame: object) -> None:
        nonlocal shutting_down
        shutting_down = True

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    try:
        be_ok = _wait_for_http_ready(f"{backend_url}/api/v1/health/", timeout_s=25.0)
        fe_ok = _wait_for_http_ready(frontend_url, timeout_s=25.0)
        if be_ok and fe_ok:
            print("")
            print("================================================================")
            print("  HaulCast is running!")
            print(f"  App UI : {frontend_url}")
            print(f"  API    : {backend_url}/api/v1/health/")
            print("  Press Ctrl+C to stop both servers cleanly.")
            print("================================================================")
            print("")
            if args.open:
                webbrowser.open(frontend_url)
        else:
            print("[warn] One or more services took longer than expected to respond; still monitoring...")

        while not shutting_down:
            be_rc = backend_proc.poll()
            fe_rc = frontend_proc.poll()
            if be_rc is not None:
                print(f"[error] Backend exited unexpectedly with code {be_rc}.")
                return be_rc or 1
            if fe_rc is not None:
                print(f"[error] Frontend exited unexpectedly with code {fe_rc}.")
                return fe_rc or 1
            time.sleep(0.4)
    finally:
        _terminate_process_tree(frontend_proc, "frontend")
        _terminate_process_tree(backend_proc, "backend")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
