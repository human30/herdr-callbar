"""The two themes stay readable, and the states of an agent stay apart, also for color-blind eyes."""

import json
import os
import unittest

THEMES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "themes")
STATES = ("working", "blocked", "done", "error")


def light(color):
    def linear(at):
        value = int(color[at:at + 2], 16) / 255
        return value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4

    return [linear(1), linear(3), linear(5)]


def contrast(a, b):
    one, two = sorted((0.2126 * r + 0.7152 * g + 0.0722 * b for r, g, b in (light(a), light(b))))
    return (two + 0.05) / (one + 0.05)


# Machado, Oliveira and Fernandes 2009, the strongest form of each.
EYES = {
    "usual": ((1, 0, 0), (0, 1, 0), (0, 0, 1)),
    "protan": ((0.152286, 1.052583, -0.204868), (0.114503, 0.786281, 0.099216),
               (-0.003882, -0.048116, 1.051998)),
    "deutan": ((0.367322, 0.860646, -0.227968), (0.280085, 0.672501, 0.047413),
               (-0.011820, 0.042940, 0.968881)),
}  # fmt: skip


def lab(color, eye):
    r, g, b = (max(0.0, sum(m * c for m, c in zip(row, light(color)))) for row in EYES[eye])
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
            1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)  # fmt: skip


def apart(a, b, eye):
    return 100 * sum((x - y) ** 2 for x, y in zip(lab(a, eye), lab(b, eye))) ** 0.5


class Themes(unittest.TestCase):
    def each(self):
        for name in ("quiet-night", "quiet-day"):
            with open(os.path.join(THEMES, name + ".json"), encoding="utf-8") as handle:
                theme = json.load(handle)
            yield theme, {**theme["colors"], "background": theme["background"],
                          "error": theme["ansi"][1]}  # fmt: skip

    def test_text_can_be_read(self):
        for theme, colors in self.each():
            self.assertEqual(len(theme["ansi"]), 16)
            for ground in ("background", "canvas", "chrome", "surface", "popover", "raised", "hover",
                           "selected"):  # fmt: skip
                self.assertGreaterEqual(contrast(colors["foreground"], colors[ground]), 7, ground)
                self.assertGreaterEqual(contrast(colors["muted"], colors[ground]), 4.5, ground)
            for ground in ("background", "chrome", "surface", "popover"):
                for ink in ("dim", "accent", *STATES):
                    self.assertGreaterEqual(contrast(colors[ink], colors[ground]), 4.5, (ink, ground))
            self.assertGreaterEqual(contrast(colors["accent_foreground"], colors["accent"]), 4.5)
            self.assertGreaterEqual(contrast(colors["solid_foreground"], colors["solid"]), 7)
            for at, ink in enumerate(theme["ansi"]):
                if at:  # Color 0 is black, which programs use as a ground and not for text.
                    self.assertGreaterEqual(contrast(ink, theme["background"]), 4.5, at)
            self.assertGreaterEqual(contrast(theme["foreground"], theme["selection"]), 4.5)

    def test_states_are_apart(self):
        for _, colors in self.each():
            for eye in EYES:
                for at, one in enumerate(STATES):
                    for two in STATES[at + 1:]:
                        self.assertGreater(apart(colors[one], colors[two], eye), 5.5, (eye, one, two))


if __name__ == "__main__":
    unittest.main()
