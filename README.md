<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Sabeel Meet

منصة اجتماعات بعلامة سبيل بس. الوسائط (WebRTC مباشر / LiveKit / Jitsi) في الخلفية،
وكل اللي المتستخدم بيشوفه مرسوم من سبيل: RTL، Cairo، `#8FD3FF` / `#121212`، جوال + PWA.

## الوضع الحالي (موصى به): P2P

- صوت/صورة/شاشة من المتصفح للمتصفح مباشرة — **مفيش سيرفر وسائط، مفيش دقائق محسوبة، مفيش بطاقة، مفيش جهاز شغّال**.
- Firebase بس للإشارات والحضور والشات وأوامر المعلم وغرفة الانتظار والسبورة وردود الفعل. مناسب لـ ٢–٦ طلاب.
- الإعداد **الإلزامي مرة واحدة**: [`deploy/firebase/README.md`](deploy/firebase/README.md)
  (Providers + `localhost` + Firestore + نشر `deploy/firebase/firestore.rules` + `users/<UID>.role = teacher`).
- شغّل: `npm run dev` → `http://localhost:3000/meet/math?name=Ahmed`.

### المنشور حالياً

- **الرابط العام:** `https://sabeel-meat.sabeelacademy8.workers.dev/` — مضاف في Firebase Authorized domains.
- مثال غرفة: `https://sabeel-meat.sabeelacademy8.workers.dev/meet/<slug>` (الـ slug بيتولد من `/rooms`).
- Cloudflare Worker `sabeel-meat` بقى **static-only** (بدون `main` / Worker API / token server). نشر تحديث:
  ```powershell
  $env:CLOUDFLARE_API_TOKEN='<workers-edit-token>'
  $env:CLOUDFLARE_ACCOUNT_ID='8b6ea34b83fa9a370f3b71ff09da6925'
  npx wrangler deploy --name sabeel-meat
  # أو: npm run deploy  (بعد ضبط المتغيرين السابقين)
  ```

### تنبيه طلبات الانضمام
- المعلم (صاحب الغرفة) بيسمع **نغمة تنبيه** ويشوف بطاقة عائمة في أي صفحة لما طالب يبعت طلب انضمام جديد.
- زر «تفعيل إشعارات الجهاز» في البطاقة بيسمح بإشعارات سطح المكتب كمان.
- فتح «طلبات الدخول» بيوقف العدّاد، ولو المعلم داخل الغرفة البانل بيفتح تلقائياً عند الطلب الجديد.

### الوايت بورد
- أرضية بيضاء بألوان قلم واضحة، أدوات قلم/يد/ممحاة، تكبير وتصغير وإعادة ضبط العرض.
- أداة اليد بتحرك اللوحة يمين وشمال (و لأعلى لأسفل) بدون ما تغيّر الرسوم عند باقي المشاركين.

### الصوت والفيديو
- الميكروفون والكاميرا بيشتغلوا فور السماح بالصلاحية؛ لو حصل رفض بيظهر تنبيه وزر إعادة محاولة.
- الميكروفون والكاميرا بيُطلبوا منفصلين، فغياب كاميرا مش بيمنع الميكروفون.
- الاتصال بيستخدم STUN + TURN (متغيرات `VITE_TURN_URL` / `VITE_TURN_USERNAME` / `VITE_TURN_CREDENTIAL`) عشان شبكات الموبايل والـ NAT.
- إلغاء الصدى (`echoCancellation`) وتقليل الضوضاء مُفعّلين دائماً عند فتح المايك. لو الطالب لسه بيسمع صوته، الحل العملي سماعة الرأس أو خفض صوت السماعة — الصدى هنا صوتي (سماعة → مايك) مش تشغيل محلي من التطبيق.

### الموبايل: أسباب العقبات واللي اتعمل
- **الصلاحيات:** معاينة الكاميرا في «بوابة الدخول» بتتبدأ بضغطة من الطالب مش عند تحميل الصفحة؛ iOS Safari بيرفض `getUserMedia` من غير gesture. المايك والكاميرا بيُطلبوا بالترتيب (مش `Promise.all`) مع إعادة محاولة قصيرة، لأن الجوال بيرفض فتح جهازين في نفس اللحظة. لو الإذن اترفض نهائياً، رسالة واضحة بتقول افتح إعدادات الموقع في المتصفح واسمح بالإذن.
- **انقطاع الصوت:** جريان الحضور كل ثوانٍ كان بيعمل MediaStreams جديدة لكل مشارك، فعنصر `<audio>` كان يتفصل ويعمل `play()` من جديد — اتصلح بتثبيت نفس الـ stream طول ما المسارات متغيرة. كمان فيه زر «اضغط لتشغيل صوت الغرفة» لو المتصفح منع التشغيل التلقائي.
- **الخروج للتطبيقات التانية:** متصفحات الموبايل (خصوصاً Safari على iOS) بتعلّق الكاميرا والصوت إجبارياً لما التبويب يروح الخلفية — ده سلوك نظام مش ممكن كود الويب يمنعه. التطبيق بيعمل Wake Lock + MediaSession على أندرويد، وبيعيد فتح المسارات وإعادة تشغيل الصوت فور الرجوع. **للاستمرار الفعلي أثناء التنقل بين التطبيقات استخدم APK:** فيه خدمة foreground + audio focus + wake lock + فقاعة/صورة داخل صورة.
- **التضمين في iframe:** لازم يبقى فيه `allow="camera; microphone; display-capture; autoplay; fullscreen"` على الـ iframe (زي `mobile-preview.html`)، وإلا المتصفح هيمنع الأجهزة.

### تسجيل الدخول بـ Google
- الزر الأساسي «المتابعة باستخدام Google» يفتح نافذة منبثقة. لو المتصفح حظرها، استخدم الزر الأسفل: **«الدخول عبر إعادة توجيه الصفحة»**.
- حقل الإيميل اختياري؛ اتركه فارغاً لو مش متأكد منه، لأن `login_hint` غلط كان ممكن يمنع ظهور اختيار الحساب. التطبيق الآن بيتجاهل أي إيميل غير صالح ويعيد المحاولة من غيره تلقائياً.
- لو ظهرت واجهة قديمة بعد النشر، اعمل **Hard Refresh** (`Ctrl+F5`) أو افتح الرابط في تبويب جديد.

## الجديد في المنصة

1. **غرف ثابتة برابط خاص**: `/rooms` → أنشئ الغرفة مرة، الرابط `/meet/m-XXXX` بيتستخدم في كل حصة. المالك مخزّن في `rooms/{slug}.ownerId`.
2. **غرفة انتظار:** الطالب بيستنى بعد موافقة مالك الغرفة. القبول/الرفض متأكد منه في `firestore.rules` مش بس في الواجهة.
3. **سبورة تعاونية:** رسم بالماوس أو الإصبع، ألوان + ممحاة + تراجع، ومسح الكل للمعلم/المالك بس.
4. **ردود فعل متحركة:** 👏 ❤️ 😂 😮 🎉 👍 🤔 ✋ بظهور متحرك عند كل المشاركين، بمعدل محدد وحذف تلقائي.
5. **طلب معلم / موافقة أدمن:** `/apply-teacher` و`/admin`. المسؤول يوافق في `teacherRequests/{uid}` ويضبط `users/{uid}.role = teacher`.
6. **أدوات المعلم:** كتم الجميع / طرد / منح مدير / منح Presenter. الطرد يرجّع الطالب لغرفة الانتظار في الغرف الثابتة.
7. **مشاركة شاشة للمقدّم فقط** في وضع P2P — المعلم يبدأ كمقدّم، ويرفع Presenter لطالب عند الحاجة.

## بدائل محفوظة

- تجربة واجهة محلية ١٠٠٪: `.env.local` → `VITE_SABEEL_MEDIA_MODE=demo`، ثم `http://localhost:3000/login` → **دخول تجريبي**.
- LiveKit Cloud (٥٬٠٠٠ دقيقة/شهر): [`deploy/livekit/README.md`](deploy/livekit/README.md).
- Jitsi مستضاف ذاتياً: [`deploy/jitsi/README.md`](deploy/jitsi/README.md).
- الاستضافة الذاتية الكاملة (بلا حدود): [`deploy/selfhost/README.md`](deploy/selfhost/README.md) — محتاجة جهاز شغّال ٢٤/٧.
- كل المتغيرات: [`.env.example`](.env.example). التقرير الشامل: [`SABEEL_REPORT.md`](SABEEL_REPORT.md).

## التشغيل والاختبار

**Prerequisites:** Node.js + حساب Firebase المشروع `sabeel-meet`.

1. `npm install`
2. راجع/عدّل [.env.local](.env.local) (فيه إعدادات Firebase ووضع الوسائط `p2p`).
3. القواعد **منشورة بالفعل** على `sabeel-meet`; لو احتجت إعادة نشر: `firebase deploy --only firestore:rules` (أو الصق الملف في Firebase Console → Firestore → Rules → Publish).
   > في هذه الآلة، حساب Firebase CLI الحالي مش عنده صلاحية مشروع `sabeel-meet`؛ استخدم حساب له صلاحية أو الصق القواعد في Console. التفاصيل في [`deploy/firebase/README.md`](deploy/firebase/README.md).
4. `npm run dev`
5. `npm run lint` و `npm run build` للتحقق.
6. دومين Cloudflare **مضاف بالفعل** في Firebase Authentication → Authorized domains. جرّب الرابط المنسوخ من `/rooms` على الرابط العام أعلاه.

View your app in AI Studio: https://ai.studio/apps/0a7e0400-be2e-474a-8643-dbfb3136b9c3
