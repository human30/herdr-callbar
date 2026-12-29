"""The small app that carries the sound on a Mac, so that no browser window opens.

It is built on the user's own computer from ``mac/sound.m``. A downloaded one would need Apple's
notarization, and this way everybody can read what listens to their microphone.
"""

from __future__ import annotations

import hashlib
import os
import plistlib
import shutil
import subprocess
import sys

from . import Problem

_SOURCE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mac")
APP = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "Callbar.app")
IDENTIFIER = "io.github.human30.callbar"
_LANGUAGES = ("en", "ko")


def _run(*command: str) -> "subprocess.CompletedProcess[bytes]":
    try:
        return subprocess.run(command, stdin=subprocess.DEVNULL, capture_output=True, timeout=180)
    except (OSError, subprocess.SubprocessError) as exc:
        raise Problem("app_not_built", str(exc)[-200:]) from None


def _files() -> "list[str]":
    return ["sound.m", "Info.plist", *(f"{name}.lproj/InfoPlist.strings" for name in _LANGUAGES)]


def _source_mark() -> str:
    mark = hashlib.sha256()
    for name in _files():
        with open(os.path.join(_SOURCE, name), "rb") as handle:
            mark.update(handle.read() + b"\0")
    return mark.hexdigest()


def is_current(app: str = APP) -> bool:
    """Whether the app is there and was made from this very source."""
    try:
        with open(os.path.join(app, "Contents", "Info.plist"), "rb") as handle:
            return plistlib.load(handle).get("CallbarSource") == _source_mark()
    except (OSError, ValueError, plistlib.InvalidFileException):
        return False


def build(app: str = APP, *extra: str) -> bool:
    """Make the app unless it is current. True when it was made anew.

    macOS ties its yes for the microphone to this very build, so it is not made without a reason.
    """
    if sys.platform != "darwin":
        raise Problem("app_not_built", "not a Mac")
    if is_current(app):
        return False
    # Asked first, because calling a missing compiler makes macOS open a window about it.
    if _run("/usr/bin/xcode-select", "-p").returncode:
        raise Problem("no_apple_tools")
    fresh = app + ".new"
    shutil.rmtree(fresh, ignore_errors=True)
    inside = os.path.join(fresh, "Contents")
    program = os.path.join(inside, "MacOS", "Callbar")
    os.makedirs(os.path.dirname(program))
    with open(os.path.join(_SOURCE, "Info.plist"), "rb") as handle:
        facts = plistlib.load(handle)
    facts["CallbarSource"] = _source_mark()
    with open(os.path.join(inside, "Info.plist"), "wb") as handle:
        plistlib.dump(facts, handle)
    for name in _LANGUAGES:
        shutil.copytree(os.path.join(_SOURCE, f"{name}.lproj"),
                        os.path.join(inside, "Resources", f"{name}.lproj"))  # fmt: skip
    try:
        for command in (
            ("/usr/bin/xcrun", "clang", "-fobjc-arc", "-O2", "-Wall", "-mmacosx-version-min=12.0",
             "-framework", "Cocoa", "-framework", "WebKit", *extra,
             os.path.join(_SOURCE, "sound.m"), "-o", program),
            ("/usr/bin/codesign", "--force", "--sign", "-", fresh),
        ):  # fmt: skip
            done = _run(*command)
            if done.returncode:
                said = done.stderr.decode("utf-8", "replace").strip()
                raise Problem("app_not_built", said[-300:])
        anew = os.path.exists(app)
        shutil.rmtree(app, ignore_errors=True)
        os.replace(fresh, app)
    finally:
        shutil.rmtree(fresh, ignore_errors=True)
    if anew:  # The yes for the last build doesn't hold for this one, so have macOS ask again.
        subprocess.run(["/usr/bin/tccutil", "reset", "Microphone", IDENTIFIER], capture_output=True)
    return True


def launch(address_file: str, app: str = APP) -> bool:
    """Start it through ``open``: then macOS asks for the microphone in Callbar's own name."""
    try:
        done = subprocess.run(["/usr/bin/open", "-g", "-n", app, "--args", address_file],
                              stdin=subprocess.DEVNULL, capture_output=True, timeout=15)  # fmt: skip
    except (OSError, subprocess.SubprocessError):
        return False
    return done.returncode == 0
