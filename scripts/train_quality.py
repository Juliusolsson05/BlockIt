# /// script
# requires-python = ">=3.11"
# dependencies = ["onnxruntime", "numpy", "tokenizers<0.23"]
# ///
"""Trains the small layers that recognise posts that teach something, and three kinds
of post people want gone.

    uv run scripts/train_quality.py

The posts in test/posts.json were written for this project, so the shipped weights
contain nobody else's words. test/keep-most.json is never trained on.
"""
import json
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


def train(good, bad, name):
    """Returns the layer that scores above zero for `good`."""
    x = np.vstack([good, bad])
    # Every vector from this model shares a large common part; without it, training is steadier.
    common = x.mean(0)
    x = x - common
    y = np.r_[np.ones(len(good)), np.zeros(len(bad))]
    # Both kinds count equally, although there are more examples of one.
    weight = np.where(y > 0, 0.5 / len(good), 0.5 / len(bad))
    w, b = np.zeros(x.shape[1]), 0.0
    for _ in range(4000):
        error = weight * (1 / (1 + np.exp(-(x @ w + b))) - y)
        w -= 20 * (x.T @ error + 1e-2 * w)
        b -= 2 * error.sum()
    b -= common @ w
    print(f"{name}: {(good @ w + b > 0).sum()}/{len(good)} and {(bad @ w + b <= 0).sum()}/{len(bad)} right (on its own training data)")
    return {"bias": round(float(b), 4), "weights": [round(float(v), 4) for v in w]}


posts = {kind: embed(list_) for kind, list_ in json.loads((ROOT / "test/posts.json").read_text()).items()}
fine = np.vstack([posts["knowledge"], posts["ordinary"]])
layers = {"knowledge": train(posts["knowledge"], posts["slop"], "knowledge")}
# "Keep most posts, but no ..." must not hide a normal post for teaching nothing, so
# each thing to avoid is recognised by itself, against ordinary posts.
for kind in ("bait", "dopamine", "negative"):
    layers[kind] = train(posts[kind], fine, kind)
(ROOT / "src/quality.json").write_text(json.dumps(layers))
