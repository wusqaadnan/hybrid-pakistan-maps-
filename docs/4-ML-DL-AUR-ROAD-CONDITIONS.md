# Naye features: AI estimate (ML + DL) aur Road conditions

## 1. AI estimate: safar ka waqt ML aur DL se

Route dhoondne par, travel-time cards ke neeche ye line aati hai:

> **AI ESTIMATE** — Car: neural network 5 min · linear regression 6 min

Kaam ka tareeqa:

1. **Dataset:** `ml/collect_data.py` ne 7 shehron mein 1,120 random routes OSRM se liye (car + paidal) aur unka waqt save kiya.
2. **Features:** har route se 18 numbers banaye jaate hain: faasla, seedha faasla, ghuma kar jaane ka ratio (detour), mod (turns), roundabouts, car ya paidal, car km, paidal km, aur shehar.
3. **ML training** (`train_ml.py`): Linear Regression, Random Forest, Gradient Boosting, saath 5-fold cross-validation.
4. **DL training** (`train_dl.py`): Deep Neural Network (64 → 32 → 16).
5. **Export:** model ke weights `js/ml-model.js` mein save hote hain.
6. **App mein:** `js/ml.js` wahi 18 features JavaScript mein banata hai aur model chalata hai. Ye **internet ke baghair bhi** chalta hai.

Motorcycle ka waqt = car prediction × 1.05.

## 2. Road conditions: sadak ki halat

### Online (internet + TomTom key)

Route dhoondte hi "Road conditions / سڑک کی حالت" section yeh dikhata hai:

- **Live traffic delay:** misal ke taur par "Live traffic: 9 min delay · 16 min in total". Ye TomTom Routing API se `traffic=true` ke saath aata hai. 5 minute se zyada delay ho to laal rang mein nazar aata hai.
- **Route par masle:** TomTom Incident Details API se. Sirf wo masle dikhte hain jo route se **150 meter** ke andar hain.

| Qism | Urdu |
|---|---|
| Road closed | سڑک بند |
| Road works | سڑک پر کام |
| Flooding | سڑک پر پانی |
| Dangerous road | خطرناک سڑک |
| Lane closed | لین بند |
| Accident | حادثہ |
| Traffic jam | ٹریفک جام |
| Broken-down vehicle | خراب گاڑی |
| Fog, rain, wind | دھند، بارش، تیز ہوا |

- Har masle ke saath: kahan hai (from → to), route par kitne km baad hai, kitni der ki delay hai, aur kitna shadeed hai (minor / moderate / major).
- Sadak ke masle (bandish, kaam, pani) list mein **sab se upar** aate hain.
- Naqshe par nishaan: **laal** = sadak ka masla ya hadsa, **safaid** = jam waghera. Nishaan par click karne se tafseel khulti hai.
- Har **2 minute** baad khud refresh hota hai.
- Traffic button se live **traffic-flow layer** (sadkon par rang) bhi dekhi ja sakti hai.

### Offline (internet nahi)

- Online mein jo bhi reports aayi thin, wo browser mein **save** ho jaati hain (zyada se zyada 400, aur 7 din tak).
- Offline mein raasta A\* se banta hai, aur route par **purani saved reports** dikhayi jaati hain, unki umar ke saath:
  > "saved 1 h ago · Flooding · 7th Avenue · reported 1 h ago"
- Saaf likha aata hai: *"Offline: last saved reports, not live. Conditions may have changed."*
- Naqshe par purane nishaan halke (faded aur dashed) hote hain.

### TomTom key ke baghair

App saaf batati hai ke live traffic aur road problems ke liye TomTom ki free API key chahiye (Settings mein daalein). Key sirf isi browser mein rehti hai.

## 3. Files

| File | Kaam |
|---|---|
| `js/roads.js` | TomTom APIs se data lena, cache karna, route ke qareeb masle dhoondna |
| `js/app.js` (`refreshRoads`, `renderRoads`) | Road conditions ka panel aur naqshe ke nishaan |
| `js/ml.js` | ML/DL model browser mein chalana |
| `js/ml-model.js` | Train kiye gaye model ke weights (khud bana hua) |
| `ml/` | Python: dataset, training, charts |

## 4. TomTom key kaise lein

1. developer.tomtom.com par free account banayein.
2. Ek API key banayein.
3. App mein **Settings → TomTom Traffic API key** mein paste kar ke **Save** dabayein.

## 5. Hadd (limits)

- TomTom ka Pakistan mein coverage shehar aur sadak ke hisaab se kam ya zyada hai.
- Gaddhon (potholes) ka koi public live data mojood nahi. App sirf wahi dikhati hai jo TomTom report karta hai: bandish, kaam, pani, khatarnak sadak, hadsa, jam.
- Test mein TomTom ke jawab nakli (mock) the, lekin TomTom ke asli format mein. Asli key ke saath ek dafa zaroor check karein.

## Har 12 ghante baad automatic update

- Jab rasta screen par ho, live traffic aur road problems **har 2 minute** baad update hote hain (pehle jaisa).
- Is ke ilawa app **har 12 ghante** baad khud TomTom se traffic aur sadak ki reports (jam, accident, band sadak, road works, flooding) mangwati hai:
  - aap ke **download kiye hue shehron** ke liye, aur
  - **naqshay par dikhne wale ilaqe** ke liye (agar naqsha bohat door se dikh raha ho to darmiyan ka ~55 km ilaqa).
- Ye reports phone mein save hoti hain, is liye **offline** mein bhi zyada se zyada 12 ghante purani hon gi.
- Code: `js/app.js` mein `autoRoads()`. Har 15 minute check karta hai ke 12 ghante guzre ya nahi; app khulne, internet wapas aane aur key save karne par bhi check hota hai. Aakhri update ka waqt `localStorage: hpm.roadAuto` mein.
- Settings mein TomTom key ke neeche likha hota hai: aakhri update kab hua, kitni reports aayin, agla kab hoga, aur **"Update now"** button.
- Agar update fail ho to 1 ghante baad dobara koshish hoti hai.
- **Had:** browser sirf tab kaam karta hai jab app khuli ho. Agar app band thi aur 12 ghante guzar gaye, to app khulte hi (internet ke saath) update ho jata hai.
