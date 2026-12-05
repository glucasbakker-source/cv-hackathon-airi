"""Read the inference image size from a YOLO ONNX model."""

import ast

from onnx import load
from onnx.onnx_cpp2py_export.checker import ValidationError

DEFAULT_IMGSZ = 640


def onnx_imgsz(path):
    try:
        model = load(path, load_external_data=False)
    except (OSError, ValueError, ValidationError):
        return DEFAULT_IMGSZ

    metadata = {item.key: item.value for item in model.metadata_props}
    fixed = ()
    if model.graph.input:
        dimensions = model.graph.input[0].type.tensor_type.shape.dim
        if len(dimensions) == 4 and all(dim.dim_value > 0 for dim in dimensions[-2:]):
            fixed = tuple(dim.dim_value for dim in dimensions[-2:])
    try:
        size = ast.literal_eval(metadata.get("imgsz", "None"))
    except (SyntaxError, ValueError):
        size = None
    if type(size) is int and size > 0:
        size = (size, size)
    if isinstance(size, (list, tuple)) and len(size) == 2 and all(type(n) is int and n > 0 for n in size):
        fixed = fixed or tuple(size)
    if not fixed:
        return DEFAULT_IMGSZ
    height, width = fixed
    return height if height == width else fixed
