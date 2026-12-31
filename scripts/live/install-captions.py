"""Provision the optional Dinn Studio CPU transcription worker in an isolated directory."""
from pathlib import Path
import hashlib
import os
import subprocess
import sys
import urllib.request
import venv

if len(sys.argv) != 2:
    raise SystemExit("Usage: python install-captions.py <private-worker-directory>")
root = Path(sys.argv[1]).resolve()
model = root / "small.en"
model.mkdir(parents=True, exist_ok=True)
python = root / "env" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
if not python.exists():
    venv.create(root / "env", with_pip=True)
subprocess.run([str(python), "-m", "pip", "install", "faster-whisper==1.2.1"], check=True)
files = {
    "model.bin": "62b2a45b05ee59acb4a5341b33ee35e041395d378d418a18acfe4c9e768ee37a",
    "config.json": "666a9605530ac1f61fa8177f3702b4dacec9966749e42610839fcc32661d5fae",
    "tokenizer.json": "929c5252409436dce1b38a75d1abbcb5e132d170d8e324e4e04ed915fa2d22df",
    "vocabulary.txt": "ff77588746d3a2595d32ab5b69ffd7b95ce2441ac57533cb66fc3eb575a115cf",
}


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


for name, expected in files.items():
    dest = model / name
    if dest.is_file() and digest(dest) == expected:
        continue
    partial = model / (name + ".part")
    urllib.request.urlretrieve("https://huggingface.co/Systran/faster-whisper-small.en/resolve/main/" + name, partial)
    if digest(partial) != expected:
        raise SystemExit("Unexpected speech asset: " + name)
    partial.replace(dest)
subprocess.run([str(python), "-I", str(Path(__file__).with_name("replay-captions.py")),
                "--studio", str(model)], input=bytes(32000), check=True)
print(f"DINN_CAPTION_PYTHON={python}")
print(f"DINN_CAPTION_MODEL={model}")
