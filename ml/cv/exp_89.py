"""
CV experiment: can the 3-class road-photo accuracy reach ~89% (v2 is 82.5%)?

Same grayscale input and the same group-aware train / val / test split as train_cv_v2.py.
For each ImageNet backbone: frozen features, test-time augmentation (original, mirror,
and a 0.85 centre zoom of both), cached in cache/. Then on the validation set only:
  - logistic regression per backbone (C on val)
  - concatenated features of the best backbones
  - average of the per-backbone probabilities (soft-vote ensemble)
The test set is scored once, for the combination chosen on validation.

Run: python exp_89.py
"""
import json, os, sys, itertools, time
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
import numpy as np
import tensorflow as tf
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score

from train_cv import split
from exp_clean import load, black_share

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache"); os.makedirs(CACHE, exist_ok=True)
A = tf.keras.applications
BACKBONES = {
    "MobileNetV2": (A.MobileNetV2, A.mobilenet_v2.preprocess_input, 224),
    "EfficientNetB0": (A.EfficientNetB0, A.efficientnet.preprocess_input, 224),
    "ResNet50V2": (A.ResNet50V2, A.resnet_v2.preprocess_input, 224),
    "DenseNet121": (A.DenseNet121, A.densenet.preprocess_input, 224),
    "ConvNeXtTiny": (A.ConvNeXtTiny, A.convnext.preprocess_input, 224),
    "EfficientNetV2S": (A.EfficientNetV2S, A.efficientnet_v2.preprocess_input, 288),
}


def zoom(X, f=0.85):
    n = X.shape[1]; m = int(round(n * f)); o = (n - m) // 2
    return tf.image.resize(X[:, o:o + m, o:o + m, :], (n, n)).numpy()


def features(name, parts):
    path = os.path.join(CACHE, f"{name}.npz")
    if os.path.exists(path):
        z = np.load(path); return {k: z[k] for k in z.files}
    fn, prep, size = BACKBONES[name]
    base = fn(include_top=False, weights="imagenet", input_shape=(size, size, 3), pooling="avg")
    out = {}
    for k, items in parts.items():
        fs = []
        for i in range(0, len(items), 64):
            X = np.stack([load(p, size, True)[:, :, :1] for p, _ in items[i:i + 64]])      # gray 0..1
            X = np.repeat(X * 255.0, 3, axis=3)
            views = [X, X[:, :, ::-1], zoom(X), zoom(X[:, :, ::-1])]
            fs.append(np.mean([base.predict(prep(v.copy()), batch_size=32, verbose=0) for v in views], axis=0))
        out[k] = np.concatenate(fs).astype(np.float32)
    np.savez_compressed(path, **out)
    return out


def fit(Ftr, ytr, Fva, yva):
    mu, sd = Ftr.mean(0), Ftr.std(0) + 1e-6
    best = None
    for C in (0.0003, 0.001, 0.003, 0.01, 0.03, 0.1):
        clf = LogisticRegression(C=C, max_iter=5000, class_weight="balanced").fit((Ftr - mu) / sd, ytr)
        pv = clf.predict_proba((Fva - mu) / sd)
        va = accuracy_score(yva, pv.argmax(1))
        if best is None or va > best[0]: best = (va, C, clf, mu, sd, pv)
    return best


def main():
    parts = split()
    y = {k: np.array([c for _, c in v]) for k, v in parts.items()}
    clean = np.array([black_share(p) <= 0.2 for p, _ in parts["test"]])
    names = [n for n in (sys.argv[1:] or BACKBONES)]
    F, res = {}, {}
    for n in names:
        t = time.time()
        try:
            F[n] = features(n, parts)
        except Exception as e:                       # e.g. weights cannot be downloaded
            print(f"{n}: skipped ({e.__class__.__name__}: {str(e)[:80]})", flush=True); continue
        va, C, clf, mu, sd, pv = fit(F[n]["train"], y["train"], F[n]["val"], y["val"])
        res[n] = dict(va=va, C=C, clf=clf, mu=mu, sd=sd, pv=pv)
        print(f"{n:16s} val {va:.3f}  C={C}  ({time.time() - t:.0f}s)", flush=True)

    ranked = sorted(res, key=lambda n: -res[n]["va"])
    cands = []
    for n in ranked: cands.append(("single", (n,), res[n]["va"]))
    for r in (2, 3, 4):
        for combo in itertools.combinations(ranked[:5], r):
            pv = np.mean([res[n]["pv"] for n in combo], axis=0)
            cands.append(("vote", combo, accuracy_score(y["val"], pv.argmax(1))))
            Ftr = np.concatenate([F[n]["train"] for n in combo], 1); Fva = np.concatenate([F[n]["val"] for n in combo], 1)
            va = fit(Ftr, y["train"], Fva, y["val"])[0]
            cands.append(("concat", combo, va))
    cands.sort(key=lambda c: (-c[2], len(c[1])))           # best val, then the smallest model
    for c in cands[:8]: print(f"  val {c[2]:.3f}  {c[0]:6s} {'+'.join(c[1])}")

    kind, combo, va = cands[0]
    if kind == "single" or kind == "vote":
        pt = np.mean([res[n]["clf"].predict_proba((F[n]["test"] - res[n]["mu"]) / res[n]["sd"]) for n in combo], axis=0)
    else:
        Ftr = np.concatenate([F[n]["train"] for n in combo], 1); Fva = np.concatenate([F[n]["val"] for n in combo], 1)
        _, C, clf, mu, sd, _ = fit(Ftr, y["train"], Fva, y["val"])
        pt = clf.predict_proba((np.concatenate([F[n]["test"] for n in combo], 1) - mu) / sd)
    pr = pt.argmax(1); yt = y["test"]
    m = {"chosen_on_val": f"{kind}: {' + '.join(combo)}", "val_accuracy": round(va, 4),
         "test_accuracy": round(accuracy_score(yt, pr), 4), "test_problem_accuracy": round(accuracy_score(yt > 0, pr > 0), 4),
         "test_clean_accuracy": round(accuracy_score(yt[clean], pr[clean]), 4), "test_photos": int(len(yt)),
         "per_backbone_val": {n: round(res[n]["va"], 4) for n in ranked}}
    print(json.dumps(m, indent=1))
    with open(os.path.join(HERE, "results", "exp_89_metrics.json"), "w") as f: json.dump(m, f, indent=1)


if __name__ == "__main__":
    main()
