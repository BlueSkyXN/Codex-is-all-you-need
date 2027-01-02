"""Package contract checks for the Design Next plugin."""

from __future__ import annotations

import importlib.util
import json
import re
import sys
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins" / "design-next"
SKILLS = PLUGIN / "skills"
CODEX_MARKETPLACE = ROOT / ".agents" / "plugins" / "marketplace.json"
CLAUDE_MARKETPLACE = ROOT / ".claude-plugin" / "marketplace.json"

SURFACE_SCRIPT = ROOT / "scripts" / "check_codex_next_surface.py"
SURFACE_SPEC = importlib.util.spec_from_file_location(
    "check_codex_next_surface_for_design", SURFACE_SCRIPT
)
assert SURFACE_SPEC is not None and SURFACE_SPEC.loader is not None
surface = importlib.util.module_from_spec(SURFACE_SPEC)
sys.modules[SURFACE_SPEC.name] = surface
SURFACE_SPEC.loader.exec_module(surface)

EXPECTED_SKILLS = frozenset(
    {
        "uxuidesign-review",
        "uxuidesign-explore",
        "uxuidesign-research",
        "uxuidesign-build",
        "uxuidesign-polish",
        "uxuidesign-states",
        "uxuidesign-motion",
        "uxuidesign-system",
    }
)
# The model may start this read-only skill; the others wait for their command.
MODEL_INVOCABLE = frozenset({"uxuidesign-review"})
LINK = re.compile(r"\]\(([^)#\s<>]+)(?:#[^)]*)?\)")
SECTION = re.compile(r"([\w-]+\.md)\)?\s*第 ([\d、 到和]+)节")
LOCAL_PATH = re.compile(rb"/Users/|/Volumes/|/home/[a-z]")


def package_files() -> list[Path]:
    return sorted(path for path in PLUGIN.rglob("*") if path.is_file() and path.name != ".DS_Store")


def links(path: Path) -> list[Path]:
    targets = LINK.findall(path.read_text(encoding="utf-8"))
    return [(path.parent / target).resolve() for target in targets if "://" not in target]


class DesignNextPackageTest(unittest.TestCase):
    def test_skill_directories_and_names(self) -> None:
        self.assertEqual({path.name for path in SKILLS.iterdir() if path.is_dir()}, EXPECTED_SKILLS)
        for name in EXPECTED_SKILLS:
            head = (SKILLS / name / "SKILL.md").read_text(encoding="utf-8").split("---", 2)[1]
            self.assertIn(f"\nname: {name}\n", head)

    def test_relative_links_resolve(self) -> None:
        for path in package_files():
            if path.suffix != ".md":
                continue
            for target in links(path):
                with self.subTest(file=path.relative_to(PLUGIN), target=target.name):
                    self.assertTrue(target.exists(), f"{path}: broken link to {target}")

    def test_section_references_exist(self) -> None:
        """A phrase such as "forms.md 第 9 节" must point at a heading numbered 9."""
        checked = 0
        for path in package_files():
            if path.suffix not in {".md", ".js", ".html"}:
                continue
            for name, numbers in SECTION.findall(path.read_text(encoding="utf-8")):
                targets = list(SKILLS.rglob(name))
                self.assertEqual(len(targets), 1, f"{path}: {name}")
                headings = set(re.findall(r"^## (\d+)\.", targets[0].read_text(encoding="utf-8"), re.M))
                for number in re.findall(r"\d+", numbers):
                    checked += 1
                    with self.subTest(file=path.relative_to(PLUGIN), target=name, section=number):
                        self.assertIn(number, headings)
        self.assertGreater(checked, 20)

    def test_supporting_files_are_reachable(self) -> None:
        linked = {target for path in package_files() if path.suffix == ".md" for target in links(path)}
        supporting = [
            path
            for path in SKILLS.rglob("*")
            if path.is_file() and {"references", "scripts", "assets"} & set(path.relative_to(SKILLS).parts)
        ]
        self.assertTrue(supporting)
        self.assertEqual([str(path) for path in supporting if path.resolve() not in linked], [])

    def test_only_the_read_only_skill_starts_by_itself(self) -> None:
        for name in EXPECTED_SKILLS:
            with self.subTest(skill=name):
                errors: list[str] = []
                has_sidecar, allow_implicit = surface.inspect_openai_sidecar(SKILLS / name, errors=errors)
                self.assertEqual((errors, has_sidecar), ([], True))
                self.assertIs(allow_implicit, name in MODEL_INVOCABLE)
                frontmatter, _, _ = surface.parse_frontmatter(SKILLS / name / "SKILL.md")
                if name in MODEL_INVOCABLE:
                    self.assertNotIn("disable-model-invocation", frontmatter)
                else:
                    self.assertIs(frontmatter.get("disable-model-invocation"), True)

    def test_skills_share_files_but_not_entrypoints(self) -> None:
        for path in SKILLS.rglob("*.md"):
            owner = SKILLS / path.relative_to(SKILLS).parts[0]
            for target in links(path):
                if target.name == "SKILL.md":
                    self.assertEqual(target.parent, owner.resolve(), f"{path} links to another skill's SKILL.md")

    def test_manifests_and_marketplaces_agree(self) -> None:
        codex = json.loads((PLUGIN / ".codex-plugin" / "plugin.json").read_text(encoding="utf-8"))
        claude = json.loads((PLUGIN / ".claude-plugin" / "plugin.json").read_text(encoding="utf-8"))
        for key, value in claude.items():
            self.assertEqual(codex[key], value, key)
        for marketplace in (CODEX_MARKETPLACE, CLAUDE_MARKETPLACE):
            entries = json.loads(marketplace.read_text(encoding="utf-8"))["plugins"]
            entry = next(item for item in entries if item["name"] == "design-next")
            self.assertEqual(entry["description"], codex["description"])

    def test_readme_lists_every_skill_and_no_local_paths_leak(self) -> None:
        readme = (PLUGIN / "README.md").read_text(encoding="utf-8")
        for name in EXPECTED_SKILLS:
            self.assertIn(f"`{name}`", readme)
        for path in package_files():
            content = path.read_bytes()
            self.assertIsNone(LOCAL_PATH.search(content), path)
            content.decode("utf-8")

    def test_previews_stay_outside_plugin(self) -> None:
        bundled = [p.relative_to(PLUGIN) for p in package_files() if p.suffix.lower() == ".png"]
        self.assertEqual(bundled, [], "Keep screenshots under examples/design-next/")

        guide = ROOT / "examples" / "design-next" / "README.md"
        for target in links(guide):
            with self.subTest(target=target.name):
                self.assertTrue(target.is_file(), target)
                if target.suffix.lower() == ".png":
                    self.assertTrue(target.is_relative_to(guide.parent), target)
                    content = target.read_bytes()
                    self.assertTrue(content.startswith(b"\x89PNG\r\n\x1a\n"), target)
                    self.assertIsNone(LOCAL_PATH.search(content), target)


if __name__ == "__main__":
    unittest.main()
