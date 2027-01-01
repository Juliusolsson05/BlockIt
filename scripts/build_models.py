# /// script
# requires-python = ">=3.11"
# dependencies = ["onnx", "onnx-ir", "onnxruntime", "numpy", "huggingface-hub"]
# ///
"""Rebuilds extension/models from TinyCLIP. Run: uv run scripts/build_models.py

The download holds both halves in one 337 MB file. They are split, because a rule or a
post needs only the text half, and stored in 4 bits where WebGPU supports it and 16 bits
for the rest.
"""
import json
import tempfile
from pathlib import Path

import numpy as np
import onnx
from huggingface_hub import hf_hub_download
from onnx import TensorProto, helper, numpy_helper, version_converter
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer

REPO = "onnx-community/TinyCLIP-ViT-40M-32-Text-19M-LAION400M-ONNX"
OUT = Path(__file__).parent.parent / "extension" / "models"


def shrink(path):
    # 4-bit embedding lookups only exist from opset 21.
    model = version_converter.convert_version(onnx.load(path), 21)
    quantizer = MatMulNBitsQuantizer(
        model, bits=4, block_size=32, is_symmetric=True,
        op_types_to_quantize=("MatMul", "Gather"), quant_axes=(("MatMul", 0), ("Gather", 1)),
    )
    quantizer.process()
    model = quantizer.model.model
    graph, casts = model.graph, []
    for tensor in list(graph.initializer):
        if tensor.data_type == TensorProto.FLOAT and len(tensor.raw_data) > 100_000:
            half = numpy_helper.from_array(numpy_helper.to_array(tensor).astype(np.float16), tensor.name + "_f16")
            graph.initializer.remove(tensor)
            graph.initializer.append(half)
            casts.append(helper.make_node("Cast", [half.name], [tensor.name], to=TensorProto.FLOAT))
    for cast in casts:
        graph.node.insert(0, cast)
    return model


OUT.mkdir(parents=True, exist_ok=True)
both = hf_hub_download(REPO, "onnx/model.onnx")
halves = {"text": (["input_ids", "attention_mask"], "text_embeds"), "thumbnail": (["pixel_values"], "image_embeds")}
with tempfile.TemporaryDirectory() as folder:
    for name, (inputs, output) in halves.items():
        part = f"{folder}/{name}.onnx"
        onnx.utils.extract_model(both, part, inputs, [output])
        onnx.save(shrink(part), OUT / f"{name}.onnx")
for name in ("tokenizer.json", "tokenizer_config.json"):
    content = json.loads(Path(hf_hub_download(REPO, name)).read_text())
    (OUT / name).write_text(json.dumps(content, ensure_ascii=False, separators=(",", ":")))
