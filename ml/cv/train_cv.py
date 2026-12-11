"""
CV step 2: train a Convolutional Neural Network (CNN) that looks at a road photo
and says: normal road, pothole, or damaged road.

Two models are trained on the same split:
  1. RoadNet: a small CNN built from scratch (3 conv blocks). Small enough to run
     in the browser with plain JavaScript, so this one goes into the app.
  2. MobileNetV2 transfer learning (ImageNet weights, new head). Usually more
     accurate, but too big for our no-library browser code: used for comparison.

Photos of the same scene (the source sets contain augmented copies) are kept in
the same split, so test photos are never near-copies of training photos.

Run (after download_cv_data.py):  python train_cv.py
                                  python train_cv.py --no-transfer   (skip MobileNetV2)
"""
import json
import os
import random
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import tensorflow as tf
from PIL import Image
from sklearn.metrics import classification_report, confusion_matrix

HERE = Path(__file__).resolve().parent
RAW = HERE / "data" / "raw"
RES = HERE / "results"
JS_OUT = HERE.parent.parent / "js" / "cv-model.js"
CLASSES = ["normal", "pothole", "damaged"]
SIZE = 64            # RoadNet input: 64 x 64 RGB
TL_SIZE = 96         # MobileNetV2 input
SEED = 42


def load(path, size):
    """Centre-crop to a square, resize, scale to 0..1. js/cv.js does the same with a canvas."""
    im = Image.open(path).convert("RGB")
    w, h = im.size
    s = min(w, h)
    im = im.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s)).resize((size, size), Image.BILINEAR)
    return np.asarray(im, dtype="float32") / 255.0


def group_of(name):
    """Same scene -> same group: strip Roboflow suffixes and the _A1.._A4 view tags."""
    g = re.sub(r"_(jpg|jpeg|png)\.rf\..*$", "", name, flags=re.I)
    g = re.sub(r"_A\d$", "", g)
    return g


def split():
    rng = random.Random(SEED)
    parts = {"train": [], "val": [], "test": []}
    for ci, c in enumerate(CLASSES):
        groups = defaultdict(list)
        for p in sorted((RAW / c).iterdir()):
            if p.suffix.lower() in (".jpg", ".jpeg", ".png") and p.stat().st_size > 0:
                groups[group_of(p.name)].append(p)
        keys = sorted(groups)
        rng.shuffle(keys)
        n = len(keys)
        cut1, cut2 = int(n * 0.70), int(n * 0.85)
        for k in keys[:cut1]:
            parts["train"] += [(p, ci) for p in groups[k]]
        for k in keys[cut1:cut2]:
            parts["val"] += [(p, ci) for p in groups[k]]
        for k in keys[cut2:]:
            parts["test"] += [(p, ci) for p in groups[k]]
    return parts


def arrays(items, size):
    X = np.stack([load(p, size) for p, _ in items])
    y = np.array([c for _, c in items])
    return X, y


def augmenter():
    return tf.keras.Sequential([
        tf.keras.layers.RandomFlip("horizontal"),
        tf.keras.layers.RandomRotation(0.06),
        tf.keras.layers.RandomZoom(0.15),
        tf.keras.layers.RandomContrast(0.2),
        tf.keras.layers.RandomBrightness(0.15, value_range=(0, 1)),
    ], name="augment")


def roadnet():
    """The small CNN that runs in the browser. Only these layer kinds: js/cv.js implements them."""
    return tf.keras.Sequential([
        tf.keras.layers.Input((SIZE, SIZE, 3)),
        tf.keras.layers.Conv2D(16, 3, padding="same", activation="relu"),
        tf.keras.layers.MaxPooling2D(2),
        tf.keras.layers.Conv2D(32, 3, padding="same", activation="relu"),
        tf.keras.layers.MaxPooling2D(2),
        tf.keras.layers.Conv2D(64, 3, padding="same", activation="relu"),
        tf.keras.layers.MaxPooling2D(2),
        tf.keras.layers.Conv2D(64, 3, padding="same", activation="relu"),
        tf.keras.layers.GlobalAveragePooling2D(),
        tf.keras.layers.Dropout(0.3),
        tf.keras.layers.Dense(64, activation="relu"),
        tf.keras.layers.Dense(len(CLASSES), activation="softmax"),
    ], name="roadnet")


def class_weights(y):
    c = Counter(y.tolist())
    return {k: len(y) / (len(c) * v) for k, v in c.items()}


def report(name, y, p, out):
    pred = p.argmax(1)
    acc = float((pred == y).mean())
    rep = classification_report(y, pred, target_names=CLASSES, output_dict=True, zero_division=0)
    cm = confusion_matrix(y, pred, labels=range(len(CLASSES)))
    out[name] = {
        "accuracy": round(acc, 4),
        "macro_f1": round(rep["macro avg"]["f1-score"], 4),
        "per_class": {c: {k: round(rep[c][k], 4) for k in ("precision", "recall", "f1-score", "support")} for c in CLASSES},
        "confusion_matrix": cm.tolist(),
    }
    print(f"\n{name}: accuracy {acc:.3f}, macro F1 {rep['macro avg']['f1-score']:.3f}")
    print(classification_report(y, pred, target_names=CLASSES, zero_division=0))
    return cm


def plot_cm(cm, title, path):
    fig, ax = plt.subplots(figsize=(5.2, 4.6))
    ax.imshow(cm, cmap="Reds")
    ax.set(xticks=range(len(CLASSES)), yticks=range(len(CLASSES)), xticklabels=CLASSES, yticklabels=CLASSES,
           xlabel="Predicted", ylabel="Actual", title=title)
    for i in range(len(CLASSES)):
        for j in range(len(CLASSES)):
            ax.text(j, i, cm[i, j], ha="center", va="center", color="#161514" if cm[i, j] < cm.max() / 2 else "#ebeceb", fontsize=13)
    fig.tight_layout(); fig.savefig(path, dpi=130); plt.close(fig)


def export(model, metrics, Xs, ps):
    layers = []
    for L in model.layers:
        if isinstance(L, tf.keras.layers.Conv2D):
            k, b = L.get_weights()
            layers.append({"type": "conv", "k": int(k.shape[0]), "in": int(k.shape[2]), "out": int(k.shape[3]),
                           "w": np.round(k.ravel(), 5).tolist(), "b": np.round(b, 5).tolist(), "act": L.get_config()["activation"]})
        elif isinstance(L, tf.keras.layers.MaxPooling2D):
            layers.append({"type": "pool", "size": 2})
        elif isinstance(L, tf.keras.layers.GlobalAveragePooling2D):
            layers.append({"type": "gap"})
        elif isinstance(L, tf.keras.layers.Dense):
            k, b = L.get_weights()
            layers.append({"type": "dense", "in": int(k.shape[0]), "out": int(k.shape[1]),
                           "w": np.round(k.ravel(), 5).tolist(), "b": np.round(b, 5).tolist(), "act": L.get_config()["activation"]})
    bundle = {
        "classes": CLASSES, "size": SIZE, "layers": layers, "metrics": metrics,
        # one test photo and Keras's answer, so the JavaScript version can be checked
        "check": {"x": np.round(Xs[0].ravel(), 4).tolist(), "p": np.round(ps[0], 5).tolist()},
    }
    out = RES / "roadnet-model.js"          # v1 baseline only: the app now uses train_cv_v2.py's export
    out.write_text("/* Generated by ml/cv/train_cv.py (RoadNet baseline). Do not edit by hand. */\nwindow.ROAD_CV_MODEL = "
                      + json.dumps(bundle, separators=(",", ":")) + ";\n", encoding="utf-8")
    print("Exported RoadNet baseline:", out, f"({out.stat().st_size // 1024} KB)")


def main():
    tf.keras.utils.set_random_seed(SEED)
    RES.mkdir(exist_ok=True)
    parts = split()
    for k, v in parts.items():
        print(k, len(v), dict(Counter(CLASSES[c] for _, c in v)))
    Xtr, ytr = arrays(parts["train"], SIZE)
    Xva, yva = arrays(parts["val"], SIZE)
    Xte, yte = arrays(parts["test"], SIZE)
    cw = class_weights(ytr)
    metrics = {"split": {k: dict(Counter(CLASSES[c] for _, c in v)) for k, v in parts.items()}}

    # ---- RoadNet (from scratch) ----
    net = roadnet()
    model = tf.keras.Sequential([tf.keras.layers.Input((SIZE, SIZE, 3)), augmenter(), net])
    model.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="sparse_categorical_crossentropy", metrics=["accuracy"])
    net.summary()
    hist = model.fit(Xtr, ytr, validation_data=(Xva, yva), epochs=120, batch_size=32, class_weight=cw, verbose=2,
                     callbacks=[tf.keras.callbacks.ReduceLROnPlateau(factor=0.5, patience=6, min_lr=1e-5),
                                tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=16, restore_best_weights=True)])
    pte = net.predict(Xte, verbose=0)
    cm = report("RoadNet CNN (in the app)", yte, pte, metrics)
    metrics["RoadNet CNN (in the app)"]["epochs"] = len(hist.history["loss"])
    metrics["RoadNet CNN (in the app)"]["params"] = int(net.count_params())
    plot_cm(cm, "RoadNet CNN: test set", RES / "cv_confusion_roadnet.png")
    net.save(RES / "roadnet.keras")

    fig, ax = plt.subplots(1, 2, figsize=(10, 4))
    ax[0].plot(hist.history["loss"], color="#161514", label="training"); ax[0].plot(hist.history["val_loss"], color="#b3121f", label="validation")
    ax[0].set(title="Loss", xlabel="Epoch"); ax[0].legend()
    ax[1].plot(hist.history["accuracy"], color="#161514", label="training"); ax[1].plot(hist.history["val_accuracy"], color="#b3121f", label="validation")
    ax[1].set(title="Accuracy", xlabel="Epoch"); ax[1].legend()
    fig.suptitle("RoadNet CNN: learning curves"); fig.tight_layout(); fig.savefig(RES / "cv_learning_curves.png", dpi=130); plt.close(fig)

    # sample predictions
    idx = np.random.default_rng(SEED).choice(len(yte), size=min(12, len(yte)), replace=False)
    fig, axs = plt.subplots(3, 4, figsize=(10, 8))
    for a, i in zip(axs.ravel(), idx):
        a.imshow(Xte[i]); a.axis("off")
        ok = pte[i].argmax() == yte[i]
        a.set_title(f"{CLASSES[pte[i].argmax()]} {pte[i].max():.0%}\n(actual: {CLASSES[yte[i]]})", fontsize=9, color="#161514" if ok else "#b3121f")
    fig.suptitle("RoadNet on test photos (red = wrong)"); fig.tight_layout(); fig.savefig(RES / "cv_samples.png", dpi=110); plt.close(fig)

    # ---- MobileNetV2 transfer learning (comparison) ----
    if "--no-transfer" not in sys.argv:
        Xtr2, _ = arrays(parts["train"], TL_SIZE)
        Xva2, _ = arrays(parts["val"], TL_SIZE)
        Xte2, _ = arrays(parts["test"], TL_SIZE)
        base = tf.keras.applications.MobileNetV2(input_shape=(TL_SIZE, TL_SIZE, 3), include_top=False, weights="imagenet")
        base.trainable = False
        inp = tf.keras.layers.Input((TL_SIZE, TL_SIZE, 3))
        x = augmenter()(inp)
        x = tf.keras.layers.Rescaling(2.0, offset=-1.0)(x)          # MobileNetV2 expects -1..1
        x = base(x, training=False)
        x = tf.keras.layers.GlobalAveragePooling2D()(x)
        x = tf.keras.layers.Dropout(0.3)(x)
        out = tf.keras.layers.Dense(len(CLASSES), activation="softmax")(x)
        tl = tf.keras.Model(inp, out)
        tl.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="sparse_categorical_crossentropy", metrics=["accuracy"])
        tl.fit(Xtr2, ytr, validation_data=(Xva2, yva), epochs=30, batch_size=32, class_weight=cw, verbose=2,
               callbacks=[tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=6, restore_best_weights=True)])
        cm2 = report("MobileNetV2 transfer (comparison)", yte, tl.predict(Xte2, verbose=0), metrics)
        metrics["MobileNetV2 transfer (comparison)"]["params"] = int(tl.count_params())
        plot_cm(cm2, "MobileNetV2 transfer: test set", RES / "cv_confusion_mobilenet.png")

    (RES / "cv_metrics.json").write_text(json.dumps(metrics, indent=1))
    app_metrics = {k: {"accuracy": v["accuracy"], "macro_f1": v["macro_f1"]} for k, v in metrics.items() if isinstance(v, dict) and "accuracy" in v}
    app_metrics["test_photos"] = int(len(yte))
    export(net, app_metrics, Xte, pte)


if __name__ == "__main__":
    main()
