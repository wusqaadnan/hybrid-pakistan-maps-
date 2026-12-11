"""Road photo check (computer vision) in Python with numpy.

Runs the same model as the app's js/cv.js, read from js/cv-model.js (written by
ml/cv/train_cv_v2.py): MobileNetV2 with BatchNorm folded in, int8 weights, then a
logistic-regression head. Same preprocessing: centre square crop, resize, grayscale."""
import base64
import io
import json
import time

import numpy as np
from PIL import Image

from .config import ROOT

_M = None


def model():
    global _M
    if _M is None:
        p = ROOT / "js" / "cv-model.js"
        txt = p.read_text(encoding="utf-8")
        m = json.loads(txt[txt.index("{"): txt.rindex("}") + 1])
        if "layers" not in m or not m["layers"] or "op" not in m["layers"][0]:
            raise RuntimeError("js/cv-model.js is not the MobileNetV2 export (run ml/cv/train_cv_v2.py)")
        for L in m["layers"]:
            if "q" in L:
                q = np.frombuffer(base64.b64decode(L["q"]), dtype=np.int8).astype(np.float32)
                co = len(L["scale"])
                W = (q.reshape(-1, co) * np.array(L["scale"], np.float32)).ravel()
                if L["op"] == "conv":
                    W = W.reshape(L["k"], L["k"], -1, co)
                elif L["op"] == "dw":
                    W = W.reshape(L["k"], L["k"], co)
                else:
                    W = W.reshape(-1, co)
                L["W"], L["bias"] = W, np.array(L["b"], np.float32)
        _M = m
    return _M


def ready():
    try:
        model()
        return True
    except Exception:
        return False


def _run(m, x):
    vals = {"input": x}
    out = x
    for r in m["layers"]:
        t = vals[r["in"][0]]
        if r["op"] in ("conv", "dw"):
            pt, pl, pb, pr = r["pad"]
            t = np.pad(t, ((0, 0), (pt, pb), (pl, pr), (0, 0)))
            k, s, W = r["k"], r["s"], r["W"]
            oh, ow = (t.shape[1] - k) // s + 1, (t.shape[2] - k) // s + 1
            y = np.zeros((t.shape[0], oh, ow, W.shape[-1]), np.float32)
            for ky in range(k):
                for kx in range(k):
                    patch = t[:, ky:ky + s * oh:s, kx:kx + s * ow:s, :]
                    y += patch @ W[ky, kx] if r["op"] == "conv" else patch * W[ky, kx]
            y += r["bias"]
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
            z = t @ r["W"] + r["bias"]
            z = np.exp(z - z.max(1, keepdims=True))
            out = z / z.sum(1, keepdims=True)
        vals[r["name"]] = out
    return out


def classify(data: bytes):
    m = model()
    t0 = time.perf_counter()
    im = Image.open(io.BytesIO(data))
    im.draft("RGB", (m["size"] * 2, m["size"] * 2))          # fast JPEG decode for big phone photos
    im = im.convert("L")
    w, h = im.size
    s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((m["size"], m["size"]), Image.BILINEAR)
    mul, add = m["scaleIn"]
    x = (np.asarray(im, np.float32) / 255.0 * mul + add)[None, :, :, None]
    p = (_run(m, x) + _run(m, x[:, :, ::-1])) / 2              # mirror-averaged, as in testing
    p = p[0]
    i = int(p.argmax())
    probs = {c: float(p[j]) for j, c in enumerate(m["classes"])}
    return {"label": m["classes"][i], "conf": float(p[i]), "probs": probs, "problem": 1 - probs["normal"],
            "ms": round((time.perf_counter() - t0) * 1000), "model": m.get("name")}
