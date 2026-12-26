"""Exercise runtime status with real links in a disposable fixture."""

from pathlib import Path
import tempfile
import unittest

from dashboard.build_dashboard import scan_runtimes


class RuntimeStatusTests(unittest.TestCase):
    def test_matching_paths_must_resolve_to_directories(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            links = root / "project" / ".codex"
            suite = root / "suites" / "demo"
            links.mkdir(parents=True)
            config = {"runtimes": [{"path": str(links.parent), "expected_suite": "demo"}]}

            def check(status):
                issues = []
                runtime, = scan_runtimes(config, suite.parent, issues)
                self.assertEqual(runtime["status"], status)
                self.assertEqual(bool(issues), status in {"partial", "wrong-target", "occupied"})

            check("missing")
            for kind in ("agents", "skills"):
                (links / kind).symlink_to(suite / kind, target_is_directory=True)
            check("wrong-target")
            (suite / "agents").mkdir(parents=True)
            check("partial")
            (suite / "skills").touch()
            check("partial")
            (suite / "skills").unlink()
            (suite / "skills").mkdir()
            check("connected")
            (links / "agents").unlink()
            (links / "agents").mkdir()
            check("occupied")
