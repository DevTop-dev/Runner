# Runner

Ingyenes csoportos futóapp diákoknak és edzőknek **Kolozsváron**. Futni csak csoportban lehet.

- **Android:** telepíthető app (APK), lezárt képernyőnél is mér, és értesítésben mutatja a távot, időt, sebességet.
- **Weboldal:** <https://runner-cluj.vercel.app>
- **iPhone és számítógép:** ugyanaz a Runner a böngészőben. iPhone-on a főképernyőhöz adható; futás közben a „Zseb mód” tartja ébren a képernyőt.
- **Három nyelv:** magyar, román, angol. Elsőre a telefon nyelve jön (más nyelvnél angol), a **HU / RO / EN** gombbal bármikor átváltható.
- **Nem kell hozzá Play Áruház, App Store, sem fizetés.**

## Mit tud

| Edző | Diák |
|---|---|
| Tanári kóddal regisztrál (a kód az üzemeltető emailjére érkezik) | Regisztrál, majd csatlakozási kóddal vagy meghívó linkkel belép |
| Csoportot hoz létre, megosztja a kódot / linket | Látja a feladatokat, az eredményeket és a sorozat-ranglistát |
| Középső **+** gomb: heti feladat (táv vagy „a diák dönti el”, minimum sebesség, mettől–meddig) | **Futás indítása**: rajt és cél a műholdas térképen, ajánlott kolozsvári helyek |
| Látja ki mennyit futott, és a lefutott útvonalat | Élő mérés, letérés-figyelmeztetés, **Beküldés** |
| Aki lekési, arról üzenet jelenik meg a csoportban | Egy kihagyott feladat nullázza a sorozatot |

## Élesítés – egyszer kell megcsinálni

### 1. Weboldal és szerver (Cloudflare, ingyenes csomag)

1. Regisztrálj itt: <https://dash.cloudflare.com/sign-up>
2. **Workers & Pages → Create → Import a repository** → kapcsold össze a GitHubot → válaszd a `Runner` repót.
3. A projekt neve legyen `runner`, a többi beállítást hagyd alapon → **Deploy**.
4. Kapsz egy címet, például `https://runner.valami.workers.dev`. Ez már a működő weboldal.

### 1b. Weboldal a Vercelen

A diákoknak a <https://runner-cluj.vercel.app> címet add. A Vercel projekt ehhez a repóhoz van kötve, minden feltöltés magától élesedik. A `vercel.json` az `/api/` és `/j/` kéréseket a Cloudflare szerverre küldi, ezért az adatbázis és a titkok (Resend) ott maradnak. Ha a Cloudflare cím változik, a `vercel.json`-ban is írd át.

### 2. Tanári kódok emailben (Resend, ingyenes csomag)

1. Regisztrálj a <https://resend.com> oldalon **azzal az email címmel, ahová a kódokat kéred**.
2. Hozz létre egy API kulcsot (API Keys).
3. Cloudflare → `runner` → **Settings → Variables and Secrets** → adj hozzá két **Secret** típusút (ne sima szöveges változót, azt a következő frissítés törölheti):
   - `RESEND_API_KEY` – a Resend kulcs
   - `OWNER_EMAIL` – az email címed

Amikor egy tanár megnyomja a **Kód kérése** gombot (románul *Cere un cod*, angolul *Ask for a code*), emailt kapsz a nevével és a kóddal. Ha tényleg tanár, küldd el neki. A kód 7 napig, egyszer, és csak az ő email címével használható. A levél magyarul jön; ha mást szeretnél, add meg a `MAIL_LANG` változót (`ro` vagy `en`).

### 3. Android app

1. Az appba a `https://runner-cluj.vercel.app` cím van beépítve. Ha a weboldal más címre költözik: GitHub → **Settings → Secrets and variables → Actions → Variables** → `RUNNER_URL`.
2. Az APK magától elkészül, ha az app fájljai változnak; kézzel: **Actions → Android APK → Run workflow**. Kb. 15–25 perc.
3. Letöltési link (ezt küldd a diákoknak, a weboldal „Letöltés” gombja is ide visz):
   <https://github.com/DevTop-dev/Runner/releases/latest/download/Runner.apk>

### 4. Saját aláírókulcs (ajánlott, mielőtt kiosztod az appot)

Alapból az APK a React Native sablon **nyilvános teszt-kulcsával** készül: telepíthető, de más is tudna ugyanezzel a kulccsal „frissítést” aláírni. Saját kulcs (bármelyik gépen, ahol van Java):

```bash
keytool -genkeypair -v -keystore runner.keystore -alias runner -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 runner.keystore   # Macen: base64 -i runner.keystore
```

GitHub → **Actions → Secrets**: `ANDROID_KEYSTORE_BASE64` (a base64 szöveg), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`runner`). A kulcsfájlt és a jelszót őrizd meg, a repóba **ne** töltsd fel. Ha később váltasz kulcsot, a felhasználóknak törölniük és újra telepíteniük kell az appot.

## Jó tudni

- **Android 2027-től:** a Google ellenőrzött fejlesztőt kér a Play Áruházon kívüli appokhoz is. Ellenőrzés nélkül telepítéskor a telefon egy egyszeri, 24 órás várakozással járó beállítást kérhet. Van ingyenes, korlátozott terjesztésű fiók is (néhány tucat eszközre): <https://developer.android.com/developer-verification>
- **Böngészőben (iPhone is, főképernyőről indítva is)** futás közben a képernyőnek bekapcsolva kell maradnia: erre való a **Zseb mód**. Lezárt képernyős mérés csak az Android appban van. iOS 18.4 alatt a főképernyős app nem tudja ébren tartani a képernyőt: állítsd az automatikus zárolást „Soha” értékre.
- **Műholdkép:** Esri. Ha sok a felhasználó, vagy az Esri korlátozza a kulcs nélküli elérést, csinálj ingyenes ArcGIS Location Platform kulcsot, és add meg `ESRI_KEY` néven a Cloudflare-ben.
- **Útvonaltervező:** a FOSSGIS ingyenes OpenStreetMap szervere. Ha nem elérhető, egyenes vonalakkal lehet tervezni.
- **Csalás ellen** a szerver újraszámolja a futást (túl gyors mozgás, Kolozsváron kívül, határidő, hamis helyadat Androidon). Ez nem tökéletes, böngészőből könnyebb kijátszani.
- A GPS pontossága a telefontól és a környezettől függ. Az ajánlott futóhelyek koordinátái közelítőek.
- Elfelejtett jelszó visszaállítása még nincs.
- Gyerekek adatait kezeli: az iskolával / szülőkkel egyeztess, és olvasd el a `web/privacy.html` tájékoztatót.

## Fejlesztőknek

```
web/        weboldal (telefon + számítógép), a közös GPS-logika: web/geo.js, minden felirat: web/i18n.js
server/     Cloudflare Worker + SQLite (Durable Object), tesztek: npm test
app/        Android keret (Expo): natív futásmérés + a weboldal
wrangler.toml, vercel.json, .github/workflows/
```

Titkokat soha ne tölts fel: ez a repó nyilvános.
