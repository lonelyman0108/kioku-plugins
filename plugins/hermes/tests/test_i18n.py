import json
import locale as _locale
import re

import pytest
from hermes import KiokuMemoryProvider
from hermes.i18n import (
    DEFAULT_LOCALE,
    MESSAGES,
    SUPPORTED_LOCALES,
    detect_locale,
    locale_config_file,
    normalize_locale,
    read_locale_preference,
    t,
)
from hermes.kioku_bridge import (
    KiokuClient,
    KiokuFailure,
    KiokuSession,
    is_trivial,
    key_problem,
    server_url_problem,
)

KEY = "kioku_test_key"
_PLACEHOLDER_RE = re.compile(r"\{([A-Za-z0-9_]+)\}")


def test_normalize_locale():
    for raw in (
        "zh-TW",
        "zh_TW.UTF-8",
        "zh-TW-u-ca-roc",
        "zh-HK",
        "zh-HK-u-hc-h12",
        "zh_MO.UTF-8",
        "zh-Hant",
        "zh-Hant-TW",
        "zh_Hant_HK@euro",
        "Chinese (Traditional)_Taiwan",
        "Chinese (Traditional)_Hong Kong S.A.R.",
    ):
        assert normalize_locale(raw) == "zh-TW", raw
    for raw in (
        "zh",
        "zh-CN",
        "zh_CN.UTF-8",
        "zh-CN-u-hc-h23",
        "zh-SG",
        "zh-SG-u-hc-h23",
        "zh-Hans",
        "zh-Hans-CN",
        "zh_Hans_SG.utf8",
        "Chinese (Simplified)_China",
    ):
        assert normalize_locale(raw) == "zh-CN", raw
    for raw in ("en", "en-US", "en_GB.UTF-8", "en_AU@euro", "EN-us", "English_United States"):
        assert normalize_locale(raw) == "en", raw
    for raw in ("", "   ", "auto", "system", "C", "POSIX", "C.UTF-8", "ja-JP", "fr-FR", None, 123):
        assert normalize_locale(raw) is None, raw


def test_config_json_reading_and_invalid_files(tmp_path):
    cfg_dir = tmp_path / "kioku"
    cfg_dir.mkdir()
    env = {"KIOKU_CONFIG_DIR": str(cfg_dir)}
    cfg = cfg_dir / "config.json"
    assert locale_config_file(env) == cfg
    assert read_locale_preference(env) is None

    xdg_env = {"XDG_CONFIG_HOME": str(tmp_path / "xdg")}
    assert locale_config_file(xdg_env) == tmp_path / "xdg" / "kioku" / "config.json"

    cfg.write_text(json.dumps({"locale": "zh-TW"}), encoding="utf-8")
    assert read_locale_preference(env) == "zh-TW"

    cfg.write_text(json.dumps({"locale": "system"}), encoding="utf-8")
    assert read_locale_preference(env) == "auto"

    for content in ("{broken", '["list"]', json.dumps({"locale": "fr"}), json.dumps({"locale": 1})):
        cfg.write_text(content, encoding="utf-8")
        assert read_locale_preference(env) is None


def test_detect_locale_priority(tmp_path, monkeypatch):
    cfg_dir = tmp_path / "cfg"
    cfg_dir.mkdir()
    cfg = cfg_dir / "config.json"
    cfg.write_text(json.dumps({"locale": "zh-TW"}), encoding="utf-8")
    base = {"KIOKU_CONFIG_DIR": str(cfg_dir)}

    # KIOKU_LANG / KIOKU_LOCALE 优先于 config.json 与 POSIX
    assert detect_locale({**base, "KIOKU_LANG": "en", "LANG": "zh_CN.UTF-8"}) == "en"
    assert detect_locale({**base, "KIOKU_LOCALE": "en", "LANG": "zh_CN.UTF-8"}) == "en"
    # auto/system 跳过 config.json 直达 POSIX
    assert detect_locale({**base, "KIOKU_LANG": "auto", "LANG": "en_US.UTF-8"}) == "en"
    assert detect_locale({**base, "KIOKU_LOCALE": "system", "LANG": "en_US.UTF-8"}) == "en"

    # config.json 优先于 POSIX
    assert detect_locale({**base, "LANG": "en_US.UTF-8"}) == "zh-TW"
    cfg.write_text(json.dumps({"locale": "auto"}), encoding="utf-8")
    assert detect_locale({**base, "LANG": "en_US.UTF-8"}) == "en"

    # POSIX 优先级：LC_ALL > LC_MESSAGES > LANG
    assert detect_locale({"LC_ALL": "zh_TW.UTF-8", "LC_MESSAGES": "en_US", "LANG": "zh_CN"}) == (
        "zh-TW"
    )
    assert detect_locale({"LC_MESSAGES": "en_GB.UTF-8", "LANG": "zh_CN.UTF-8"}) == "en"
    assert detect_locale({"LANG": "zh_HK.UTF-8"}) == "zh-TW"

    # pytest 与显式 dict 环境下 C / POSIX / 不支持的 LC_ALL 确定性回退到 zh-CN
    assert detect_locale({"LANG": "C.UTF-8"}) == DEFAULT_LOCALE
    assert detect_locale({"LC_ALL": "POSIX.UTF-8", "LANG": "en_US.UTF-8"}) == DEFAULT_LOCALE
    assert detect_locale({"LC_ALL": "ja_JP.UTF-8", "LANG": "zh_TW.UTF-8"}) == DEFAULT_LOCALE
    assert detect_locale({}) == DEFAULT_LOCALE

    # 非 pytest 真实环境下走系统 locale 并默认回退 en
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setenv("KIOKU_CONFIG_DIR", str(tmp_path / "empty"))
    monkeypatch.setattr(_locale, "getlocale", lambda: ("en_US", "UTF-8"))
    assert detect_locale() == "en"
    monkeypatch.setattr(_locale, "getlocale", lambda: ("zh_TW", "UTF-8"))
    assert detect_locale() == "zh-TW"
    monkeypatch.setattr(_locale, "getlocale", lambda: ("Chinese (Traditional)_Taiwan", "cp950"))
    assert detect_locale() == "zh-TW"
    monkeypatch.setattr(_locale, "getlocale", lambda: ("ja_JP", "UTF-8"))
    assert detect_locale() == "en"
    monkeypatch.setenv("LANG", "C.UTF-8")
    assert detect_locale() == "en"
    monkeypatch.setenv("LC_ALL", "ja_JP.UTF-8")
    monkeypatch.setenv("LANG", "zh_CN.UTF-8")
    assert detect_locale() == "en"


def test_messages_catalog_parity_and_placeholders():
    assert SUPPORTED_LOCALES == ("zh-CN", "zh-TW", "en")
    base_keys = sorted(MESSAGES["zh-CN"].keys())
    assert len(base_keys) > 0

    def placeholders(text: str) -> list[str]:
        return sorted(set(_PLACEHOLDER_RE.findall(text)))

    for loc in SUPPORTED_LOCALES:
        assert loc in MESSAGES
        assert sorted(MESSAGES[loc].keys()) == base_keys
        for key in base_keys:
            val = MESSAGES[loc][key]
            assert isinstance(val, str) and val.strip()
            assert placeholders(val) == placeholders(MESSAGES["zh-CN"][key]), f"{loc}:{key}"

    # 未知 key 原样返回，缺失占位符原样保留
    assert t("unknown.key", locale="en") == "unknown.key"
    assert t("http.status", locale="en") == "Kioku returned HTTP {code}"
    assert t("http.status", locale="en", code=502) == "Kioku returned HTTP 502"


@pytest.mark.parametrize(
    ("loc", "expected_url_err", "expected_key_err", "expected_db_err", "expected_local_only"),
    [
        (
            "zh-CN",
            "服务地址要以 http:// 或 https:// 开头",
            "访问密钥的格式不对",
            "数据库暂时无法连接",
            "只在本机的会话里启用 Kioku",
        ),
        (
            "zh-TW",
            "服務位址須以 http:// 或 https:// 開頭",
            "存取金鑰的格式不對",
            "資料庫暫時無法連線",
            "僅在本機工作階段中啟用 Kioku",
        ),
        (
            "en",
            "Server URL must start with http:// or https://",
            "Invalid API key format",
            "database is temporarily unavailable",
            "Kioku is enabled for local sessions only",
        ),
    ],
)
def test_three_locale_errors_headers_and_provider_copy(
    monkeypatch,
    kioku,
    caplog,
    loc,
    expected_url_err,
    expected_key_err,
    expected_db_err,
    expected_local_only,
):
    monkeypatch.setenv("KIOKU_LANG", loc)

    assert expected_url_err in (server_url_problem("ftp://example.com") or "")
    assert expected_key_err in (key_problem("bad key") or "")

    with pytest.raises(KiokuFailure, match=re.escape(expected_key_err)):
        KiokuClient(kioku.url, "bad key")

    # Accept-Language 请求头随当前语言发送到所有端点
    kioku.replies = {
        "session.start": (503, {"error": "down", "code": "database_unavailable"}, {}),
    }
    session = KiokuSession(lambda: KiokuClient(kioku.url, KEY))
    assert [tool["name"] for tool in session.tools()] == ["kioku_get", "kioku_search"]
    session.start("s1", platform="cli")
    assert session.boot() == ""
    assert session.recall("query") == "<召回>"
    session.turn_end("question", "answer")
    session.flush()

    assert kioku.requests
    assert all(req["accept_language"] == loc for req in kioku.requests)
    assert expected_db_err in caplog.text
    assert KEY not in caplog.text

    # 非本机会话的拒绝原因与工具不可用文案按语言输出
    remote = KiokuSession(lambda: KiokuClient(kioku.url, KEY))
    remote.start("s2", platform="telegram")
    assert remote.inactive_reason == expected_local_only
    tool_err = json.loads(remote.call_tool("kioku_get", {}))["error"]
    assert tool_err == t("session.toolUnavailable", locale=loc)

    # Provider 不可用原因与配置项描述按语言输出
    monkeypatch.delenv("KIOKU_SERVER_URL", raising=False)
    monkeypatch.delenv("KIOKU_API_KEY", raising=False)
    provider = KiokuMemoryProvider()
    assert t("url.missing", locale=loc) in provider.unavailable_reason()
    assert t("provider.setupHint", locale=loc) in provider.unavailable_reason()
    schema = {item["key"]: item["description"] for item in provider.get_config_schema()}
    assert schema["server_url"] == t("provider.config.serverUrlDescription", locale=loc)
    assert schema["api_key"] == t("provider.config.apiKeyDescription", locale=loc)


def test_traditional_chinese_trivial_words():
    for text in ("謝謝", "謝謝！", "繼續", "開始", "收到", "對", "沒問題", "瞭解", "沒問題。"):
        assert is_trivial(text), text
    for text in ("繼續排查資料庫連線問題", "瞭解一下部署流程"):
        assert not is_trivial(text), text
