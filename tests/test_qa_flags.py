"""QA CLI flag contracts: reset_demo + server entrypoint + run_qa.py."""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path


def _root():
    return Path(__file__).resolve().parent.parent


def test_reset_demo_help_has_data_dir_and_force():
    out = subprocess.run(
        [sys.executable, "-m", "littlemuse.reset_demo", "--help"],
        capture_output=True, text=True, cwd=_root(),
    )
    assert out.returncode == 0, out.stderr
    assert "--data-dir" in out.stdout
    assert "--force" in out.stdout


def test_reset_demo_with_tmp_dir_and_force(tmp_path, capsys):
    from littlemuse.reset_demo import main

    data_dir = tmp_path / "lmqa"
    assert main(["--data-dir", str(data_dir), "--force"]) == 0
    out = capsys.readouterr().out
    assert "reset_demo" in out
    assert (data_dir / "littlemuse.db").exists()


def test_reset_demo_env(monkeypatch, tmp_path):
    from littlemuse.reset_demo import main

    data_dir = tmp_path / "lmqa-env"
    monkeypatch.setenv("LITTLEMUSE_DATA_DIR", str(data_dir))
    monkeypatch.delenv("LITTLEMUSE_DB", raising=False)
    assert main([]) == 0
    assert (data_dir / "littlemuse.db").exists()


def test_server_main_reads_port_env(monkeypatch):
    import littlemuse.__main__ as m

    captured = {}

    def fake_run(app, host=None, port=None):
        captured["host"] = host
        captured["port"] = port

    monkeypatch.setattr(m.uvicorn, "run", fake_run)
    monkeypatch.setenv("PORT", "8090")
    monkeypatch.setenv("HOST", "127.0.0.1")
    m.main([])
    assert captured == {"host": "127.0.0.1", "port": 8090}


def test_config_reads_provider_and_data_dir(monkeypatch, tmp_path):
    from littlemuse.config import get_settings

    monkeypatch.setenv("LITTLEMUSE_PROVIDER", "mock")
    monkeypatch.setenv("LITTLEMUSE_DATA_DIR", str(tmp_path / "lmqa"))
    s = get_settings()
    assert s.provider == "mock"
    assert str(s.data_dir) == str(tmp_path / "lmqa")


def test_run_qa_help_has_base_out_live_chat():
    out = subprocess.run(
        [sys.executable, "e2e/run_qa.py", "--help"],
        capture_output=True, text=True, cwd=_root(),
    )
    assert out.returncode == 0, out.stderr
    assert "--base" in out.stdout
    assert "--out" in out.stdout
    assert "--live-chat" in out.stdout


def test_vendored_axe_exists():
    axe = _root() / "e2e" / "vendor" / "axe.min.js"
    assert axe.is_file()
    head = axe.read_text(errors="ignore")[:200].lower()
    assert "axe" in head
