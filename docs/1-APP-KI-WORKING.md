# Hybrid Pakistan Maps: App ki Working

**Hybrid Pakistan Maps** Pakistan ke liye navigation app hai. Ye internet ke saath bhi chalti hai aur internet ke baghair bhi.

## 1. Screen par kya hai

- **Upar ki patti:** app ka naam (Urdu aur English), internet ka status, **Online/Offline** switch, aur **اردو/English** button.
- **Side panel**, jis mein 5 tabs hain:
  - **Route:** raasta dhoondna
  - **Saved:** mehfooz jagahein
  - **Offline:** shehar download karna
  - **Settings**
  - **About**
- **Naqsha (map):** raasta laal line mein dikhta hai. Map khud grey hota hai taake raasta saaf nazar aaye.

## 2. Raasta kaise milta hai: Online mode

1. Aap **From** aur **To** mein jagah likhte hain, misal ke taur par "Faisal Mosque". Ya example routes mein se koi ek dabate hain.
2. App ye naam **Nominatim** (OpenStreetMap ki search) ko bhejti hai. Search sirf Pakistan tak mehdood hai. Wahan se coordinates (lat/long) wapas aate hain.
3. Phir app **OSRM** routing server se do raaste mangwati hai: ek paidal (foot) aur ek gaari (car).
4. Teen cards ban jaate hain:
   - **Paidal:** foot route ka waqt
   - **Gaari:** car route ka waqt
   - **Motorcycle:** car ka waqt × 1.05. Kisi free server ke paas motorcycle ka profile nahi, is liye andaza lagaya jaata hai. Ye number Settings mein badla ja sakta hai.
5. **Shortest/Fastest** switch se chunte hain ke sab se chhota raasta chahiye ya sab se tez.
6. **Traffic** button: agar TomTom key Settings mein daali ho to sadkon par live traffic ke rang nazar aate hain. Ye har 2 minute baad refresh hote hain.

## 3. Internet ke baghair: Offline mode

1. **Download:** jab internet ho, Offline tab mein koi shehar chunein (Islamabad, Lahore, Karachi, Peshawar, Multan, Faisalabad, Quetta). App **Overpass API** se us shehar ki sadkein aur jagahein download karti hai. Shehar ko tukron mein baant kar mangwaya jaata hai, aur ek server fail ho to doosra try hota hai.
2. **Graph banana:** har chauraha ek "node" ban jaata hai aur har sadak ek "edge". Har sadak ki raftaar sadak ki qism aur sawari ke hisaab se rakhi jaati hai. Motorcycle motorway par nahi jaa sakti.
3. **Save:** ye sab browser ke andar **IndexedDB** mein mehfooz ho jaata hai. Browser band karne ke baad bhi data rehta hai.
4. **Raasta nikalna:** internet ke baghair, app phone ke andar hi **A\*** algorithm se sab se achha raasta dhoondti hai. Islamabad mein ye **77 milliseconds** leta hai. Mod ki hidayat ("baen murein" waghera) chauraahon par sadkon ke zaaviye (angle) se banti hain.
5. Map ki tasveerein (tiles) jo aap pehle dekh chuke hain, **service worker** (`sw.js`) unhein cache kar leta hai, is liye wo offline bhi nazar aati hain.

## 4. Urdu aur English

- Har jumla dono zabanon mein `js/i18n.js` mein likha hai.
- Urdu chunte hi poora page **right-to-left** ho jaata hai: panel, teer (arrows) aur fehristein ulat jaati hain.
- Urdu ke liye **Nastaliq** font istemal hota hai. Hindse Urdu mein dikhte hain (۱۲۳) aur waqt صبح/شام ke saath.

## 5. Navigation (chalte hue rehnumai)

- **Start** dabane par GPS se aap ki location li jaati hai.
- Upar agla mod dikhta hai: **Urdu upar, English neeche**, teer aur faasle ke saath, akhbar ki headline ki tarah.
- **Awaaz:** browser ki text-to-speech har mod ko do dafa bolti hai, ek dafa door se aur ek dafa bilkul qareeb.
- Agar aap raaste se hat jaein to app **khud naya raasta** bana leti hai aur "raasta badal gaya" ka banner dikhati hai.
- GPS ka signal 10 second tak na mile tab hi warning aati hai.
- **Simulate** button se gaari khud raaste par chalti hai. Class mein demo dene ke liye yahi istemal karein.

## 6. Baqi cheezein

- **Saved:** ⭐ dabane se manzil phone mein mehfooz ho jaati hai.
- **Responsive:** laptop/projector aur mobile dono par chalti hai.

## Files ka khulasa

| File | Kaam |
|---|---|
| `index.html` | Screen ka dhaancha: panel, buttons, map |
| `css/app.css` | Akhbar wala design, mobile layout, RTL |
| `js/app.js` | Asal dimagh: search, online routing, navigation, awaaz, saved places |
| `js/offline.js` | Download, graph, A* routing, offline search |
| `js/i18n.js` | Saare jumle Urdu aur English mein |
| `sw.js` | Offline cache |

## App kaise kholein

```
cd pakistan-maps
python -m http.server 5520
```
Phir browser mein kholein: http://127.0.0.1:5520/

## Demo ka aasaan tareeqa

App kholein, ek example route dabayein, teen waqt dikhayein, **اردو** button dabayein, aur phir **Simulate** chala dein.
