"""Hermes 插件的多语言支持：仅使用 Python 标准库。"""

from __future__ import annotations

import json
import locale as _locale
import os
import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any

SUPPORTED_LOCALES: tuple[str, ...] = ("zh-CN", "zh-TW", "en")
DEFAULT_LOCALE = "zh-CN"

_INTERPOLATE_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")


def _is_auto_token(value: object) -> bool:
    if not isinstance(value, str):
        return False
    return value.strip().lower() in ("auto", "system")


def _is_posix_c(value: object) -> bool:
    if not isinstance(value, str):
        return False
    base = value.strip().split("@", 1)[0].strip().lower()
    name = base.split(".", 1)[0]
    return name in ("c", "posix")


def normalize_locale(value: object) -> str | None:
    """将环境变量、配置文件或系统区域标签规整为受支持的语言代码，无法识别时返回 None。"""
    if not isinstance(value, str):
        return None
    raw = value.strip()
    if not raw:
        return None
    lower_raw = raw.lower()
    # Windows CRT 区域名（如 "Chinese (Simplified)_China" / "Chinese (Traditional)_Taiwan"）
    if lower_raw.startswith("chinese"):
        if any(
            token in lower_raw
            for token in ("traditional", "taiwan", "hong kong", "macao", "macau", "hant")
        ):
            return "zh-TW"
        return "zh-CN"
    if lower_raw.startswith("english"):
        return "en"
    base = re.split(r"[.@]", raw, maxsplit=1)[0].strip().lower().replace("_", "-")
    if not base:
        return None
    if base in ("zh-tw", "zh-hk", "zh-mo", "zh-hant") or base.startswith(
        ("zh-tw-", "zh-hk-", "zh-mo-", "zh-hant-")
    ):
        return "zh-TW"
    if base in ("zh", "zh-cn", "zh-sg", "zh-hans") or base.startswith(
        ("zh-cn-", "zh-sg-", "zh-hans-", "zh-u-", "zh-x-")
    ):
        return "zh-CN"
    if base == "en" or base.startswith("en-"):
        return "en"
    return None


def locale_config_file(env: Mapping[str, str] | None = None) -> Path:
    """返回本机 Kioku 配置文件路径（用于读取用户保存的 locale 偏好）。"""
    source = os.environ if env is None else env
    config_dir = source.get("KIOKU_CONFIG_DIR")
    if config_dir:
        return Path(config_dir) / "config.json"
    xdg = source.get("XDG_CONFIG_HOME")
    base = Path(xdg) if xdg else Path.home() / ".config"
    return base / "kioku" / "config.json"


def read_locale_preference(env: Mapping[str, str] | None = None) -> str | None:
    """安全读取本机 config.json 中保存的 locale 偏好；文件缺失或损坏时返回 None。"""
    try:
        raw = locale_config_file(env).read_text(encoding="utf-8")
        parsed = json.loads(raw)
    except (OSError, ValueError):
        return None
    if not isinstance(parsed, dict):
        return None
    value = parsed.get("locale")
    if not isinstance(value, str):
        return None
    if _is_auto_token(value):
        return "auto"
    return normalize_locale(value)


def detect_locale(env: Mapping[str, str] | None = None) -> str:
    """按优先级解析语言：KIOKU_LANG/KIOKU_LOCALE -> config.json -> POSIX -> 系统区域 -> 默认值。"""
    source = os.environ if env is None else env
    real_process_env = (env is None or env is os.environ) and "PYTEST_CURRENT_TEST" not in source
    skip_saved = False

    for var in ("KIOKU_LANG", "KIOKU_LOCALE"):
        raw = source.get(var)
        if not isinstance(raw, str) or not raw.strip():
            continue
        if _is_auto_token(raw):
            skip_saved = True
            break
        normalized = normalize_locale(raw)
        if normalized:
            return normalized

    if not skip_saved and (
        source.get("KIOKU_CONFIG_DIR") or source.get("XDG_CONFIG_HOME") or real_process_env
    ):
        saved = read_locale_preference(source)
        if saved and saved != "auto":
            return saved

    for var in ("LC_ALL", "LC_MESSAGES", "LANG"):
        raw = source.get(var)
        if not isinstance(raw, str) or not raw.strip():
            continue
        if _is_posix_c(raw):
            return "en" if real_process_env else DEFAULT_LOCALE
        normalized = normalize_locale(raw)
        if normalized:
            return normalized
        return "en" if real_process_env else DEFAULT_LOCALE

    if real_process_env:
        try:
            sys_locale = _locale.getlocale()[0]
        except (ValueError, _locale.Error):
            return "en"
        return normalize_locale(sys_locale) or "en"

    return DEFAULT_LOCALE


MESSAGES: dict[str, dict[str, str]] = {
    "zh-CN": {
        "url.missing": "没有配置 Kioku 的服务地址",
        "url.whitespace": "服务地址里不能有空白或控制字符",
        "url.scheme": "服务地址要以 http:// 或 https:// 开头",
        "url.extras": "服务地址里不要带账号密码、查询参数",
        "key.missing": "没有配置 Kioku 的访问密钥",
        "key.format": "访问密钥的格式不对：只能是可见的 ASCII 字符，不能有空白",
        "http.timeout": "超时",
        "http.responseTooLarge": "Kioku 的响应太大",
        "http.redirect": "Kioku 返回了跳转（{code}），把地址改成跳转之后的地址",
        "http.databaseUnavailable": "Kioku 的数据库暂时无法连接，请稍后重试",
        "http.status": "Kioku 返回 HTTP {code}",
        "http.connectFailed": "无法连接 Kioku（{kind}）",
        "http.invalidResponse": "Kioku 的响应格式不对",
        "mcp.toolError": "Kioku 的工具接口返回了错误",
        "session.localOnly": "只在本机的会话里启用 Kioku",
        "session.inactiveLog": "Kioku：{reason}（platform={platform}）",
        "session.clientFailedLog": "Kioku 未生效：{reason}",
        "session.eventFailedLog": "Kioku {event} 未生效：{reason}",
        "session.toolsLoadFailedLog": "Kioku 的工具没有取到，这次运行里没有 kioku 的工具：{reason}",
        "session.toolUnavailable": "这个会话里没有这个工具",
        "provider.setupHint": "运行 hermes memory setup 选 kioku 并填好服务地址与访问密钥",
        "provider.unavailableReason": "{problem}：{hint}",
        "provider.config.serverUrlDescription": (
            "Kioku 的服务地址，例如 https://kioku.example.com（不带 /v1）"
        ),
        "provider.config.apiKeyDescription": (
            "访问密钥：在 Kioku 管理界面「设置 → 终端与密钥」为 hermes 签发"
        ),
    },
    "zh-TW": {
        "url.missing": "尚未設定 Kioku 的服務位址",
        "url.whitespace": "服務位址中不能有空白或控制字元",
        "url.scheme": "服務位址須以 http:// 或 https:// 開頭",
        "url.extras": "服務位址中不要帶有帳號密碼或查詢參數",
        "key.missing": "尚未設定 Kioku 的存取金鑰",
        "key.format": "存取金鑰的格式不對：只能是可見的 ASCII 字元，不能有空白",
        "http.timeout": "逾時",
        "http.responseTooLarge": "Kioku 的回應過大",
        "http.redirect": "Kioku 回傳了跳轉（{code}），請將位址改為跳轉後的位址",
        "http.databaseUnavailable": "Kioku 的資料庫暫時無法連線，請稍後重試",
        "http.status": "Kioku 回傳 HTTP {code}",
        "http.connectFailed": "無法連線 Kioku（{kind}）",
        "http.invalidResponse": "Kioku 的回應格式不對",
        "mcp.toolError": "Kioku 的工具介面回傳了錯誤",
        "session.localOnly": "僅在本機工作階段中啟用 Kioku",
        "session.inactiveLog": "Kioku：{reason}（platform={platform}）",
        "session.clientFailedLog": "Kioku 未生效：{reason}",
        "session.eventFailedLog": "Kioku {event} 未生效：{reason}",
        "session.toolsLoadFailedLog": "未能取得 Kioku 工具清單，此次執行不提供 kioku 工具：{reason}",
        "session.toolUnavailable": "此工作階段無法使用該工具",
        "provider.setupHint": "執行 hermes memory setup 選擇 kioku 並填寫服務位址與存取金鑰",
        "provider.unavailableReason": "{problem}：{hint}",
        "provider.config.serverUrlDescription": (
            "Kioku 服務位址，例如 https://kioku.example.com（不含 /v1）"
        ),
        "provider.config.apiKeyDescription": (
            "存取金鑰：於 Kioku 管理介面「設定 → 終端與金鑰」為 hermes 簽發"
        ),
    },
    "en": {
        "url.missing": "Kioku server URL is not configured",
        "url.whitespace": "Server URL must not contain whitespace or control characters",
        "url.scheme": "Server URL must start with http:// or https://",
        "url.extras": "Server URL must not include credentials, query parameters, or fragments",
        "key.missing": "Kioku API key is not configured",
        "key.format": (
            "Invalid API key format: must contain only visible ASCII characters with no whitespace"
        ),
        "http.timeout": "timed out",
        "http.responseTooLarge": "Kioku response is too large",
        "http.redirect": (
            "Kioku returned a redirect ({code}); update the server URL to the redirect target"
        ),
        "http.databaseUnavailable": "Kioku database is temporarily unavailable; retry shortly",
        "http.status": "Kioku returned HTTP {code}",
        "http.connectFailed": "Unable to connect to Kioku ({kind})",
        "http.invalidResponse": "Invalid response format from Kioku",
        "mcp.toolError": "Kioku tool endpoint returned an error",
        "session.localOnly": "Kioku is enabled for local sessions only",
        "session.inactiveLog": "Kioku: {reason} (platform={platform})",
        "session.clientFailedLog": "Kioku inactive: {reason}",
        "session.eventFailedLog": "Kioku {event} inactive: {reason}",
        "session.toolsLoadFailedLog": (
            "Failed to fetch Kioku tools; kioku tools unavailable for this run: {reason}"
        ),
        "session.toolUnavailable": "This tool is not available in the current session",
        "provider.setupHint": (
            "Run hermes memory setup, select kioku, and configure the server URL and API key"
        ),
        "provider.unavailableReason": "{problem}: {hint}",
        "provider.config.serverUrlDescription": (
            "Kioku server URL, e.g. https://kioku.example.com (without /v1)"
        ),
        "provider.config.apiKeyDescription": (
            "API key: issue one for hermes in the Kioku console under Settings -> Clients & Keys"
        ),
    },
}


def t(key: str, locale: str | None = None, **params: Any) -> str:
    """按指定语言（默认自动检测）格式化文案，缺失占位符时原样保留。"""
    resolved = normalize_locale(locale) if locale is not None else None
    loc = resolved or detect_locale()
    catalog = MESSAGES.get(loc) or MESSAGES[DEFAULT_LOCALE]
    template = catalog.get(key) or MESSAGES[DEFAULT_LOCALE].get(key) or key
    if not params:
        return template
    return _INTERPOLATE_RE.sub(
        lambda m: (
            str(params[m.group(1)])
            if m.group(1) in params and params[m.group(1)] is not None
            else m.group(0)
        ),
        template,
    )
