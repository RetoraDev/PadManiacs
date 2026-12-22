from __future__ import annotations

import base64
import json
import os
import shutil
import stat
import subprocess
import sys
import webbrowser
from pathlib import Path
from typing import Any

# Native bridge exposed to pywebview JavaScript.
class PadManiacsApi:
    def __init__(self, app_dir: Path):
        self.app_dir = app_dir
        self.data_dir = (app_dir / "data").resolve()
        self.data_dir.mkdir(parents=True, exist_ok=True)
        self.window = None

    def set_window(self, window: Any) -> None:
        self.window = window

    def _resolve_data_path(self, path: str | None) -> Path:
        raw = (path or "").replace("\\", "/").lstrip("/")
        candidate = (self.data_dir / raw).resolve()
        if candidate != self.data_dir and self.data_dir not in candidate.parents:
            raise ValueError("Path escapes data directory")
        return candidate

    def _entry(self, path: Path) -> dict[str, Any]:
        try:
            st = path.stat()
            is_dir = path.is_dir()
            return {
                "name": path.name,
                "path": str(path.relative_to(self.data_dir)).replace("\\", "/"),
                "isDirectory": is_dir,
                "isFile": path.is_file(),
                "size": 0 if is_dir else st.st_size,
                "modified": int(st.st_mtime * 1000),
            }
        except FileNotFoundError:
            return {
                "name": path.name,
                "path": str(path.relative_to(self.data_dir)).replace("\\", "/"),
                "isDirectory": False,
                "isFile": False,
                "missing": True,
            }

    # Basic app controls
    def open_external(self, url: str) -> bool:
        webbrowser.open(url)
        return True

    def exit_app(self) -> bool:
        if self.window is not None:
            self.window.destroy()
        else:
            os._exit(0)
        return True

    def get_platform(self) -> str:
        return "linux"

    def get_data_dir(self) -> str:
        return str(self.data_dir)

    def get_data_url(self) -> str:
        return self.data_dir.as_uri()

    # Filesystem API (data-dir sandboxed)
    def fs_exists(self, path: str = "") -> bool:
        return self._resolve_data_path(path).exists()

    def fs_mkdir(self, path: str, parents: bool = True) -> bool:
        self._resolve_data_path(path).mkdir(parents=parents, exist_ok=True)
        return True

    def fs_readdir(self, path: str = "") -> list[dict[str, Any]]:
        p = self._resolve_data_path(path)
        if not p.exists():
            return []
        if not p.is_dir():
            raise NotADirectoryError(str(p))
        entries = [self._entry(child) for child in sorted(p.iterdir(), key=lambda x: (not x.is_dir(), x.name.lower()))]
        return entries

    def fs_stat(self, path: str = "") -> dict[str, Any]:
        p = self._resolve_data_path(path)
        if not p.exists():
            raise FileNotFoundError(str(p))
        st = p.stat()
        return {
            "path": str(p.relative_to(self.data_dir)).replace("\\", "/"),
            "isDirectory": p.is_dir(),
            "isFile": p.is_file(),
            "size": 0 if p.is_dir() else st.st_size,
            "modified": int(st.st_mtime * 1000),
            "mode": stat.S_IMODE(st.st_mode),
        }

    def fs_read_text(self, path: str, encoding: str = "utf-8") -> str:
        p = self._resolve_data_path(path)
        return p.read_text(encoding=encoding)

    def fs_read_binary(self, path: str) -> str:
        p = self._resolve_data_path(path)
        return base64.b64encode(p.read_bytes()).decode("ascii")

    def fs_write_text(self, path: str, content: str, encoding: str = "utf-8") -> bool:
        p = self._resolve_data_path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(content, encoding=encoding)
        return True

    def fs_write_binary(self, path: str, data_base64: str) -> bool:
        p = self._resolve_data_path(path)
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(base64.b64decode(data_base64))
        return True

    def fs_remove(self, path: str, recursive: bool = False) -> bool:
        p = self._resolve_data_path(path)
        if not p.exists():
            return False
        if p.is_dir():
            if recursive:
                shutil.rmtree(p)
            else:
                p.rmdir()
        else:
            p.unlink()
        return True

    def fs_rename(self, src: str, dst: str) -> bool:
        sp = self._resolve_data_path(src)
        dp = self._resolve_data_path(dst)
        dp.parent.mkdir(parents=True, exist_ok=True)
        sp.replace(dp)
        return True

    def fs_copy(self, src: str, dst: str) -> bool:
        sp = self._resolve_data_path(src)
        dp = self._resolve_data_path(dst)
        dp.parent.mkdir(parents=True, exist_ok=True)
        if sp.is_dir():
            shutil.copytree(sp, dp, dirs_exist_ok=True)
        else:
            shutil.copy2(sp, dp)
        return True
