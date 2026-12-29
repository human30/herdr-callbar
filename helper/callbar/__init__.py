"""The part of Callbar that runs outside Herdr: sound, the voice engine and the agents."""

__version__ = "0.2.0"


class Problem(Exception):
    """Something the person can act on. ``code`` picks the sentence shown for it."""

    def __init__(self, code: str, detail: str = ""):
        super().__init__(f"{code}: {detail}" if detail else code)
        self.code, self.detail = code, detail
