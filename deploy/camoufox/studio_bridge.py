"""Pinned CPM 0.6.0 integration. No Meta credentials, login attempts or retries."""
import asyncio
import hmac
import json
import os
import re
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from pydantic import BaseModel, Field

# The owner explicitly opted out of automatic backups.
from camoufox_pm.core.backups import ProfileBackupManager


async def no_automatic_backups(self):
    return []


ProfileBackupManager.create_due_backups = no_automatic_backups

from camoufox_pm.main import app, lifespan as manager_lifespan
from camoufox_pm.api.dependencies import get_profile_manager, get_storage_manager
from camoufox_pm.api.principal import Principal
from camoufox_pm.core import auth

KEY = os.environ["CAMOUFOX_STUDIO_KEY"]
if len(KEY) < 32:
    raise RuntimeError("CAMOUFOX_STUDIO_KEY must contain at least 32 characters")
# Legacy single-profile file: it keeps naming the "mimiao" profile so production keeps its login.
PROFILE_FILE = Path(os.environ.get("STUDIO_PROFILE_FILE", "/data/studio-profile-id"))
PROFILES_FILE = Path(os.environ.get("STUDIO_PROFILES_FILE", "/data/studio-profiles.json"))
MEDIA_ROOT = Path(os.environ.get("MEDIA_DIR", "/app/data/media")).resolve()
PROFILE_KEY = re.compile(r"^[a-z0-9-]{1,40}$")
STUDIO_PROFILES = [key.strip() for key in os.environ.get("STUDIO_PROFILES", "mimiao").split(",") if key.strip()]
if "mimiao" not in STUDIO_PROFILES or len(set(STUDIO_PROFILES)) != len(STUDIO_PROFILES) or not all(PROFILE_KEY.fullmatch(key) for key in STUDIO_PROFILES):
    raise RuntimeError("STUDIO_PROFILES must list unique lowercase profile keys and include mimiao")
MAX_OPEN_PROFILES = int(os.environ.get("STUDIO_MAX_OPEN_PROFILES", "1"))
if MAX_OPEN_PROFILES < 1:
    raise RuntimeError("STUDIO_MAX_OPEN_PROFILES must be at least 1")
ALLOWED_HOSTS = {"www.threads.com", "threads.com", "www.threads.net", "threads.net", "x.com", "www.x.com", "twitter.com", "www.twitter.com"}
X_HOSTS = {"x.com", "www.x.com", "twitter.com", "www.twitter.com"}
# Built from code points so the source holds no invisible or easily mangled characters.
SUPPLEMENTARY = f"[{chr(0x10000)}-{chr(0x10FFFF)}]"
# CJK ideographs, kana, bopomofo, CJK punctuation and full-width forms.
CJK_RANGES = ((0x2E80, 0x2FDF), (0x3000, 0x312F), (0x3190, 0x31FF), (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xF900, 0xFAFF), (0xFF00, 0xFFEF))
CJK_RUN = re.compile("[" + "".join(f"{chr(low)}-{chr(high)}" for low, high in CJK_RANGES) + "]+")
TYPED_SPLIT = re.compile(f"({SUPPLEMENTARY})")
# What belongs to an emoji: variation selectors, and a zero-width joiner with the next
# code point. X drops a variation selector typed on its own after an inserted emoji
# (seen 2026-12-08) but keeps it when both go in together, so they form one chunk.
EMOJI_TAIL = f"(?:[{chr(0xFE0E)}{chr(0xFE0F)}]|{chr(0x200D)}[^\n])"
X_SPLIT = re.compile(f"({SUPPLEMENTARY}{EMOJI_TAIL}*|{CJK_RUN.pattern})")
# Typing is one key at a time and the whole run counts against one timeout. On the
# 2 GB server a 173-character run took over 15 s (2026-12-07), so typing gets 60 s;
# the command as a whole is still capped at 90 s.
TYPING_TIMEOUT_MS = 60000
# Typed in front of text that X must insert at the start of a paragraph, then deleted.
X_PLACEHOLDER = "x"
lock = asyncio.Lock()
profiles: dict[str, str] = {}  # Studio profile key -> CPM profile id
pages: dict[str, object] = {}  # Studio profile key -> the one page Studio drives in it
recent: list[str] = []  # Studio profile keys, least recently used first


@asynccontextmanager
async def lifespan(application):
    async with manager_lifespan(application):
        storage = get_storage_manager()
        password = os.environ.pop("CPM_OWNER_PASSWORD", "")
        if not await storage.get_user_by_username("owner"):
            if len(password) < 16:
                raise RuntimeError("Initial CPM_OWNER_PASSWORD must be at least 16 characters")
            await storage.create_user(
                auth.new_user_id(), "owner", auth.hash_password(password),
                actor=Principal("system"),
            )
        manager = get_profile_manager()
        stored = json.loads(PROFILES_FILE.read_text()) if PROFILES_FILE.exists() else {}
        if not isinstance(stored, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in stored.items()):
            raise RuntimeError("Studio profile map is invalid")
        if "mimiao" not in stored and PROFILE_FILE.exists():
            stored["mimiao"] = PROFILE_FILE.read_text().strip()
        for key in STUDIO_PROFILES:
            if key in stored:
                if not await manager.get_profile(stored[key]):
                    raise RuntimeError(f"Studio profile {key} is missing; refusing to choose another account")
                profiles[key] = stored[key]
                continue
            profile = await manager.create_profile(
                "Mimiao Threads" if key == "mimiao" else f"Studio {key}", generate_fingerprint=False,
                browser_settings={"os": "linux", "languages": ["en-US", "en"],
                                  "window_width": 1280, "window_height": 900},
                notes=f"Dedicated Studio profile '{key}'. Do not delete while connected to Studio.",
            )
            profiles[key] = profile.id
        # Ids of profiles no longer listed are kept, so re-listing a key never picks another account.
        stored.update(profiles)
        PROFILES_FILE.write_text(json.dumps(stored, sort_keys=True))
        PROFILES_FILE.chmod(0o600)
        if not PROFILE_FILE.exists():
            PROFILE_FILE.write_text(profiles["mimiao"])
            PROFILE_FILE.chmod(0o600)
        yield


app.router.lifespan_context = lifespan


class Command(BaseModel):
    method: str
    profile: str = Field(default="mimiao", pattern=r"^[a-z0-9-]{1,40}$")
    args: list = Field(default_factory=list, max_length=4)
    steps: list = Field(default_factory=list, max_length=8)


def editor_text(value):
    # Same normalization as the worker's composerText: the X editor returns a
    # blank line between paragraphs as three line breaks, so compare paragraph
    # structure, not raw line breaks.
    value = re.sub(r"[ \t]+\n", "\n", value.replace("\r\n", "\n").replace("\r", "\n"))
    return re.sub(r"\n{3,}", "\n\n", value).strip()


def decode(value):
    if isinstance(value, dict):
        if set(value) == {"regex", "flags"}:
            flags = re.IGNORECASE if "i" in value["flags"] else 0
            return re.compile(value["regex"], flags)
        return {k: decode(v) for k, v in value.items()}
    if isinstance(value, list):
        return [decode(v) for v in value]
    return value


def options(value):
    return {("wait_until" if k == "waitUntil" else k): v for k, v in (value or {}).items()}


def media_files(files):
    result = []
    if not isinstance(files, list) or not 1 <= len(files) <= 20:
        raise HTTPException(400, "Invalid attachments")
    for filename in files:
        candidate = Path(filename).resolve()
        if candidate.parent != MEDIA_ROOT or not candidate.is_file():
            raise HTTPException(400, "Attachment unavailable")
        result.append(str(candidate))
    return result


async def page_for_profile(key):
    if key not in profiles:
        raise HTTPException(400, "Unknown studio profile")
    manager = get_profile_manager()
    sessions = manager.browser_sessions
    profile_id = profiles[key]
    if not sessions.is_running(profile_id):
        # Memory is bounded: close the least recently used other Studio profiles first.
        running = [k for k in recent if k != key and sessions.is_running(profiles[k])]
        running += [k for k in profiles if k != key and k not in running and sessions.is_running(profiles[k])]
        for other in running[: max(0, len(running) - (MAX_OPEN_PROFILES - 1))]:
            await manager.close_browser(profiles[other])
            pages.pop(other, None)
        # Opening a fresh profile does not navigate to Instagram or retry login.
        await manager.launch_browser(profile_id, headless=False, window_size="1280x900")
        pages.pop(key, None)
    if key in recent:
        recent.remove(key)
    recent.append(key)
    context = sessions.active_sessions[profile_id].camoufox.browser
    page = pages.get(key)
    if page is None or page.is_closed():
        open_pages = context.pages
        if len(open_pages) > 1:
            raise HTTPException(409, "Leave one tab open in the Studio profile")
        page = open_pages[0] if open_pages else await context.new_page()
        page.set_default_timeout(15000)
        page.set_default_navigation_timeout(45000)
        pages[key] = page
    return page


async def execute(page, command):
    method, args = command.method, decode(command.args)
    if method == "ensure":
        return {"profile_id": profiles.get(command.profile, ""), "profile": command.profile}
    # Navigation is limited to the ordinary Threads and X websites.
    if method == "goto" and not command.steps:
        url = urlsplit(args[0])
        if url.scheme != "https" or url.hostname not in ALLOWED_HOSTS or url.username or url.port not in {None, 443}:
            raise HTTPException(400, "Unsupported navigation")
        await page.goto(args[0], **options(args[1]))
        return None
    target = page
    for step in command.steps:
        values = decode(step["args"])
        name = step["method"]
        if name in {"get_by_role", "get_by_text"}:
            target = getattr(target, name)(values[0], **options(values[1] if len(values) > 1 else {}))
        elif name == "locator":
            target = target.locator(values[0])
        elif name == "first":
            target = target.first
        else:
            raise HTTPException(400, "Unsupported locator")
    if method in {"count", "inner_text", "is_enabled"} and command.steps:
        return await getattr(target, method)()
    if method in {"wait_for", "click"} and command.steps:
        await getattr(target, method)(**options(args[0]))
    elif method == "get_attribute" and command.steps:
        return await target.get_attribute(args[0], **options(args[1]))
    elif method == "fill" and command.steps:
        # Native fill can duplicate text in Threads' React contenteditable.
        # Replace through keyboard events; the publisher still verifies exact text.
        await target.click()
        await target.press("ControlOrMeta+A")
        await target.press("Backspace")
        # Camoufox/Gecko may insert supplementary characters twice. Type BMP
        # runs normally, then verify each supplementary character and remove
        # only a proven extra copy. The publisher still checks the full text.
        # On X a second typed emoji is lost (seen 2026-12-07), and Playwright's
        # keyboard.insert_text loses it the same way in Camoufox. The editor's own
        # insertText command keeps every emoji (checked live), so X uses it and
        # Threads keeps typing.
        # Typed Chinese characters get lost on X as well, for example one at the
        # start of a paragraph (seen 2026-12-07), so X inserts CJK runs the same way.
        on_x = urlsplit(getattr(page, "url", "") or "").hostname in X_HOSTS
        expected = ""
        for chunk in (X_SPLIT if on_x else TYPED_SPLIT).split(args[0].replace("\r\n", "\n")):
            if not chunk:
                continue
            # A lone emoji, or on X an emoji with its tail; other chunks start below U+10000.
            supplementary = ord(chunk[0]) > 0xffff
            inserted = on_x and (supplementary or CJK_RUN.fullmatch(chunk) is not None)
            # Caret positions the chunk takes: one per emoji, one per Chinese character.
            steps = 1 if supplementary else len(chunk)
            if inserted:
                # At the start of a paragraph the X editor breaks on inserted text: a Chinese
                # run doubles, or later keys land in the wrong places and erasing stops working
                # (seen 2026-12-08). Mid-line insertion works, so such a chunk goes in after a
                # typed placeholder, which the arrow keys and Backspace then remove.
                leading = expected == "" or expected.endswith("\n")
                if leading:
                    await target.press_sequentially(X_PLACEHOLDER, timeout=TYPING_TIMEOUT_MS)
                await page.evaluate("text => document.execCommand('insertText', false, text)", chunk)
                if leading:
                    for _ in range(steps):
                        await target.press("ArrowLeft")
                    await target.press("Backspace")
                    for _ in range(steps):
                        await target.press("ArrowRight")
            else:
                await target.press_sequentially(chunk, timeout=TYPING_TIMEOUT_MS)
            expected += chunk
            if supplementary or inserted:
                actual = editor_text(await target.inner_text())
                if actual == editor_text(expected + chunk):
                    # A proven extra copy: Gecko can type an emoji twice, and the X editor
                    # inserts a Chinese run twice at the start of a paragraph (seen 2026-12-07).
                    for _ in range(steps):
                        await target.press("Backspace")
                    actual = editor_text(await target.inner_text())
                if actual != editor_text(expected):
                    raise HTTPException(409, "Editor text differs after Unicode entry")
    elif method == "set_input_files" and command.steps:
        await target.set_input_files(media_files(args[0]))
    elif method in {"evaluate", "evaluate_all"}:
        # Code comes only from the authenticated Studio worker, never from UI input.
        return await getattr(target, method)(args[0], *args[1:2])
    elif method == "wait_for_function" and not command.steps:
        handle = await page.wait_for_function(args[0], arg=args[1], **options(args[2]))
        await handle.dispose()
    else:
        raise HTTPException(400, "Unsupported operation")
    return None


@app.post("/studio/command", include_in_schema=False)
async def command(request: Request, body: Command):
    if not hmac.compare_digest(request.headers.get("X-Studio-Key", ""), KEY):
        raise HTTPException(401, "Authentication required")
    # Origin-bearing browser requests must never reach the worker control API.
    if request.headers.get("origin"):
        raise HTTPException(403, "Worker requests only")
    async with lock:
        try:
            async with asyncio.timeout(90):
                page = await page_for_profile(body.profile)
                result = await execute(page, body)
                return {"url": page.url, "result": result}
        except HTTPException:
            raise
        except Exception:
            # Avoid leaking typed post text, URLs, passwords or DOM snippets.
            raise HTTPException(409, "Browser operation failed; inspect the profile") from None


# CPM mounts the static web UI at "/", so put this explicit route before it.
app.router.routes.insert(0, app.router.routes.pop())
