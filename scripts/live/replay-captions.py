"""Create private, editable English VTT from a creator's local recording.

Requires ffmpeg and faster-whisper. Supply a local CTranslate2 model directory.
No network calls, automatic publication or uploads. Review names before use.
"""
import argparse
import json
import sys
from pathlib import Path
import subprocess
import numpy as np
from faster_whisper import WhisperModel


def stamp(seconds):
    seconds, ms = divmod(round(seconds * 1000), 1000)
    minutes, seconds = divmod(seconds, 60)
    hours, minutes = divmod(minutes, 60)
    return f"{hours:02}:{minutes:02}:{seconds:02}.{ms:03}"


def transcribe(source, model_dir, vocabulary):
    model = WhisperModel(str(model_dir.resolve()), device="cpu", compute_type="int8",
                         cpu_threads=4, local_files_only=True)
    # Read bounded windows. Restrict ffmpeg input to local media.
    command = ["ffmpeg", "-v", "error", "-nostdin", "-protocol_whitelist", "file",
               "-i", str(source.resolve()), "-vn", "-af", "highpass=f=80",
               "-ar", "16000", "-ac", "1", "-f", "f32le", "-"]
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        offset = 0
        while pcm := process.stdout.read(16000 * 4 * 300):
            audio = np.frombuffer(pcm, dtype="float32")
            yield from recognize(model, audio, vocabulary, offset)
            offset += len(audio) / 16000
        if process.wait():
            raise RuntimeError("Could not decode recording")


def recognize(model, audio, vocabulary, offset=0):
    segments, _ = model.transcribe(
        audio, language="en", word_timestamps=True, hotwords=vocabulary,
        temperature=0, condition_on_previous_text=False, vad_filter=True,
        vad_parameters={"threshold": 0.22, "min_silence_duration_ms": 1600, "speech_pad_ms": 650})
    words = []
    for segment in segments:
        for word in segment.words or []:
            if words and word.start - words[-1].end >= 1.2:
                yield offset, words
                words = []
            words.append(word)
            if word.word.strip().endswith((".", "!", "?")) or word.end - words[0].start >= 14:
                yield offset, words
                words = []
    if words:
        yield offset, words


def studio_rows(model, audio):
    from faster_whisper.vad import get_speech_timestamps
    # Decode at natural pauses so a sentence cannot straddle a 30s model window.
    regions = get_speech_timestamps(audio, threshold=0.28, min_silence_duration_ms=550,
                                    speech_pad_ms=260, max_speech_duration_s=24)
    rows = []
    spans = []
    for region in regions:
        left, right = region["start"], region["end"]
        if spans and right - spans[-1][0] <= 24 * 16000 and left - spans[-1][1] < 32000:
            spans[-1][1] = right
        else:
            spans.append([left, right])
    for left, right in spans:
        parts, _ = model.transcribe(audio[left:right], language="en", word_timestamps=True,
                                    hotwords="Dinn Labs, AI, Web2, Web3, cryptocurrency",
                                    temperature=0, condition_on_previous_text=False)
        for part in parts:
            if part.text.strip() and part.end > part.start:
                rows.append({"start": left/16000 + part.start, "end": left/16000 + part.end,
                             "text": part.text.strip()})
    # Check uncovered speech independently of the text decoder.
    for region in regions:
        at, end = region["start"]/16000, region["end"]/16000
        for row in list(rows):
            if row.get("gap") or row["end"] <= at or row["start"] >= end:
                continue
            if row["start"] - at > 1.5:
                rows.append({"start": at, "gap": True})
            at = max(at, row["end"])
        if end - at > 1.5:
            rows.append({"start": at, "gap": True})
    return sorted(rows, key=lambda r: r["start"])


def studio(model_dir):
    # Headerless 16 kHz mono PCM only. No filenames, URLs or user prompts.
    pcm = sys.stdin.buffer.read(32000 * 90 + 1)
    if not pcm or len(pcm) % 2 or len(pcm) > 32000 * 90:
        raise ValueError("Invalid audio length")
    audio = np.frombuffer(pcm, dtype="<i2").astype("float32") / 32768
    model = WhisperModel(model_dir, device="cpu", compute_type="int8",
                         cpu_threads=2, local_files_only=True)
    print(json.dumps(studio_rows(model, audio)))


if __name__ == "__main__" and len(sys.argv) == 3 and sys.argv[1] == "--studio":
    studio(sys.argv[2])
    sys.exit(0)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--vocabulary", default="")
    args = parser.parse_args()
    if not args.source.is_file() or not args.model.is_dir() or args.output.exists():
        parser.error("Provide a recording, local model and unused output path.")
    blocks = []
    for offset, words in transcribe(args.source, args.model, args.vocabulary):
        start, end = offset + words[0].start, offset + words[-1].end
        text = "".join(w.word for w in words).strip()
        if text and end > start:
            blocks.append(f"{stamp(start)} --> {stamp(end)}\n{text}")
    if not blocks:
        parser.error("No usable speech detected.")
    with args.output.open("x", encoding="utf8") as out:
        out.write("WEBVTT\n\n" + "\n\n".join(blocks) + "\n")
    print(f"{len(blocks)} draft cues. Review against the recording before use.")
