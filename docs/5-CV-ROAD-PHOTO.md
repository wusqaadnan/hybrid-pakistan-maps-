# 5. Computer Vision (CV): Sadak ki Photo se Kharabi Pehchanna

## Ye kya karta hai?

App mein naqshay par **camera ka button** hai. Aap sadak ki photo lete hain (ya gallery se chunte hain), aur app ka CNN model batata hai ke sadak:

- **Normal** hai (theek sadak),
- us mein **pothole** (garha) hai, ya
- **damaged** hai (tooti, crack wali sadak).

Agar sadak kharab nikle aur model kam az kam **60% sure** ho, to do button aate hain:
**"Meri jagah par report karein"** (GPS) ya **"Naqshay ke darmiyan report karein"**.

Report phone mein save hoti hai aur:
- naqshay par **laal/peela diamond** nishan ban jata hai,
- jo bhi rasta us jagah se 150 meter ke andar guzre, us ki **"Road conditions"** list mein "POTHOLE — your photo, 89%" dikhta hai,
- **offline bhi** kaam karta hai (model aur reports dono phone par hain, internet nahi chahiye).

## Training kaise hui? (Python)

### Step 1: Dataset download — `ml/cv/download_cv_data.py`

Hugging Face se 1,657 sadak ki photos:

| Class | Photos | Kahan se |
|---|---|---|
| normal | 191 | taroii/pothole-detection ("no pothole" folder) |
| pothole | 789 | Programmer-RD-AI/road-issues-detection-dataset (700) + taroii |
| damaged | 677 | Programmer-RD-AI ("Damaged Road issues") |

- Programmer-RD-AI ka licence **CC0** hai (free use).
- taroii ke dataset par licence **likha hua nahi** — project publish karne se pehle check kar lein.

### Step 2: Training — `ml/cv/train_cv.py`

1. **Preprocessing:** har photo ko beech se square crop, phir **64×64** pixel, phir 0–1 scale.
2. **Split (70/15/15):** train 1,114 · val 269 · test 274. Ek hi scene ki copies hamesha ek hi hissay mein rakhi gayi, taake test photos training ki "copy" na hon (warna score jhoota zyada aata).
3. **Class weights:** normal photos kam hain, is liye un ki ghalti ko zyada wazan diya.
4. **Augmentation:** training ke dauran photos ko randomly flip, rotate, zoom, contrast aur brightness badla — model zyada mazboot banta hai.
5. **Do model train hue:**

**RoadNet** (khud banaya CNN, app mein yahi chalta hai):
```
Photo 64x64x3
 → Conv 16 → MaxPool
 → Conv 32 → MaxPool
 → Conv 64 → MaxPool
 → Conv 64 → Global Average Pooling
 → Dropout 0.3 → Dense 64 → Dense 3 (softmax: normal / pothole / damaged)
Kul 64,867 parameters
```
Optimizer Adam, loss cross-entropy, EarlyStopping + ReduceLROnPlateau; 109 epochs.

**MobileNetV2** (Transfer Learning, ImageNet par pehle se trained) — sirf muqablay ke liye; 2.26 million parameters, browser ke liye bohat bara.

### Libraries

| Library | Kaam |
|---|---|
| TensorFlow / Keras | CNN banana aur train karna |
| Pillow | Photos kholna, crop, resize |
| NumPy | Arrays |
| scikit-learn | Accuracy, F1, confusion matrix |
| Matplotlib | Charts (`results/` folder) |

## Results (274 test photos jo model ne kabhi nahi dekhi)

| Model | Accuracy | Macro F1 | Parameters | App mein? |
|---|---|---|---|---|
| RoadNet CNN | **73.4%** | 0.719 | 65 hazar | Haan |
| MobileNetV2 | 78.8% | 0.789 | 22.6 lakh | Nahi (sirf comparison) |

- Normal sadak ko 86% sahi pehchanta hai.
- Zyada ghaltiyan **pothole aur damaged** ke beech hain — kyunke tooti sadak mein aksar garhe bhi hote hain.
- Normal aur damaged mein confusion taqreeban **zero** hai.

Charts: `ml/cv/results/` — `cv_confusion_roadnet.png`, `cv_learning_curves.png`, `cv_samples.png`.

## App mein kaise chalta hai? (JavaScript)

- `train_cv.py` model ke saare weights `js/cv-model.js` mein likh deta hai.
- `js/cv.js` mein **bina kisi library** ke CNN ka forward pass likha hai: convolution, ReLU, max-pooling, global average pooling, dense aur softmax — sirf loops.
- Photo ko bilkul Python jaisa process kiya jata hai (centre crop → 64×64 canvas → 0–1).
- **Check:** Keras aur hamare JS ka jawab ek test photo par match kiya — farq sirf **0.0000015**.
- Ek photo check hone mein ~60–150 milliseconds lagte hain.
- `sw.js` dono files cache karta hai, is liye **offline** bhi chalta hai.

### App ke code mein kya badla

| File | Badlao |
|---|---|
| `index.html` | Camera button (`#photoBtn`) aur photo card (`#photoCard`) |
| `js/cv.js` | CNN inference (naya) |
| `js/cv-model.js` | Trained weights (naya, auto-generated) |
| `js/app.js` | Photo chunna → `CV.classify()` → result bars → report save (`localStorage: hpm.photoReports`, 30 din) → map par nishan + Road conditions mein merge |
| `js/roads.js` | `pothole` aur `damaged` ko "road problem" mana |
| `js/i18n.js` | English + Urdu text |
| `css/app.css` | Photo card ka design (mobile + RTL) |
| `sw.js` | Cache version v4, nayi files offline ke liye |

## Hadood (Limits)

- 73% ka matlab: taqreeban **har 4 mein se 1 photo** ghalat ho sakti hai. Is liye app sirf tab report ka option deta hai jab model 60%+ sure ho, aur faisla user khud karta hai.
- Photos zyada tar bahar ke mulkon ki hain — Pakistan ki sadkein (dhool, patch wali, kachi) mukhtalif lag sakti hain. **Local photos** add karne se sab se zyada farq parega.
- Reports sirf isi phone mein hain, doosre users ke saath share nahi hoti.

## Dobara train karna

```
cd pakistan-maps/ml/cv
pip install -r ../requirements.txt
python download_cv_data.py
python train_cv.py
```
