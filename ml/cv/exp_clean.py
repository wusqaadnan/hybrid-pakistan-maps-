"""
CV experiment 2: does cleaning the data help?
  - grayscale everywhere (pothole/damaged photos are grayscale, normal ones are colour:
    a colour shortcut the model must not learn)
  - drop photos whose surface is mostly black cutout squares (Roboflow augmentation)
Frozen MobileNetV2 features + logistic regression, same group-aware split.
"""
import os
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
import numpy as np
import tensorflow as tf
from PIL import Image
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix
from sklearn.preprocessing import StandardScaler

from train_cv import split

A = tf.keras.applications


def load(p, size, gray):
    im = Image.open(p).convert("L" if gray else "RGB").convert("RGB")
    w, h = im.size; s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((size, size), Image.BILINEAR)
    return np.asarray(im, np.float32) / 255.0


def black_share(p):
    a = np.asarray(Image.open(p).convert("L").resize((64, 64)), np.float32) / 255
    return (a < 0.04).mean()


def run(parts, gray, clean, base, size=224):
    feats = {}
    for k, items in parts.items():
        if clean:
            items = [(p, c) for p, c in items if black_share(p) <= 0.2]
        X = np.stack([load(p, size, gray) for p, _ in items]); y = np.array([c for _, c in items])
        x = A.mobilenet_v2.preprocess_input(X * 255.0)
        f = (base.predict(x, batch_size=32, verbose=0) + base.predict(x[:, :, ::-1], batch_size=32, verbose=0)) / 2
        feats[k] = (f, y)
    sc = StandardScaler().fit(feats["train"][0])
    best = None
    for C in (0.003, 0.01, 0.03, 0.1):
        clf = LogisticRegression(C=C, max_iter=3000, class_weight="balanced").fit(sc.transform(feats["train"][0]), feats["train"][1])
        va = accuracy_score(feats["val"][1], clf.predict(sc.transform(feats["val"][0])))
        if best is None or va > best[0]:
            best = (va, clf)
    va, clf = best
    pr = clf.predict(sc.transform(feats["test"][0]))
    te = accuracy_score(feats["test"][1], pr)
    print(f"gray={gray} clean={clean}  n_test={len(pr)}  val {va:.3f}  test {te:.3f}\n{confusion_matrix(feats['test'][1], pr)}", flush=True)


if __name__ == "__main__":
    parts = split()
    base = A.MobileNetV2(include_top=False, weights="imagenet", input_shape=(224, 224, 3), pooling="avg")
    for gray, clean in [(True, False), (True, True)]:
        run(parts, gray, clean, base)
