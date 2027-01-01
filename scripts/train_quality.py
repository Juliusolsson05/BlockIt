# /// script
# requires-python = ">=3.11"
# dependencies = ["onnxruntime", "numpy", "tokenizers<0.23"]
# ///
"""Trains the layer that tells posts that teach something from slop.

    uv run scripts/train_quality.py test/posts.json [more.json ...]

Each file holds {"knowledge": [...], "slop": [...]}. The posts in test/posts.json were
written for this project, so the shipped weights contain nobody else's words.
"""
import json
import sys
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

ROOT = Path(__file__).parent.parent
tokenizer = Tokenizer.from_file(str(ROOT / "extension/models/tokenizer.json"))
tokenizer.enable_truncation(77)
tokenizer.enable_padding(length=77, pad_id=0)
model = ort.InferenceSession(ROOT / "extension/models/text.onnx")


def embed(texts):
    ids = np.array([tokenizer.encode(text).ids for text in texts], dtype=np.int64)
    vectors = model.run(None, {"input_ids": ids, "attention_mask": np.ones_like(ids)})[0]
    return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)


files = [json.loads(Path(name).read_text()) for name in sys.argv[1:]]
good = embed([post for file in files for post in file["knowledge"]])
bad = embed([post for file in files for post in file["slop"]])
x = np.vstack([good, bad])
# Every vector from this model shares a large common part; without it, training is steadier.
common = x.mean(0)
x = x - common
y = np.r_[np.ones(len(good)), np.zeros(len(bad))]
# Both kinds count equally, although there are more examples of slop.
weight = np.where(y > 0, 0.5 / len(good), 0.5 / len(bad))
w, b = np.zeros(x.shape[1]), 0.0
for _ in range(4000):
    error = weight * (1 / (1 + np.exp(-(x @ w + b))) - y)
    w -= 20 * (x.T @ error + 1e-2 * w)
    b -= 2 * error.sum()

b -= common @ w

print(f"kept {(good @ w + b > 0).sum()}/{len(good)}, hid {(bad @ w + b <= 0).sum()}/{len(bad)} (on its own training data)")
(ROOT / "src/quality.json").write_text(json.dumps({"bias": round(b, 4), "weights": [round(v, 4) for v in w]}))
