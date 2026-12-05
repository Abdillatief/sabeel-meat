# سبيل ميت — وسائط LiveKit مجانية بدون كريتيد كارد

ده البديل اللي اخترناه بدل Oracle/Jitsi: **LiveKit Cloud — خطة Build** مجانية دائمة، التسجيل بالإيميل فقط، **بدون أي بطاقة ائتمان**، ومفيش أي واجهة أو علامة LiveKit ظاهرة — سبيل بيرسم كل حاجة.

## الحدود المجانية (حسب تسعير LiveKit الحالي)
- ✅ ٥٬٠٠٠ دقيقة WebRTC لكل شهر.
- ✅ ١٠٠ اتصال متزامن.
- ✅ ٥٠ جيجا نقل بيانات.
- ✅ لو الحد خلص، الطلبات الجديدة **بتفشل** — مفيش فاتورة ولا خصم تلقائي (Hard cap).
- الحسابات المجانية بتتشارك في الحدود، والرصيد بيتجدد أول كل شهر.

السعر/الحدود الرسمية: https://livekit.com/pricing

---

## ١) إنشاء حساب LiveKit (دقيقتين)

1. افتح https://cloud.livekit.io وسجّل بالإيميل — **متطلبش بطاقة**.
2. اعمل Project جديد، وسمّيه مثلاً `sabeel-meet`.
3. من Settings ا-copy ثلاث حاجات:
   - **WebSocket URL**: غالباً `wss://your-project.livekit.cloud`
   - **API Key**
   - **API Secret** ← ده سري، هيبقى على السيرفر بس، مش في المتصفح.

---

## ٢) التشغيل المحلي (اختبار سريع)

في مجلد المشروع:

```powershell
Copy-Item .env.example .env.local
```

عدّل `.env.local`:

```env
VITE_SABEEL_MEDIA_MODE=livekit
VITE_LIVEKIT_URL=wss://your-project.livekit.cloud
VITE_LIVEKIT_TOKEN_URL=/api/livekit-token

LIVEKIT_API_KEY=APIxxxxxxxxxxxx
LIVEKIT_API_SECRET=secretxxxxxxxxxxxx
LIVEKIT_TOKEN_PORT=8787
```

> ⚠️ المتغيرات اللي بتبدأ بـ `VITE_` بتظهر في المتصفح. **ماتكتبش الـ API Secret فيها أبداً.**

شغّل اتنين terminals:

```powershell
npm run dev
```

```powershell
npm run livekit:token
```

Vite بيعمل proxy تلقائي من `/api/livekit*` للسيرفر على `8787` لما `LIVEKIT_TOKEN_PORT` موجود.

افتح:
- `http://localhost:3000/login` → **دخول تجريبي**
- أو `/meet/math?name=Ahmed&role=teacher`
- أو `/meet/math?name=Student&role=student`

المتصفح هيطلب إذن الميكروفون/الكاميرا. مفيش Prejoin، مفيش Lobby، مفيش شعار LiveKit.

---

## ٣) النشر مجاناً على Cloudflare Workers (كمان بدون بطاقة)

الملفات جاهزة:

- `deploy/livekit/worker.mjs` — Token + أدوات المعلم (كك/منح مدير/كتم الجميع).
- `wrangler.jsonc` — بيشغّل الـ worker على `/api/*` والواجهة الثابتة على باقي المسارات.
- `.env.example` — المتغيرات المطلوبة.

الخطوات:

```powershell
# 1) تسجيل دخول Cloudflare (مجاني، بدون بطاقة)
npx wrangler login

# 2) المتغيرات اللي تظهر للواجهة — اكتبها في .env.local قبل البناء
#    VITE_SABEEL_MEDIA_MODE=livekit
#    VITE_LIVEKIT_URL=wss://your-project.livekit.cloud
#    VITE_LIVEKIT_TOKEN_URL=/api/livekit-token

# 3) الأسرار — بتتخزن مشفرة في Cloudflare
npx wrangler secret put LIVEKIT_API_KEY
npx wrangler secret put LIVEKIT_API_SECRET
npx wrangler secret put LIVEKIT_URL
# تحقق الهوية (مطلوب لأدوات المعلم):
npx wrangler secret put FIREBASE_WEB_API_KEY
npx wrangler secret put SABEEL_TEACHER_EMAILS

# 4) بناء ونشر
npm run deploy
```

هتلاقي الرابط بصيغة `https://sabeel-meet.<your-subdomain>.workers.dev` مجاناً.

لو عايز دومينك الخاص: Cloudflare Pages/Workers يربط الدومين مجاناً كمان.

---

## ٤) إيه اللي بيحصل جوّه الكود؟

- `src/hooks/useLiveKitMeeting.ts` بيتصل بـ LiveKit كـ **media/data layer فقط**: صوت، صورة، مشاركة شاشة، دردشة، رفع يد، حالة المشاركين.
- `src/components/meet/LiveKitStage.tsx` بيرسم البلاطات بنظام سبيل (`#8FD3FF` / `#121212` / Cairo / RTL).
- `src/components/meet/MeetToolbar.tsx` هو الأدوات الوحيد — مفيش toolbar بتاع LiveKit.
- التوكن بيتولّد في `server/livekit-token.mjs` محلياً أو `deploy/livekit/worker.mjs` في الإنتاج.
- الغرفة من الرابط: `/meet/math` → `sabeel_math`.

---

## ٥) ملاحظات أمنية مهمة

1. endpoint الخاص بالتوكن بيتحقق من **Firebase ID token** (عبر Google Identity Toolkit). أي حد من غير حساب Google موثّق بيدخل كـ **طالب فقط**. `?role=teacher` في الرابط ملوش أي تأثير.
2. دور المعلم بيجي من `SABEEL_TEACHER_EMAILS` على السيرفر. أدوات `kick` / `mute-all` / `moderator` بتبعت التوكن، والسيرفر بيرفض أي طلب من غير معلم موثّق. الأحداث بتتسجّل في `sabeel-audit.log` (أو KV في Cloudflare).
3. منح المدير بيستمر في الجلسة الحالية فقط؛ بعد إعادة التحميل الدور بيرجع من تحقق السيرفر. لو محتاج تثبيت دائم، خزّن الدور في Firestore/قاعدة بيانات سبيل.
4. التسجيل (recording) **مخفي** في وضع LiveKit لأن Egress محتاج تخزين (S3/GCS/R2). الزر هيظهر لما نضيف endpoint حقيقي — مفيش زر وهمي.
5. الجوال: المتصفح هيطلب إذن الكاميرا/الميكروفون من الصفحة، مش من نافذة تانية.
6. **الحد المجاني ٥٬٠٠٠ دقيقة/شهر**. لو عايز بلا حدود، استخدم الاستضافة الذاتية: `deploy/selfhost/README.md`.

---

## ٦) استكشاف أخطاء

| العرض | السبب | الحل |
|---|---|---|
| `LiveKit token server is not configured` | ملف `.env.local` ناقص | ا-copy `.env.example` واملأ القيم |
| `token HTTP 400` | اسم غرفة غير صالح | استخدم `/meet/math` أو `/meet/teacher-123` |
| `Could not join the meeting room` | الـ WSS غلط أو مفيش نت | راجع `VITE_LIVEKIT_URL` |
| الكاميرا شغالة بس الصورة سودة | المتصفح رفض الإذن | اسمح بالكاميرا في شريط العنوان |
| زر الخروج مش بيشغّل الصوت | طبيعي — الصوت المحلي مكتوم عشان مفيش صدى | افحص من تاني تاب بمشارك حقيقي |

لو حابب ترجع لوضع التجربة بدون إنترنت: شيل `VITE_SABEEL_MEDIA_MODE` و`VITE_LIVEKIT_URL` من `.env.local` أو اضبطهم `demo`.
