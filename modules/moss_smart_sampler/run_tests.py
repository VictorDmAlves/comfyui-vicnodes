"""Run offline tests from a temporary directory without importing ComfyUI."""
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


if __name__ == "__main__":
    source = Path(__file__).resolve().parent
    with tempfile.TemporaryDirectory(prefix="moss_smart_tests_") as temporary:
        tests = Path(temporary) / "tests"
        shutil.copytree(source / "tests", tests, ignore=shutil.ignore_patterns("__pycache__", ".pytest_cache"))
        env = dict(os.environ, MOSS_PLUGIN_SOURCE=str(source))
        code = subprocess.call([sys.executable, "-m", "pytest", "-q", str(tests)],
                               cwd=temporary, env=env)
        js_tests = sorted(tests.glob("test_*_js.cjs"))
        node = shutil.which("node")
        if node is None:
            print("Node.js unavailable: frontend tests were not run (Python results above).")
        else:
            env["MOSS_PRESET_SYNC_JS"] = str(source.parents[1] / "web" / "moss_smart_sampler" / "preset_sync.js")
            for js_test in js_tests:
                if subprocess.call([node, str(js_test)], cwd=temporary, env=env) != 0:
                    code = 1
    sys.exit(code)
