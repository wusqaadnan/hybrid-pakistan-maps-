# Computer Vision: road photo classifier (normal / pothole / damaged)

A CNN looks at one photo of a road surface and says whether it is a **normal road**,
has a **pothole**, or is **damaged** (cracked, broken). In the app, a damaged-road photo
can be saved as a road report at your location: it then shows on the map and in
"Road conditions" on any route that passes within 150 m, **offline too**.

## Pipeline

| Step | File | What it does |
|---|---|---|
| 1 | `download_cv_data.py` | Downloads ~1,660 labelled road photos from Hugging Face into `data/raw/<class>/` |
| 2 | `train_cv.py` | Group-aware 70/15/15 split, trains RoadNet (CNN from scratch) and MobileNetV2 (transfer learning, for comparison), writes charts + metrics, exports RoadNet to `js/cv-model.js` |
| 3 | `js/cv.js` | Runs the CNN in the browser with plain JavaScript (convolution, max-pool, dense): no library, no server |

## Dataset

| Class | Photos | Source |
|---|---|---|
| normal | 191 | [taroii/pothole-detection](https://huggingface.co/datasets/taroii/pothole-detection), "no pothole" folder |
| pothole | 789 | 700 random from [Programmer-RD-AI/road-issues-detection-dataset](https://huggingface.co/datasets/Programmer-RD-AI/road-issues-detection-dataset) ("Pothole Issues") + taroii "pothole" |
| damaged | 677 | Programmer-RD-AI, all of "Damaged Road issues" |

Licences: Programmer-RD-AI is CC0 1.0. The taroii dataset card does not state a licence,
so check it before you publish anything built from those photos.

The source sets contain several augmented copies of the same scene. Copies of one scene
are always kept in the same split (train, val or test), so the test score is not inflated
by near-duplicates. Split: train 1,114 · val 269 · test 274.

## Model: RoadNet

```
64x64x3 photo
 -> Conv 3x3, 16, ReLU -> MaxPool 2
 -> Conv 3x3, 32, ReLU -> MaxPool 2
 -> Conv 3x3, 64, ReLU -> MaxPool 2
 -> Conv 3x3, 64, ReLU -> GlobalAveragePooling
 -> Dropout 0.3 -> Dense 64, ReLU -> Dense 3, softmax
64,867 parameters
```

Training: Adam (1e-3), sparse categorical cross-entropy, batch 32, class weights
(normal photos are fewer), data augmentation (flip, rotate, zoom, contrast, brightness),
ReduceLROnPlateau + EarlyStopping (best weights restored). Stopped after 109 epochs.

## Results (test set, 274 photos never seen in training)

| Model | Accuracy | Macro F1 | Params | In the app |
|---|---|---|---|---|
| RoadNet CNN (from scratch) | **73.4%** | 0.719 | 65 K | yes |
| MobileNetV2 transfer learning | 78.8% | 0.789 | 2.26 M | no (comparison) |

RoadNet per class: normal recall 86%, pothole recall 73%, damaged precision 89%.
Most mistakes are pothole vs damaged (37 damaged photos called pothole): the two classes
overlap, since a broken road often has holes. Normal vs damaged is almost never confused.

The JavaScript port gives the same answer as Keras (max difference 0.0000015 on the check
photo stored in `cv-model.js`). One photo takes about 60–150 ms on a laptop.

Charts in `results/`: `cv_samples.png`, `cv_learning_curves.png`,
`cv_confusion_roadnet.png`, `cv_confusion_mobilenet.png`; numbers in `cv_metrics.json`.

## Run it again

```
pip install -r ../requirements.txt
python download_cv_data.py         # ~10-15 min
python train_cv.py                 # ~10 min on CPU; --no-transfer skips MobileNetV2
```

## Limits

- 73% means roughly 1 photo in 4 is wrong. The app only offers to report when the model is
  at least 60% sure and the result is pothole or damaged, and the user decides.
- Trained on photos from other countries; Pakistani roads (dust, patched asphalt, kacha roads)
  may look different. More local photos would help the most.
- Reports are stored only on this device (localStorage, 30 days); they are not shared with
  other users.

## v2: the model now in the app (`train_cv_v2.py`)

RoadNet (73%) had learned a shortcut: in the downloaded data almost all pothole and damaged
photos are **grayscale** and the normal ones are **colour**; many damaged photos also carry
black cutout squares from Roboflow augmentation. v2 fixes the first and measures the second:

1. Every photo is turned to grayscale (in training, on the server and in the app).
2. MobileNetV2 pre-trained on ImageNet, frozen, gives 1,280 numbers per photo (224×224, mirror-averaged).
3. Logistic regression (scikit-learn, class-balanced, C picked on validation) on those numbers.
4. Exported by `export_cv.py`: BatchNorm folded into the convolutions, int8 weights (3.6 MB),
   checked in numpy on the whole test set (int8 export 82.5% vs Keras 82.1%).

| 274 test photos | RoadNet v1 | **v2** |
|---|---|---|
| Damaged or not (normal vs pothole/damaged) | 90.9% | **96.0%** |
| Exact class (normal / pothole / damaged) | 73.4% | **82.5%** |
| Without cutout photos (203): damaged or not / exact | — | 94.6% / 78.3% |

Experiments that led here: `exp_backbones.py` (MobileNetV2, EfficientNetB0 and ResNet50V2 within
1 point), `exp_clean.py` (grayscale: 82.5% → 83.9% with frozen features, and no colour shortcut), `exp_finetune.py` (full fine-tuning overfit: 70%).
The server (`server/vision.py`) and the app (`js/cv.js`) run the same exported model; on the phone
it is one pass (~3 s on a laptop, 95.6% / 81.4%), on the server mirror-averaged (~1 s).
