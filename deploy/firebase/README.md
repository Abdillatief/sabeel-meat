# سبيل ميت — إعداد Firebase لوضع P2P

الوسائط بتروح **من المتصفح للمتصفح مباشرة** (WebRTC). Firebase بس للإشارات، الحضور، الشات، أوامر المعلم، غرفة الانتظار، السبورة، وردود الفعل.
يعني: **مجاني بدون بطاقة، بدون سيرفر وسائط، بدون دقائق محسوبة، بدون جهاز شغّال ٢٤/٧، وصفر واجهة طرف ثالث.**

> مناسب لـ ٢–٦ طلاب. لو زادوا محتاجين SFU (Cloudflare Realtime).

---

## ١) المشروع والـ Web App
- المشروع المستخدم: `sabeel-meet`.
- الـ config في `firebase-applet-config.json` ومُستدعى من `src/lib/firebase.ts`.
- لو غيّرت المشروع، حدّث الملف من: Firebase Console → ⚙️ Project settings → General → Your apps → `</>` → SDK setup.

---

## ٢) تفعيل تسجيل الدخول
1. **Build → Authentication → Sign-in method**
2. فعّل **Google** (اختر Support email) → **Save**.
3. **Add new provider → Anonymous → Enable → Save**.
   - الطلاب اللي عندهم Google يستخدموا حسابهم، والباقي يدخلوا Anonymous من غير تسجيل.

## ٣) Authorized domains (تم)
**Authentication → Settings → Authorized domains**
- `localhost` موجود للتطوير.
- `sabeel-meat.sabeelacademy8.workers.dev` مضاف كـ Custom domain، وإلا الرابط العام كان هيقع في `auth/unauthorized-domain`.

## ٤) Firestore + القواعد
1. **Build → Firestore Database** → أنشئ قاعدة البيانات **(default)** لو مش موجودة.
2. افتح **Rules**، امسح المحتوى، والصق محتوى `deploy/firebase/firestore.rules` كامل → **Publish**.
   - تأكد إنك في **Firestore Database → Rules**، مش Realtime Database.
   - ابدأ الملف بـ `rules_version = '2';` من غير مسافات أو علامات قبلها.
> **الحالة الحالية:** الملف ده منشور مباشرةً على `sabeel-meet` من Firebase Console (Ruleset `fd46979e-84d8-439c-9a72-2149a5992b52`)، ومفيش unpublished changes.
3. أو منTerminal (بحساب عنده صلاحية المشروع):
   ```powershell
   & 'C:\Users\H_114\AppData\Roaming\npm\firebase.cmd' deploy --only firestore:rules --project sabeel-meet
   ```
   الملفات `firebase.json` و`.firebaserc` مضبوطة بالفعل على `deploy/firebase/firestore.rules` و`sabeel-meet`.

### تنبيه صلاحية مهم في هذه الآلة (للنشر بالـ CLI فقط)
القواعد اتنشرت من Console بحساب عنده صلاحية المشروع. أما حساب `prnccrft@gmail.com` المعمل بيه Firebase CLI بيشوف `sabeelteacher` و`Sabeel Academy` و`app-for-chating` بس، ومش بيشوف `sabeel-meet`. لذلك أمر النشر بالـ CLI رجّع:
`403 Caller does not have required permission to use project sabeel-meet ... roles/serviceusage.serviceUsageConsumer`.
لازم تستخدم حساب عنده صلاحية المشروع، أو تمنح الحساب الحالي `Firebase Admin` + `Service Usage Consumer` من IAM ثم تعيد المحاولة.

### اللي القواعد بتعمله
- `users/{uid}`: المستخدم يعدّل بياناته بس، وممنوع يغيّر `role`.
- `rooms/{room}`: المعلم بس ينشئ غرفة، والمالك/المسؤول يعدّلها. الرابط ثابت لأن الـ slug ما بيتغيّرش.
- `meetRooms/{room}/waiting/{uid}`: الطالب ينشئ طلب `waiting`، والمالك/المسؤول يحوّله لـ `approved` أو `rejected`.
- `participants`, `signals`, `messages`, `commands`: الدخول مسموح بعد الموافقة؛ أوامر الإدارة للمالك/المسؤول بس.
- `reactions`: إيموجي من القائمة المسموحة فقط، والحذف للمؤلف/المالك/المسؤول أو بعد انتهاء `expiresAt`.
- `board` / `boardMeta`: الرسم لكل عضو مقبول، التراجع لمؤلف الخطرة، ومسح الكل للمالك/المسؤول.
- `teacherRequests` / `auditLogs`: طلب المعلم للمستخدم، والقرار/السجل للمسؤول.

> **ما تستخدمش قواعد مؤقتة بـ `allow read, write: if request.auth != null;`** — دي تسمح لأي طالب يدي نفسه `teacher` ويتجاوز غرفة الانتظار.

---

## ٥) حساب المعلم والمسؤول
1. سجّل الدخول من `http://localhost:3000/login` بحساب Google بتاع المعلم.
2. **Authentication → Users** → انسخ **User UID**.
3. **Firestore → users → Document ID = UID** → أضف:
   | حقل | النوع | القيمة |
   |---|---|---|
   | `role` | string | `teacher` (بحروف صغيرة) |
   | `email` | string | إيميل المعلم |
   | `displayName` | string | الاسم المعروض |
4. UID المالك/المسؤول الدائم في الكود والقواعد: `M9voBtHHMDWIPCa7Ws1mrJvtuBb2` (بريد `prnccrft@gmail.com`). بيتعامل كـ admin حتى لو مستند `users/<uid>` مش مكتوب فيه `admin`.
5. أي حساب جديد بيتعمل له تلقائياً `role: "Student"`، ويقدر يطلب ترقية من `/apply-teacher`، والمسؤول يوافق من `/admin`.

---

## ٦) التشغيل والاختبار
```powershell
# تأكد إن .env.local فيه VITE_SABEEL_MEDIA_MODE=p2p
& 'C:\Program Files\nodejs\npm.cmd' run dev
```

- افتح `/rooms` بحساب المعلم → أنشئ غرفة → انسخ الرابط الثابت `/meet/m-XXXXX`.
- افتح الرابط في Incognito/جهاز تاني → لازم يظهر «في انتظار موافقة المعلم».
- المعلم يفتح «القبول» → يوافق → الطالب يدخل.
- جرّب الشات، رفع اليد، السبورة، ردود الفعل، منح Presenter، كتم الجميع، والطرد (يرجّع الطالب للانتظار).
- لازم تستخدم هويتين منفصلتين؛ تابين في نفس البروفايل بيشاركوا Anonymous UID واحد.

---

## ٧) فحص القواعد بعد النشر
بعد publish، جرّب من طالب:
- كتابة `role: "teacher"` في `users/< own uid >` → لازم 403.
- قراءة قائمة `users` → لازم 403.
- إنشاء `meetRooms/<room>/reactions/...` أو `board/...` أو `waiting/...` قبل الموافقة → لازم 403.
- إنشاء `participants` و`messages` بعد الموافقة → 200.

> بعد النشر الفعلي، الاستعلامات الحيّة رجّعت 403 على `waiting`, `reactions`, `board`, `commands` و200 على `participants`, `messages` بعد الموافقة — يعني القواعد الجديدة هي المنشورة. كمان اتحقّق من رفض تصعيد `role` ورفض self-approval.

---

## ٨) تنظيف بيانات الاختبار (تم)
اتمسحت بالفعل من Console: `rooms/sabeel_demo`, `meetRooms/sabeel_demo`, `meetRooms/sabeel_ruleprobe`, `meetRooms/sabeel_finalcheck` (ومجموعة `participants` التابعة لها)، مجموعة `settings`, ووثائق المستخدمين التجريبية. المتبقي في قاعدة البيانات هو `users/M9voBtHHMDWIPCa7Ws1mrJvtuBb2` فقط بصلاحية `teacher`. غرفك الحقيقية أنشئها من `/rooms`.

---

## ٩) استكشاف أخطاء
| العرض | السبب | الحل |
|---|---|---|
| `تعذّر فتح الغرفة` / `permission-denied` | القواعد مش منشورة | انشر `deploy/firebase/firestore.rules` |
| `firebase deploy` 403 على serviceusage | الحساب مش عضو في المشروع | استخدم حساب له صلاحية أو امنح `Service Usage Consumer` + `Firebase Admin` |
| `auth/operation-not-allowed` | Anonymous أو Google مش مفعّل | فعّلهم من Sign-in method |
| `auth/unauthorized-domain` | الدومين مش في Authorized domains | أضف `localhost` / دومين النشر |
| أدوات المعلم مش ظاهرة | الـ UID مش ليه `role=teacher` | راجع `users/<uid>` |
| الطالب فاضي في غرفة الانتظار | مفيش موافقة من مالك الغرفة | افتح «القبول» عند المعلم ووافق على الطالب |
| الصوت/الصورة مش بيوصل | الشبكة محتاجة TURN | أضف TURN (Cloudflare مجاني) |
