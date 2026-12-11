"""
CV experiment 3: fine-tune MobileNetV2 (ImageNet) on grayscale road photos.
Stage 1: frozen backbone, train the head.  Stage 2: unfreeze the top blocks, small LR.
Prints test accuracy on the full test split and on the cleaned one (no cutout photos).

Run: python exp_finetune.py [size]      (default 160)
"""
import os
import sys
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
import numpy as np
import tensorflow as tf
from sklearn.metrics import accuracy_score, confusion_matrix
from sklearn.utils.class_weight import compute_class_weight

from train_cv import split, SEED
from exp_clean import load, black_share

SIZE = int(sys.argv[1]) if len(sys.argv) > 1 else 160
tf.keras.utils.set_random_seed(SEED)


def arrays(items):
    return np.stack([load(p, SIZE, True) for p, _ in items]), np.array([c for _, c in items])


def build():
    base = tf.keras.applications.MobileNetV2(input_shape=(SIZE, SIZE, 3), include_top=False, weights="imagenet")
    inp = tf.keras.layers.Input((SIZE, SIZE, 3))
    x = tf.keras.Sequential([
        tf.keras.layers.RandomFlip("horizontal"),
        tf.keras.layers.RandomRotation(0.08),
        tf.keras.layers.RandomZoom((-0.2, 0.1)),
        tf.keras.layers.RandomContrast(0.25),
        tf.keras.layers.RandomBrightness(0.2, value_range=(0, 1)),
    ])(inp)
    x = tf.keras.layers.Rescaling(2.0, offset=-1.0)(x)
    x = base(x, training=False)            # BatchNorm stays in inference mode while fine-tuning
    x = tf.keras.layers.GlobalAveragePooling2D()(x)
    x = tf.keras.layers.Dropout(0.3)(x)
    out = tf.keras.layers.Dense(3, activation="softmax")(x)
    return tf.keras.Model(inp, out), base


def main():
    parts = split()
    Xtr, ytr = arrays(parts["train"]); Xva, yva = arrays(parts["val"]); Xte, yte = arrays(parts["test"])
    clean = np.array([black_share(p) <= 0.2 for p, _ in parts["test"]])
    cw = dict(enumerate(compute_class_weight("balanced", classes=np.arange(3), y=ytr)))
    model, base = build()
    loss = tf.keras.losses.SparseCategoricalCrossentropy()
    es = lambda p: tf.keras.callbacks.EarlyStopping(monitor="val_accuracy", patience=p, restore_best_weights=True, mode="max")

    base.trainable = False
    model.compile(tf.keras.optimizers.Adam(1e-3), loss, metrics=["accuracy"])
    model.fit(Xtr, ytr, validation_data=(Xva, yva), epochs=12, batch_size=32, class_weight=cw, verbose=2, callbacks=[es(4)])

    base.trainable = True
    for L in base.layers[:-int(sys.argv[2]) if len(sys.argv) > 2 else -60]:
        L.trainable = False
    model.compile(tf.keras.optimizers.Adam(3e-5), loss, metrics=["accuracy"])
    model.fit(Xtr, ytr, validation_data=(Xva, yva), epochs=30, batch_size=32, class_weight=cw, verbose=2,
              callbacks=[es(8), tf.keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.5, patience=3, min_lr=1e-6)])

    p = (model.predict(Xte, verbose=0) + model.predict(Xte[:, :, ::-1], verbose=0)) / 2
    pr = p.argmax(1)
    print(f"\nSIZE {SIZE}  val {accuracy_score(yva, model.predict(Xva, verbose=0).argmax(1)):.3f}")
    print(f"TEST all     {accuracy_score(yte, pr):.3f}  (n={len(yte)})\n{confusion_matrix(yte, pr)}")
    print(f"TEST clean   {accuracy_score(yte[clean], pr[clean]):.3f}  (n={clean.sum()})\n{confusion_matrix(yte[clean], pr[clean])}")
    bin_true, bin_pred = yte > 0, pr > 0
    print(f"TEST normal-vs-problem  {accuracy_score(bin_true, bin_pred):.3f}")
    model.save(f"results/exp_mnv2_{SIZE}.keras")


if __name__ == "__main__":
    main()
