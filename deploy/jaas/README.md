# سبيل ميت — JaaS (الخطة المجانية) بدل `meet.jit.sي`

## ليه؟
`meet.jit.sي` بيرفض إنشاء غرفة لمستخدم مجهول (`membersOnly` / `Room creation is restricted`)، وحدّث سياسته في أكتوبر 2026 بحد ٩٥ دقيقة. JaaS المجاني بيسمح بدخول فوري بـ JWT موقّع، ومفيش حد دقائق، والـ TURN على حساب 8x8. الواجهة والـ Firestore بتاع سبيل متغيروش.

الحساب المجاني: حتى **25 مستخدم نشط/شهر** — كافي لتجربة فصل صغير (٢–٦ طلاب).

---

## ١) إنشاء حساب JaaS (دقيقتين)

1. افتح https://jaas.8x8.vc وسجّل بالإيميل (بدون كريتيد كارد للخطة المجانية).
2. افتح **JaaS Console → API Keys** واعمل Key جديد.
3. انسخ من الصفحة:
   - **App ID**: شكله `vpaas-magic-cookie-....`
   - **Key ID**: كود قصير زي `4f4910`
   - **Private Key**: نص يبدأ بـ `-----BEGIN PRIVATE KEY-----` (لو بدأ بـ `BEGIN RSA PRIVATE KEY` حوّله لـ PKCS#8 بالأمر في الأسفل).

---

## ٢) انشر Worker توقيع الـ JWT

من مجلد `sabeel-meet`:

```powershell
Copy-Item deploy/jaas/wrangler.example.jsonc deploy/jaas/wrangler.jsonc

cmd /c "npx wrangler secret put JAAS_APP_ID --config deploy/jaas/wrangler.jsonc"
cmd /c "npx wrangler secret put JAAS_KEY_ID --config deploy/jaas/wrangler.jsonc"
cmd /c "npx wrangler secret put JAAS_PRIVATE_KEY --config deploy/jaas/wrangler.jsonc"
cmd /c "npx wrangler deploy --config deploy/jaas/wrangler.jsonc"
```

الـ worker هيبقى على:
`https://sabeel-jaas-token.sabeelacademy8.workers.dev/api/jitsi-token`

افحصه:
```powershell
Invoke-RestMethod https://sabeel-jaas-token.sabeelacademy8.workers.dev/api/jitsi-token/health
```
لازم يرجّع `ok: true`.

لو الـ private key بصيغة PKCS#1 القديمة:
```powershell
openssl pkcs8 -topk8 -nocrypt -in jaas.pem -out jaas-pkcs8.pem
```

---

## ٣) فعّل المسار في الواجهة

في `.env.local`:

```env
VITE_SABEEL_MEDIA_MODE=jitsi-native
VITE_JITSI_DOMAIN=8x8.vc
VITE_JAAS_APP_ID=vpaas-magic-cookie-....
VITE_JAAS_TOKEN_URL=https://sabeel-jaas-token.sabeelacademy8.workers.dev/api/jitsi-token
```

ثم:

```powershell
cmd /c "npm run lint"
cmd /c "npm run build"
npm run deploy
```

> الـ Private Key **موجود بس في الـ Worker**. المتغيرات اللي بتبدأ بـ `VITE_` بتظهر في المتصفح — ماتكتبش فيها أي مفتاح سري.

---

## ٤) صلاحية التسجيل

التسجيل مفيش منه إلا لحساب الأدمن الرئيسي `prnccrft@gmail.com`، أو لطالب منحه الأدمن صلاحية من قائمة المشاركين. الـ worker بيقرأ مستند `recordingGrants/{uid}` من Firestore بـ token الطالب نفسه، وبيفعّل `features.recording` في الـ JaaS JWT فقط لو فيه موافقة سارية (١٢ ساعة). لازم قواعد Firestore في `deploy/firebase/firestore.rules` تتطلب موافقة الأدمن على كتابة المستند — المتصفح أو الـ worker ما يقدروش يمنحوا صلاحية لأنفسهم.

لازم كمان تتأكد إن متغير `FIREBASE_PROJECT_ID` موجود في `deploy/jaas/wrangler.jsonc` وقيمته `sabeel-meet`، وإن تسجيل الملفات (file recording) مفعّل في حساب JaaS.

---

## ٥) الأمان / السلوك

- كل participant بيرسل Firebase ID token للـ Worker؛ الـ Worker بيتحقق منه عبر Google Identity Toolkit.
- `moderator: true` في الـ JaaS JWT **لصاحب الرابط/Main account فقط** (`M9voBtHHMDWIPCa7Ws1mrJvtuBb2`) أو أي UID تضيفه في secret `SABEEL_MODERATOR_UIDS`.
- باقي الطلاب بيدخلوا كـ non-moderator من غير Jitsi lobby — السماح والمنع الحقيقي لسه في غرفة الانتظار والـ Firestore rules بتاع سبيل.
- مفيش prejoin / تسجيل / بث / علامة JaaS ظاهرة؛ كل اللي هيظهر هو UI بتاع سبيل.
- الـ JWT مدته ٤ ساعات، والغرفة الداخلية بتتجدد بهدوء كل ٨٠ دقيقة والرابط العام `/meet/:slug` ثابت.
