# /// script
# requires-python = ">=3.11"
# dependencies = ["onnx", "onnxruntime", "numpy", "huggingface-hub"]
# ///
"""Rebuilds extension/models from MobileCLIP-S0. Run: uv run scripts/build_models.py

The text half goes from 170 MB to 31 MB: 4-bit where WebGPU supports it, 16-bit for
the rest. The image half is mostly convolutions, which 4-bit does not cover, so the
published 16-bit version is used as it is.
"""
import shutil
from pathlib import Path

import numpy as np
import onnx
from huggingface_hub import hf_hub_download
from onnx import TensorProto, helper, numpy_helper, version_converter
from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer

REPO = "Xenova/mobileclip_s0"
OUT = Path(__file__).parent.parent / "extension" / "models"

# 4-bit embedding lookups only exist from opset 21.
model = version_converter.convert_version(onnx.load(hf_hub_download(REPO, "onnx/text_model.onnx")), 21)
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

OUT.mkdir(parents=True, exist_ok=True)
onnx.save(model, OUT / "text.onnx")
shutil.copy(hf_hub_download(REPO, "onnx/vision_model_fp16.onnx"), OUT / "thumbnail.onnx")
for name in ("tokenizer.json", "tokenizer_config.json"):
    shutil.copy(hf_hub_download(REPO, name), OUT / name)
