"""
CV v2: road photo classifier that goes into the app (replaces RoadNet, 73%).

What changed and why (see README):
  1. Grayscale everywhere. In the downloaded data almost all pothole/damaged photos are
     grayscale and the normal ones are colour, so a colour model can learn "colour = normal"
     instead of looking at the road.
  2. MobileNetV2 pre-trained on ImageNet (1.4 million photos) as a frozen feature extractor:
     1280 numbers per photo, mirror-averaged.
  3. A logistic-regression head (scikit-learn) on those features; C picked on validation.
     Fine-tuning the whole network was tried and overfit (70% test), see exp_finetune.py.

Outputs: results/cv2_metrics.json, results/cv2_confusion.png, js/cv-model.js (int8 weights)

Run: python train_cv_v2.py [size]   (default 224)
"""
import json
import os
import sys
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

import matplotlib
matplotlib.use("Agg")
import numpy as np
import tensorflow as tf
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score

from train_cv import CLASSES, RES, JS_OUT, split, plot_cm
from exp_clean import load, black_share
from export_cv import graph, numpy_run, write_js

SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 224


def main():
    parts = split()
    data = {}
    for k, items in parts.items():
        X = np.stack([load(p, SIZE, True)[:, :, :1] for p, _ in items]) * 2.0 - 1.0   # 1 channel, -1..1
        data[k] = (X, np.array([c for _, c in items]))
    clean = np.array([black_share(p) <= 0.2 for p, _ in parts["test"]])

    base = tf.keras.applications.MobileNetV2(input_shape=(SIZE, SIZE, 3), include_top=False, weights="imagenet", pooling="avg")
    feat = lambda X: base.predict(np.repeat(X, 3, axis=3), batch_size=32, verbose=0)
    F = {k: ((feat(X) + feat(X[:, :, ::-1])) / 2, y) for k, (X, y) in data.items()}

    mu, sd = F["train"][0].mean(0), F["train"][0].std(0) + 1e-6
    z = lambda f: (f - mu) / sd
    best = None
    for C in (0.001, 0.003, 0.01, 0.03, 0.1):
        clf = LogisticRegression(C=C, max_iter=5000, class_weight="balanced").fit(z(F["train"][0]), F["train"][1])
        va = accuracy_score(F["val"][1], clf.predict(z(F["val"][0])))
        print(f"C={C}: val {va:.3f}", flush=True)
        if best is None or va > best[0]:
            best = (va, C, clf)
    va, C, clf = best

    # Keras model = backbone + dense head with the standardisation folded in
    W = clf.coef_.T / sd[:, None]
    b = clf.intercept_ - (mu / sd) @ clf.coef_.T
    inp = tf.keras.layers.Input((SIZE, SIZE, 3))
    out = tf.keras.layers.Dense(3, activation="softmax")(base(inp))
    model = tf.keras.Model(inp, out)
    model.layers[-1].set_weights([W.astype(np.float32), b.astype(np.float32)])

    ops = graph(model, base.name)
    Xte, yte = data["test"]
    run = lambda X: np.concatenate([numpy_run(ops, X[i:i + 16]) for i in range(0, len(X), 16)])
    p = (run(Xte) + run(Xte[:, :, ::-1])) / 2                    # exported int8 model, as the app runs it
    p_keras = (model.predict(np.repeat(Xte, 3, 3), verbose=0) + model.predict(np.repeat(Xte[:, :, ::-1], 3, 3), verbose=0)) / 2
    pr = p.argmax(1)

    m = {
        "model": f"MobileNetV2 (ImageNet, frozen) + logistic regression, grayscale {SIZE}x{SIZE}",
        "C": C, "val_accuracy": round(va, 4),
        "accuracy": round(accuracy_score(yte, pr), 4),
        "macro_f1": round(f1_score(yte, pr, average="macro"), 4),
        "keras_accuracy": round(accuracy_score(yte, p_keras.argmax(1)), 4),
        "problem_accuracy": round(accuracy_score(yte > 0, pr > 0), 4),
        "clean_accuracy": round(accuracy_score(yte[clean], pr[clean]), 4),
        "clean_problem_accuracy": round(accuracy_score(yte[clean] > 0, pr[clean] > 0), 4),
        "test_photos": int(len(yte)), "clean_test_photos": int(clean.sum()),
        "confusion_matrix": confusion_matrix(yte, pr).tolist(),
        "per_class": classification_report(yte, pr, target_names=CLASSES, output_dict=True, zero_division=0),
        "max_diff_int8_vs_keras": float(np.abs(p - p_keras).max()),
    }
    print(json.dumps({k: v for k, v in m.items() if k != "per_class"}, indent=1))
    (RES / "cv2_metrics.json").write_text(json.dumps(m, indent=1))
    plot_cm(np.array(m["confusion_matrix"]), f"MobileNetV2 + head (grayscale): test set", RES / "cv2_confusion.png")

    i0 = 0
    chk = numpy_run(ops, Xte[i0:i0 + 1])[0]
    app_m = {k: m[k] for k in ("accuracy", "macro_f1", "problem_accuracy", "clean_accuracy", "test_photos")}
    kb = write_js(ops, JS_OUT, name="MobileNetV2 + logistic regression", classes=CLASSES, size=SIZE,
                  metrics=app_m, check_x=Xte[i0], check_p=chk)
    print(f"Exported {JS_OUT} ({kb // 1024} KB)")


if __name__ == "__main__":
    main()
