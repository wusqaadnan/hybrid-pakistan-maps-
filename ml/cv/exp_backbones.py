"""
CV experiment: which pre-trained backbone sees potholes and damage best?
Frozen ImageNet features (global average pooled, flip-averaged) + logistic regression,
same group-aware split as train_cv.py. Fast way to pick a model before fine-tuning.

Run: python exp_backbones.py
"""
import os
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
import numpy as np
import tensorflow as tf
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score
from sklearn.preprocessing import StandardScaler

from train_cv import split, arrays

A = tf.keras.applications
BACKBONES = {
    "MobileNetV2": (A.MobileNetV2, A.mobilenet_v2.preprocess_input, 224),
    "EfficientNetB0": (A.EfficientNetB0, A.efficientnet.preprocess_input, 224),
    "ResNet50V2": (A.ResNet50V2, A.resnet_v2.preprocess_input, 224),
}


def main():
    parts = split()
    data = {k: arrays(v, 224) for k, v in parts.items()}
    for name, (fn, prep, size) in BACKBONES.items():
        base = fn(include_top=False, weights="imagenet", input_shape=(size, size, 3), pooling="avg")
        feats = {}
        for k, (X, y) in data.items():
            x = prep(X * 255.0)
            f = base.predict(x, batch_size=32, verbose=0) + base.predict(x[:, :, ::-1], batch_size=32, verbose=0)
            feats[k] = (f / 2, y)
        sc = StandardScaler().fit(feats["train"][0])
        best = (0, None)
        for C in (0.01, 0.03, 0.1, 0.3, 1.0):
            clf = LogisticRegression(C=C, max_iter=3000, class_weight="balanced").fit(sc.transform(feats["train"][0]), feats["train"][1])
            va = accuracy_score(feats["val"][1], clf.predict(sc.transform(feats["val"][0])))
            if va > best[0]:
                best = (va, clf, C)
        va, clf, C = best
        te = accuracy_score(feats["test"][1], clf.predict(sc.transform(feats["test"][0])))
        print(f"{name:15s} C={C:<5} val {va:.3f}  test {te:.3f}", flush=True)


if __name__ == "__main__":
    main()
