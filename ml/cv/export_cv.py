"""
Export a fine-tuned MobileNetV2 road classifier to js/cv-model.js for js/cv.js.

  - BatchNorm is folded into the conv before it; ReLU6 becomes that conv's activation
  - ZeroPadding2D is folded into the next conv's padding
  - the input is grayscale copied to 3 channels, so the first conv's 3 input channels are
    summed into 1 (same result, 3x less work)
  - conv / dense weights: int8, one scale per output channel

numpy_run() runs the exported graph in numpy, so the exported (quantised) model can be
tested on the whole test set without a browser.
"""
import base64
import json
import math

import numpy as np
import tensorflow as tf


def _same_pad(n, k, s):
    out = math.ceil(n / s)
    total = max((out - 1) * s + k - n, 0)
    return total // 2, total - total // 2


def _quant(w):
    """Symmetric int8 per output channel (last axis)."""
    co = w.shape[-1]
    m = np.abs(w.reshape(-1, co)).max(0)
    scale = np.where(m > 0, m / 127.0, 1.0).astype(np.float32)
    q = np.clip(np.round(w / scale), -127, 127).astype(np.int8)
    return q, scale


def graph(model, base_name):
    """Walk backbone + head of the Keras model into a list of ops."""
    base = model.get_layer(base_name)
    alias, ops, recs = {}, [], {}

    def src(t):
        return alias[t._keras_history[0].name]

    for L in base.layers:
        kind = type(L).__name__
        if kind == "InputLayer":
            alias[L.name] = "input"
            continue
        ins = L.input if isinstance(L.input, list) else [L.input]
        if kind in ("Conv2D", "DepthwiseConv2D"):
            prev = ins[0]._keras_history[0]
            pad = [0, 0, 0, 0]
            if type(prev).__name__ == "ZeroPadding2D":
                (pt, pb), (pl, pr) = prev.padding
                pad = [pt, pl, pb, pr]
                in_name = alias[prev.input._keras_history[0].name]
                h, w = prev.input.shape[1], prev.input.shape[2]
            else:
                in_name = src(ins[0])
                h, w = ins[0].shape[1], ins[0].shape[2]
            k, s = L.kernel_size[0], L.strides[0]
            if L.padding == "same":
                pt, pb = _same_pad(h, k, s); pl, pr = _same_pad(w, k, s)
                pad = [pt, pl, pb, pr]
            W = getattr(L, "depthwise_kernel", L.kernel).numpy() if kind == "DepthwiseConv2D" else L.kernel.numpy()
            if kind == "DepthwiseConv2D":
                W = W[:, :, :, 0]                                   # (k, k, c)
            b = L.bias.numpy() if L.use_bias else np.zeros(W.shape[-1], np.float32)
            rec = {"op": "dw" if kind == "DepthwiseConv2D" else "conv", "name": L.name, "in": [in_name],
                   "k": k, "s": s, "pad": pad, "W": W.astype(np.float32), "b": b.astype(np.float32), "act": "none"}
            ops.append(rec); recs[L.name] = rec; alias[L.name] = L.name
        elif kind == "BatchNormalization":
            rec = recs[src(ins[0])]
            g = L.gamma.numpy() if L.scale else 1.0
            beta = L.beta.numpy() if L.center else 0.0
            sc = g / np.sqrt(L.moving_variance.numpy() + L.epsilon)
            rec["W"] = rec["W"] * sc                                 # scales the last (output) axis
            rec["b"] = (rec["b"] - L.moving_mean.numpy()) * sc + beta
            alias[L.name] = rec["name"]
        elif kind == "ReLU":
            rec = recs[src(ins[0])]
            rec["act"] = "relu6" if L.max_value == 6 else "relu"
            alias[L.name] = rec["name"]
        elif kind == "Add":
            ops.append({"op": "add", "name": L.name, "in": [src(ins[0]), src(ins[1])]})
            alias[L.name] = L.name
        elif kind == "ZeroPadding2D":
            continue                                                 # folded into the next conv
        elif kind == "GlobalAveragePooling2D":
            alias[L.name] = src(ins[0])                              # added once below
            continue
        else:
            raise ValueError(f"unsupported layer {kind} {L.name}")
    last = alias[base.layers[-1].name]
    if type(base.layers[-1]).__name__ == "GlobalAveragePooling2D":
        last = alias[base.layers[-1].input._keras_history[0].name]
    ops.append({"op": "gap", "name": "gap", "in": [last]})
    dense = [L for L in model.layers if isinstance(L, tf.keras.layers.Dense)][-1]
    ops.append({"op": "dense", "name": "dense", "in": ["gap"], "W": dense.kernel.numpy(), "b": dense.bias.numpy(), "act": "softmax"})
    # grayscale input: sum the first conv over its 3 identical input channels
    first = ops[0]
    first["W"] = first["W"].sum(axis=2, keepdims=True)
    for r in ops:
        if "W" in r:
            r["q"], r["scale"] = _quant(r["W"])
    return ops


def numpy_run(ops, x):
    """x: (n, size, size, 1) already scaled. Same maths as js/cv.js, with de-quantised weights."""
    vals = {"input": x}
    out = x
    for r in ops:
        t = vals[r["in"][0]]
        if r["op"] in ("conv", "dw"):
            W = r["q"].astype(np.float32) * r["scale"]
            pt, pl, pb, pr = r["pad"]
            t = np.pad(t, ((0, 0), (pt, pb), (pl, pr), (0, 0)))
            k, s = r["k"], r["s"]
            oh = (t.shape[1] - k) // s + 1; ow = (t.shape[2] - k) // s + 1
            if r["op"] == "conv":
                y = np.zeros((t.shape[0], oh, ow, W.shape[-1]), np.float32)
                for ky in range(k):
                    for kx in range(k):
                        patch = t[:, ky:ky + s * oh:s, kx:kx + s * ow:s, :]
                        y += patch @ W[ky, kx]
            else:
                y = np.zeros((t.shape[0], oh, ow, W.shape[-1]), np.float32)
                for ky in range(k):
                    for kx in range(k):
                        y += t[:, ky:ky + s * oh:s, kx:kx + s * ow:s, :] * W[ky, kx]
            y += r["b"]
            if r["act"] == "relu6":
                y = np.clip(y, 0, 6)
            elif r["act"] == "relu":
                y = np.maximum(y, 0)
            out = y
        elif r["op"] == "add":
            out = t + vals[r["in"][1]]
        elif r["op"] == "gap":
            out = t.mean(axis=(1, 2))
        elif r["op"] == "dense":
            W = r["q"].astype(np.float32) * r["scale"]
            z = t @ W + r["b"]
            z = np.exp(z - z.max(1, keepdims=True))
            out = z / z.sum(1, keepdims=True)
        vals[r["name"]] = out
    return out


def write_js(ops, path, *, name, classes, size, metrics, check_x, check_p):
    layers = []
    for r in ops:
        L = {k: v for k, v in r.items() if k not in ("W", "q", "scale", "b")}
        if "q" in r:
            L["q"] = base64.b64encode(r["q"].tobytes()).decode()
            L["scale"] = [float(f"{v:.6g}") for v in r["scale"]]
            L["b"] = [float(f"{v:.6g}") for v in r["b"]]
        layers.append(L)
    model = {"name": name, "classes": classes, "size": size, "channels": 1, "scaleIn": [2.0, -1.0],
             "layers": layers, "metrics": metrics,
             "check": {"x": [round(float(v), 4) for v in check_x.ravel()], "p": [round(float(v), 6) for v in check_p]}}
    path.write_text("/* Generated by ml/cv/train_cv.py: MobileNetV2 road classifier (int8 weights). Do not edit. */\n"
                    "window.ROAD_CV_MODEL = " + json.dumps(model, separators=(",", ":")) + ";\n")
    return path.stat().st_size
