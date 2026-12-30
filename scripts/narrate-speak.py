# /// script
# requires-python = ">=3.12,<3.15"
# dependencies = ["kokoro-onnx==0.7.0"]
# ///
"""Speaks sentences with Kokoro: a JSON object on standard input, one PCM clip per sentence.

{"model", "voices": paths, "voice", "clips": [{"text", "out"}]}; a clip is 16-bit mono at 24 kHz.
"""

import json
import sys
import tempfile
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro

job = json.load(sys.stdin)
kokoro = Kokoro(job["model"], job["voices"])
voice = job["voice"]
if voice not in kokoro.get_voices():
    english = " ".join(v for v in kokoro.get_voices() if v[0] in "ab")
    sys.exit(f"Kokoro has no voice {voice}. Pass --voice with one of: {english}")
for number, clip in enumerate(job["clips"], 1):
    audio, _ = kokoro.create(
        clip["text"], voice=voice, lang="en-gb" if voice[0] == "b" else "en-us"
    )
    out = Path(clip["out"])
    part = Path(tempfile.gettempdir()) / out.name
    part.write_bytes((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
    # Only a whole clip gets its name, so a run cut short speaks on from here.
    part.rename(out)
    print(f"spoke {number} of {len(job['clips'])}", file=sys.stderr)
