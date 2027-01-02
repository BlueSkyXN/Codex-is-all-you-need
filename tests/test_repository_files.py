"""Checks for files that must stay out of the repository."""

import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
PNG = ":(icase,glob)**/*.png"


class RepositoryFilesTest(unittest.TestCase):
    def test_no_png_in_index_or_branch_history(self) -> None:
        indexed = subprocess.check_output(["git", "ls-files", "--", PNG], cwd=ROOT, text=True)
        self.assertFalse(indexed, f"Remove PNG files from the Git index:\n{indexed}")

        # A later deletion still leaves the image in an earlier commit.
        history = subprocess.check_output(
            ["git", "log", "--full-history", "-1", "--format=%h", "--name-only", "HEAD", "--", PNG],
            cwd=ROOT,
            text=True,
        )
        self.assertFalse(history, f"PNG files found in branch history:\n{history}")
