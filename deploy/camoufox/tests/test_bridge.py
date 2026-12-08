import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

os.environ.setdefault("CAMOUFOX_STUDIO_KEY", "test-only-key-" * 4)
os.environ.setdefault("CPM_DB_PATH", "/tmp/studio-bridge-tests/profiles.db")
import studio_bridge as bridge
from fastapi import HTTPException
from pydantic import ValidationError


class BridgeTests(unittest.IsolatedAsyncioTestCase):
    async def test_unauthenticated_commands_cannot_launch_a_browser(self):
        for headers, status in [({}, 401), ({"X-Studio-Key": bridge.KEY, "origin": "http://evil.test"}, 403)]:
            with patch.object(bridge, "page_for_profile", new_callable=AsyncMock) as get_page:
                with self.assertRaises(HTTPException) as error:
                    await bridge.command(SimpleNamespace(headers=headers), bridge.Command(method="ensure"))
                self.assertEqual(error.exception.status_code, status)
                get_page.assert_not_called()

    async def test_ensure_never_navigates_or_retries_login(self):
        page = SimpleNamespace(goto=AsyncMock())
        result = await bridge.execute(page, bridge.Command(method="ensure"))
        self.assertIn("profile_id", result)
        page.goto.assert_not_called()

    async def test_navigation_rejects_untrusted_origins(self):
        page = SimpleNamespace(goto=AsyncMock())
        for url in ["http://www.threads.com/", "https://threads.com.evil.test/", "https://user@threads.com/", "file:///etc/passwd", "https://threads.com:444/"]:
            with self.assertRaises(HTTPException):
                await bridge.execute(page, bridge.Command(method="goto", args=[url, {}]))
        page.goto.assert_not_called()
        await bridge.execute(page, bridge.Command(method="goto", args=["https://www.threads.com/@mimiao.crm", {"waitUntil": "domcontentloaded"}]))
        page.goto.assert_awaited_once_with("https://www.threads.com/@mimiao.crm", wait_until="domcontentloaded")

    async def test_unknown_methods_are_rejected(self):
        with self.assertRaises(HTTPException):
            await bridge.execute(object(), bridge.Command(method="close"))

    async def test_fill_corrects_only_proven_duplicate_unicode(self):
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                 inner_text=AsyncMock(side_effect=["First \U0001f642\U0001f642", "First \U0001f642", "First \U0001f642\n\nSecond \U0001f49c"]))
        page = SimpleNamespace(get_by_role=Mock(return_value=target))
        text = "First \U0001f642\n\nSecond \U0001f49c"
        await bridge.execute(page, bridge.Command(method="fill", args=[text], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual([c.args[0] for c in target.press.await_args_list], ["ControlOrMeta+A", "Backspace", "Backspace"])
        self.assertEqual([c.args[0] for c in target.press_sequentially.await_args_list], ["First ", "\U0001f642", "\n\nSecond ", "\U0001f49c"])

    async def test_fill_accepts_x_paragraph_breaks_before_an_emoji(self):
        # The X editor returns a blank line between paragraphs as three line breaks.
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                 inner_text=AsyncMock(return_value="First\n\n\nSecond \U0001f642"))
        page = SimpleNamespace(get_by_role=Mock(return_value=target))
        await bridge.execute(page, bridge.Command(method="fill", args=["First\n\nSecond \U0001f642"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual([c.args[0] for c in target.press.await_args_list], ["ControlOrMeta+A", "Backspace"])

    async def test_fill_inserts_emoji_as_text_on_x_only(self):
        for url, inserted in [("https://x.com/compose/post", True), ("https://www.threads.com/@a", False)]:
            target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                     inner_text=AsyncMock(side_effect=["Ok \U0001f605", "Ok \U0001f605\U0001f3a7"]))
            page = SimpleNamespace(url=url, evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
            await bridge.execute(page, bridge.Command(method="fill", args=["Ok \U0001f605\U0001f3a7"], steps=[{"method":"get_by_role","args":["textbox"]}]))
            typed = [c.args[0] for c in target.press_sequentially.await_args_list]
            if inserted:
                self.assertEqual(typed, ["Ok "])
                self.assertEqual([c.args[1] for c in page.evaluate.await_args_list], ["\U0001f605", "\U0001f3a7"])
            else:
                self.assertEqual(typed, ["Ok ", "\U0001f605", "\U0001f3a7"])
                page.evaluate.assert_not_called()

    async def test_fill_inserts_an_emoji_with_its_variation_selector_on_x(self):
        emoji, selector = chr(0x1F5D3), chr(0xFE0F)
        text = "Ok " + emoji + selector + " hi"
        for url, inserted in [("https://x.com/compose/post", True), ("https://www.threads.com/@a", False)]:
            target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                     inner_text=AsyncMock(return_value="Ok " + emoji + (selector if inserted else "")))
            page = SimpleNamespace(url=url, evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
            await bridge.execute(page, bridge.Command(method="fill", args=[text], steps=[{"method":"get_by_role","args":["textbox"]}]))
            typed = [c.args[0] for c in target.press_sequentially.await_args_list]
            if inserted:
                self.assertEqual(typed, ["Ok ", " hi"])
                self.assertEqual([c.args[1] for c in page.evaluate.await_args_list], [emoji + selector])
            else:
                self.assertEqual(typed, ["Ok ", emoji, selector + " hi"])

    async def test_x_keeps_joined_emoji_in_one_chunk(self):
        flag = chr(0x1F3F3) + chr(0xFE0F) + chr(0x200D) + chr(0x1F308)
        self.assertEqual([c for c in bridge.X_SPLIT.split("A " + flag + " b") if c], ["A ", flag, " b"])

    async def test_fill_inserts_hanzi_as_text_on_x_only(self):
        hanzi = chr(0x4EBA) + chr(0x53E3)
        text = "Ok, " + hanzi + " (ren)"
        for url, inserted in [("https://x.com/compose/post", True), ("https://www.threads.com/@a", False)]:
            target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                     inner_text=AsyncMock(return_value="Ok, " + hanzi))
            page = SimpleNamespace(url=url, evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
            await bridge.execute(page, bridge.Command(method="fill", args=[text], steps=[{"method":"get_by_role","args":["textbox"]}]))
            typed = [c.args[0] for c in target.press_sequentially.await_args_list]
            self.assertEqual([c.args[0] for c in target.press.await_args_list], ["ControlOrMeta+A", "Backspace"])
            if inserted:
                self.assertEqual(typed, ["Ok, ", " (ren)"])
                self.assertEqual([c.args[1] for c in page.evaluate.await_args_list], [hanzi])
            else:
                self.assertEqual(typed, [text])
                page.evaluate.assert_not_called()

    async def test_fill_inserts_hanzi_after_a_placeholder_at_a_paragraph_start_on_x(self):
        hanzi = chr(0x4EBA) + chr(0x53E3)
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(),
                                 inner_text=AsyncMock(return_value="Ok.\n\n\n" + hanzi))
        page = SimpleNamespace(url="https://x.com/compose/post", evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
        await bridge.execute(page, bridge.Command(method="fill", args=["Ok.\n\n" + hanzi + " (ren)"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual([c.args[0] for c in target.press_sequentially.await_args_list], ["Ok.\n\n", "x", " (ren)"])
        self.assertEqual([c.args[1] for c in page.evaluate.await_args_list], [hanzi])
        self.assertEqual([c.args[0] for c in target.press.await_args_list],
                         ["ControlOrMeta+A", "Backspace", "ArrowLeft", "ArrowLeft", "Backspace", "ArrowRight", "ArrowRight"])

    async def test_fill_inserts_a_leading_emoji_after_a_placeholder_on_x(self):
        emoji = chr(0x1F642)
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(), inner_text=AsyncMock(return_value=emoji))
        page = SimpleNamespace(url="https://x.com/compose/post", evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
        await bridge.execute(page, bridge.Command(method="fill", args=[emoji + " Hi"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual([c.args[0] for c in target.press_sequentially.await_args_list], ["x", " Hi"])
        self.assertEqual([c.args[0] for c in target.press.await_args_list], ["ControlOrMeta+A", "Backspace", "ArrowLeft", "Backspace", "ArrowRight"])

    async def test_typing_gets_more_time_than_the_default_action_timeout(self):
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock())
        page = SimpleNamespace(url="https://x.com/compose/post", get_by_role=Mock(return_value=target))
        await bridge.execute(page, bridge.Command(method="fill", args=["A long plain post"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual(target.press_sequentially.await_args.kwargs, {"timeout": 60000})

    async def test_fill_stops_when_x_loses_a_hanzi(self):
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(), inner_text=AsyncMock(return_value="Ok.\n\n"))
        page = SimpleNamespace(url="https://x.com/compose/post", evaluate=AsyncMock(return_value=True), get_by_role=Mock(return_value=target))
        with self.assertRaises(HTTPException):
            await bridge.execute(page, bridge.Command(method="fill", args=["Ok.\n\n" + chr(0x4EBA) + " (ren)"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual([c.args[0] for c in target.press_sequentially.await_args_list], ["Ok.\n\n", "x"])

    async def test_fill_rejects_unexpected_unicode_mutations(self):
        target = SimpleNamespace(click=AsyncMock(), press=AsyncMock(), press_sequentially=AsyncMock(), inner_text=AsyncMock(return_value="wrong"))
        page = SimpleNamespace(get_by_role=Mock(return_value=target))
        with self.assertRaises(HTTPException):
            await bridge.execute(page, bridge.Command(method="fill", args=["\U0001f642"], steps=[{"method":"get_by_role","args":["textbox"]}]))
        self.assertEqual(target.press.await_count, 2)

    async def test_lost_click_is_not_retried_and_error_text_is_private(self):
        page = SimpleNamespace(url="https://www.threads.com/")
        with patch.object(bridge, "page_for_profile", AsyncMock(return_value=page)), \
             patch.object(bridge, "execute", AsyncMock(side_effect=RuntimeError("private password"))) as execute:
            with self.assertRaises(HTTPException) as error:
                await bridge.command(SimpleNamespace(headers={"X-Studio-Key": bridge.KEY}), bridge.Command(method="click"))
            self.assertNotIn("private password", str(error.exception))
            execute.assert_awaited_once()

    async def test_media_cannot_escape_shared_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory) / "media"
            root.mkdir()
            photo = root / "photo.jpg"
            photo.write_bytes(b"photo")
            secret = Path(directory) / "secret"
            secret.write_bytes(b"private")
            (root / "link.jpg").symlink_to(secret)
            with patch.object(bridge, "MEDIA_ROOT", root):
                self.assertEqual(bridge.media_files([str(photo)]), [str(photo)])
                for files in [[], [str(secret)], [str(root / "link.jpg")], [str(root / "../secret")]]:
                    with self.assertRaises(HTTPException):
                        bridge.media_files(files)

    async def test_automatic_backups_are_disabled(self):
        self.assertEqual(await bridge.ProfileBackupManager.create_due_backups(object()), [])


def fake_manager(running):
    sessions = SimpleNamespace(active_sessions={}, is_running=lambda pid: pid in running)
    def start(pid, **_):
        running.add(pid)
        sessions.active_sessions[pid] = SimpleNamespace(camoufox=SimpleNamespace(browser=SimpleNamespace(pages=[SimpleNamespace(is_closed=lambda: False, set_default_timeout=Mock(), set_default_navigation_timeout=Mock())], new_page=AsyncMock())))
    def stop(pid):
        running.discard(pid)
        sessions.active_sessions.pop(pid, None)
    return SimpleNamespace(browser_sessions=sessions, launch_browser=AsyncMock(side_effect=start), close_browser=AsyncMock(side_effect=stop))


class MultiProfileTests(unittest.IsolatedAsyncioTestCase):
    async def test_unknown_profile_is_rejected_before_launch(self):
        manager = fake_manager(set())
        with patch.dict(bridge.profiles, {"mimiao": "a"}, clear=True), patch.dict(bridge.pages, clear=True), \
             patch.object(bridge, "recent", []), patch.object(bridge, "get_profile_manager", return_value=manager):
            with self.assertRaises(HTTPException) as error:
                await bridge.page_for_profile("zibao")
        self.assertEqual(error.exception.status_code, 400)
        manager.launch_browser.assert_not_awaited()

    async def test_profile_names_are_validated(self):
        with self.assertRaises(ValidationError):
            bridge.Command(method="ensure", profile="Bad Name")
        self.assertEqual(bridge.Command(method="ensure").profile, "mimiao")

    async def test_ensure_reports_the_requested_profile(self):
        with patch.dict(bridge.profiles, {"mimiao": "a", "zibao": "b"}, clear=True):
            result = await bridge.execute(SimpleNamespace(), bridge.Command(method="ensure", profile="zibao"))
        self.assertEqual(result, {"profile_id": "b", "profile": "zibao"})

    async def test_navigation_allows_x_but_not_lookalikes(self):
        page = SimpleNamespace(goto=AsyncMock())
        await bridge.execute(page, bridge.Command(method="goto", args=["https://x.com/home", {}]))
        page.goto.assert_awaited_once()
        for url in ["https://x.com.evil.test/", "http://x.com/"]:
            with self.assertRaises(HTTPException):
                await bridge.execute(page, bridge.Command(method="goto", args=[url, {}]))
        page.goto.assert_awaited_once()

    async def test_evaluate_passes_at_most_one_argument(self):
        page = SimpleNamespace(evaluate=AsyncMock(return_value=1))
        await bridge.execute(page, bridge.Command(method="evaluate", args=["()=>1"]))
        page.evaluate.assert_awaited_with("()=>1")
        await bridge.execute(page, bridge.Command(method="evaluate", args=["(h)=>h", "zibao.test"]))
        page.evaluate.assert_awaited_with("(h)=>h", "zibao.test")

    async def test_opening_another_profile_closes_the_least_recently_used(self):
        running = set()
        manager = fake_manager(running)
        with patch.dict(bridge.profiles, {"mimiao": "a", "zibao": "b"}, clear=True), patch.dict(bridge.pages, clear=True), \
             patch.object(bridge, "recent", []), patch.object(bridge, "MAX_OPEN_PROFILES", 1), \
             patch.object(bridge, "get_profile_manager", return_value=manager):
            await bridge.page_for_profile("mimiao")
            manager.launch_browser.assert_awaited_once()
            await bridge.page_for_profile("zibao")
            manager.close_browser.assert_awaited_once_with("a")
            self.assertEqual(running, {"b"})
            self.assertEqual(manager.launch_browser.await_count, 2)
            await bridge.page_for_profile("zibao")
            self.assertEqual(manager.launch_browser.await_count, 2)

    async def test_two_profiles_stay_open_when_allowed(self):
        running = set()
        manager = fake_manager(running)
        with patch.dict(bridge.profiles, {"mimiao": "a", "zibao": "b"}, clear=True), patch.dict(bridge.pages, clear=True), \
             patch.object(bridge, "recent", []), patch.object(bridge, "MAX_OPEN_PROFILES", 2), \
             patch.object(bridge, "get_profile_manager", return_value=manager):
            await bridge.page_for_profile("mimiao")
            await bridge.page_for_profile("zibao")
        manager.close_browser.assert_not_awaited()
        self.assertEqual(running, {"a", "b"})

    async def test_command_uses_the_requested_profile(self):
        with patch.object(bridge, "page_for_profile", AsyncMock(return_value=SimpleNamespace(url="https://x.com/"))) as get_page, \
             patch.object(bridge, "execute", AsyncMock(return_value=None)):
            await bridge.command(SimpleNamespace(headers={"X-Studio-Key": bridge.KEY}), bridge.Command(method="ensure", profile="zibao"))
        get_page.assert_awaited_once_with("zibao")


if __name__ == "__main__":
    unittest.main()
