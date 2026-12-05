# تقرير سبيل ميت النهائي

## الهدف والقرار الحالي
منصة اجتماعات بعلامة سبيل بس: صفر واجهة أو شعار أو لون أو نص بتاع طرف ثالث. كل المرئيات (الهيدر، الأدوات، الدردشة، المشاركون، البلاطات، غرفة الانتظار، السبورة، ردود الفعل) مرسومة بتاع سبيل: RTL، Cairo، Baby Blue `#8FD3FF`، Matte Black `#121212`، جوال + PWA.

الوضع الافتراضي هو **`p2p`**: صوت/صورة/شاشة من المتصفح للمتصفح عبر WebRTC. Firebase بس للإشارات والحضور والشات وأوامر المعلم والقبول والسبورة وردود الفعل.
السبب: **مجاني ١٠٠٪، بدون كريتيد كارد، بدون سيرفر وسائط، بدون دقائق محسوبة، بدون جهاز شغّال ٢٤/٧، وبدون أي UI طرف تالت**. مناسب لـ ٢–٦ طلاب.

---

## الملفات المعدّلة / الجديدة والسبب

| الملف / المجلد | الحالة | السبب |
|---|---|---|
| `src/hooks/useP2PMeeting.ts` | جديد/معدّل | طبقة WebRTC mesh: تفاوض offer/answer/ICE عبر Firestore، صوت/كاميرا/شاشة خام، شات، رفع يد، كتم الجميع، طرد، منح مدير، منح Presenter، وتنظيف الحضور. أضفنا حظر Presenter داخل الـ hook نفسه، ومنعنا حذف حضور المطرود من جهة المعلم عشان ما يحصلش race مع أمر الطرد. |
| `src/components/meet/P2PStage.tsx` | جديد | بلاطات الفيديو وشاشة المقدّم من `MediaStream` خام — بدون iframe أو شعار طرف ثالث. |
| `src/pages/MeetPage.tsx` | معدّل | مسار `/meet/:slug` العام، بوابة الاسم، ربط الـ hooks، غرفة الانتظار، السبورة، ردود الفعل، لوحة القبول، وإرجاع المطرود لغرفة الانتظار. كل الـ hooks بتتستدعى بدون شرط. |
| `src/hooks/useMeetingIdentity.ts` | جديد/معدّل | `?name=Ahmed` يدخل مباشرة، غير كده حقل «اكتب اسمك» + «دخول»، حفظ الاسم في `localStorage`، افتراضي `Sabeel Student`، وإزالة `?jwt=` فوراً. |
| `src/components/meet/{JoinGate,MeetHeader,MeetToolbar,ChatPanel,ParticipantsPanel,Panel,MeetBrand,DemoStage,LiveKitStage,copy.ts}` | جديد/معدّل | الواجهة السكربتة بالكامل. الأدوات: ميكروفون، كاميرا، مشاركة، رفع يد، شات، مشاركون، ردود فعل، سبورة، قبول، ملء شاشة، مغادرة. أدوات المعلم مخفية عن الطالب. |
| `src/hooks/useRooms.ts` + `src/pages/RoomsPage.tsx` | جديد | غرفة ثابتة لكل فصل: slug واحد `m-XXXXX`، رابط خاص ثابت `/meet/<slug>` يُستخدم في كل حصة، نسخ الرابط، ومنع تكرار slug. الاستعلام بحقل واحد فقط عشان ما يحتاجش composite index. |
| `src/services/roles.ts` | جديد | أدوار `teacher` / `admin` بحروف صغيرة + UID المالك الدائم `M9voBtHHMDWIPCa7Ws1mrJvtuBb2`؛ القواعد تعتمد على الـ UID مش على واجهة العميل. |
| `src/hooks/useRoomAccess.ts` + `src/components/meet/{WaitingRoom,AdmissionsPanel}.tsx` | جديد | بوابة انتظار قبل الاتصال: الطالب بيستنى، والمالك/المسؤول بيوافق أو يرفض. القبول مش بس واجهة — `firestore.rules` تمنع إنشاء مشارك/إشارة/شات/سبورة/رد فعل قبل الموافقة. الطرد يرجّع الطالب لحالة الانتظار. |
| `src/hooks/useWhiteboard.ts` + `src/components/meet/WhiteboardPanel.tsx` | جديد | سبورة تعاونية: إحداثيات normalized، ألوان، ممحاة، تراجع للمستخدم، ومسح الكل للمالك/المسؤول بس. |
| `src/hooks/useReactions.ts` + `src/components/meet/ReactionLayer.tsx` | جديد | إيموجيات متحركة 👏 ❤️ 😂 😮 🎉 👍 🤔 ✋ بمعدل محدد، قائمة مسموح بها في القواعد، وحذف تلقائي بعد ٢٫٦ ثانية عبر `expiresAt` يفحصه الخادم. |
| `src/pages/ApplyTeacherPage.tsx` + `src/pages/AdminPage.tsx` | جديد | طلب صلاحية معلم من Google sign-in، ثم موافقة المسؤول على `teacherRequests/{uid}` وتحديث `users/{uid}.role = teacher` + سجل تدقيق. |
| `src/App.tsx` + `src/components/layout/Sidebar.tsx` + `src/pages/DashboardPage.tsx` | معدّل | مسارات `/rooms` و`/apply-teacher` و`/admin`، روابط التنقل، واختصار «غرفي الثابتة» في الداشبورد. |
| `src/services/jitsi/config.ts` + `types.ts` | معدّل | إضافة وضع `p2p`، حقولPresenters/التيارات، `getInviteUrl()`، وتطبيع slug. |
| `deploy/firebase/firestore.rules` | جديد/معدّل | مصدر الحقيقة للأمان: الأدوار، ملكية الغرفة، غرفة الانتظار، أوامر الإدارة، السبورة، ردود الفعل، ومنع تصعيد الصلاحية. |
| `firebase.json` + `.firebaserc` | جديد | يوجّه `firebase deploy --only firestore:rules` للملف الصحيح والمشروع `sabeel-meet`. |
| `firebase-applet-config.json` + `.env.local` + `.env.example` | معدّل | ربط المشروع `sabeel-meet`، تفعيل `VITE_SABEEL_MEDIA_MODE=p2p`، مفاتيح الويب، وإعدادات LiveKit القديمة محفوظة لكن غير مفعّلة. |
| `src/context/AppContext.tsx` + `demoData.ts` + `src/lib/firebase.ts` | معدّل/جديد | بيانات تجريبية، جلسة Google/Anonymous، création تلقائية لـ `users/{uid}` بドور `Student`، ودالة الحصول على ID token. |
| `src/hooks/{useLocalMeeting,useJitsiMeeting,useLiveKitMeeting}.ts` + `server/livekit-token.mjs` + `deploy/{livekit,jitsi,selfhost}/*` | محفوظة | بدائل وسائط قديمة للرجوع لها؛ مش مفعّلة في الوضع الحالي. |
| `index.html`, `src/index.css`, `public/*`, `package.json`, `vite.config.ts`, `wrangler.jsonc` | معدّل/جديد | هوية سبيل، Cairo، PWA، permission policy، حزم WebRTC، `@keyframes sabeel-float`، وإصلاح تعارض `esbuild`. |
| `README.md`, `deploy/firebase/README.md`, `SABEEL_REPORT.md` | معدّل | دليل التشغيل والإعداد والتقرير النهائي. |

> ملاحظة: لم يتم حذف أي ملف قديم؛ البدائل موجودة لكنها غير مفعّلة.

---

## المتطلبات الإضافية (Backend / Environment)

1. **Firebase project `sabeel-meet`** — Web config موجود في `firebase-applet-config.json` و`.env.local`.
2. **Authentication:** Google وAnonymous مفعّلان، و`localhost` + `sabeel-meat.sabeelacademy8.workers.dev` مضافان في **Authorized domains**.
3. **Firestore `(default)`**: محتوى `deploy/firebase/firestore.rules` منشور مباشرةً على `sabeel-meet` (آخر نشر اليوم ١:٢٣ ظهراً، Ruleset `fd46979e-84d8-439c-9a72-2149a5992b52`) ومفيش تغييرات غير منشورة.
4. **المعلم الدائم:** `users/<UID>.role = "teacher"` بحروف صغيرة. UID المعلم الحالي: `M9voBtHHMDWIPCa7Ws1mrJvtuBb2` (بريد `prnccrft@gmail.com`)، ومعامل كـ admin في القواعد والعميل.
5. **غرف ثابتة:** أنشئ الغرفة من `/rooms` بحساب معلم؛ المالك يُخزّن في `rooms/<room>.ownerId`. الرابط النهائي هو `window.location.origin + /meet/<slug>`.
6. **نشر الويب (تم):** Cloudflare Worker `sabeel-meat` على **`https://sabeel-meat.sabeelacademy8.workers.dev/`**، بدون Worker API وبدون `main` (مفيش أي token server أو LiveKit/Jitsi metadata مكشوف). الرابط العام `/meet/<slug>` شغّال كـ SPA fallback.
7. **TURN (اختياري):** STUN من Google وCloudflare مفعّل. على شبكات مقيدة أضف TURN (Cloudflare مجاني ١٠٠٠ جيجا/شهر).
8. **لا يوجد سيرفر وسائط، لا token server مطلوب، لا دقائق، لا بطاقة، لا جهاز ٢٤/٧** في وضع `p2p`.

---

## التشغيل والاختبار

```powershell
cd 'D:\درافتات المشروع\Sabeel meeting\sabeel-meet'
& 'C:\Program Files\nodejs\npm.cmd' install
& 'C:\Program Files\nodejs\npm.cmd' run lint
& 'C:\Program Files\nodejs\npm.cmd' run build
& 'C:\Program Files\nodejs\npm.cmd' run dev
```

ثم:
- `http://localhost:3000/meet/math?name=Ahmed` → دخول مباشر.
- `http://localhost:3000/meet/math` → حقل الاسم ثم «دخول».
- `/rooms` → إنشاء غرفة ونسخ الرابط الثابت.
- `/apply-teacher` → طلب صلاحية معلم؛ `/admin` بحساب المسؤول → موافقة/رفض.
- اختبار حقيقي لازم بـ **هويتين منفصلتين**: Incognito أو جهاز تاني أو بروفايل Chrome مختلف. تابين في نفس البروفايل بيشاركوا نفس جلسة Anonymous.
- المعلم يفتح «المشاركون» → منح Presenter / منح مدير / طرد / كتم الجميع.
- الطالب يطلب الدخول ← المعلم يوافق من «القبول» ← الشات/السبورة/الردود توصل للطرفين ← الطرد يرجّع الطالب للانتظار.
- فحص القواعد بعد النشر: طالب بيكتب `role=teacher` في `users/{uid}` لازم يرفض (403)، وقراءة قائمة `users` لطالب لازم ترفض (403)، وإنشاء reaction/board/waiting قبل الموافقة لازم يرفض (403).

---

## اللي اتأكد منه فعلاً

- ✅ `npm run lint` و`npm run build` ناجحان بعد إصلاح تحذير `__dirname` في `vite.config.ts`. التحذير الوحيد المتبقي: حجم chunk أكبر من ٥٠٠ كيلو (غير حرج).
- ✅ قواعد `firestore.rules` اتأكد من صحتها النحوية بالـ Firestore Emulator، و**اتنشرت مباشرة على `sabeel-meet`** (Ruleset `fd46979e-84d8-439c-9a72-2149a5992b52`) ومفيش unpublished changes في Console.
- ✅ فحوص REST حيّة بعد النشر: قراءة قائمة `users` مرفوضة (403)، تصعيد `role` لنفس الـ UID مرفوض (403)، القبول/الدخول/`board`/`reactions`/`commands` قبل الموافقة مرفوضة (403)، ودخول بعد موافقة المالك مسموح (200)، self-approval وطرد غير مصرّح به مرفوضان.
- ✅ واجهة بوابة الدخول، الهيدر، الأدوات، الشات، المشاركون، ردود الفعل، السبورة، لوحة القبول — كلها سكربتة بتاعة سبيل، بدون أي iframe أو شعار طرف ثالث.
- ✅ `?name=Ahmed` دخل مباشرة، والغرفة بفتح حتى لو المتصفح رفض إذن الكاميرا/الميكروفون.
- ✅ إصلاح عيب حقيقي: `labels: undefined` كان بيرفض إشارة الـ answer في Firestore؛ دلوقتي `publishLabels` بيرجع `{}`.
- ✅ تقوية `kick`: المعلم ما يمسحش حضور المطرود بنفسه؛ أمر الطرد هو اللي بيوصل، وعميل المطرود بيمسح حضوره في التنظيف.
- ✅ منع مشاركة الشاشة داخل الـ hook لغير Presenter، مش بس في الواجهة.
- ✅ غرف `useRooms` بقت بدون `orderBy` مركّب؛ الترتيب على العميل، فما يحتاجش Firestore composite index.
- ✅ قواعد الحذف اشتدّت: حذف رد الفعل/السبورة للمؤلف أو المالك/المسؤول أو بعد انتهاء مدة الإيموجي.
- ✅ اختبارات على تابين بهويتين: عدد المشاركين ٢، وصول الشات، رفع اليد، منح Presenter، كتم الجميع، طرد، وأدوات المعلم.
- ✅ صلاحية المعلم ظهرت في المتصفح المسجّل بحساب المعلم (أدوات المعلم + شارة مقدّم).
- ✅ **النشر العام:** `wrangler deploy --name sabeel-meat` نجح، والجذر + `/meet/:slug` + `/rooms` + manifest + الأصول الم hashed كلها ترجع 200. الـ Worker بقى static-only (بدون `main` وبدون ملف Worker)، فمفيش endpoint لأي توكّن خارجي.
- ✅ **الدومين المصرّح به:** `sabeel-meat.sabeelacademy8.workers.dev` مضاف في Firebase Authentication → Authorized domains.
- ✅ **تسجيل Google:** Google provider مفعّل، والدخول نجح على الرابط العام بالـ popup وبإعادة توجيه الصفحة بحساب المعلم. أضفنا fallback لـ `auth/popup-blocked`، وتجاهل `login_hint` غير الصالح، وإظهار كود الخطأ الفعلي بدل رسالة عامة.
- ✅ **تنبيه الطلبات:** مستمع عام في `WaitingAlertsProvider` بيراقب غرف المعلم، ويعمل نغمة Web Audio + بطاقة عائمة + إشعار سطح مكتب اختياري عند كل طلب انضمام جديد. اتاختبر بإنشاء طلب فعلي وظهر التنبيه عند المعلم.
- ✅ **الوايت بورد:** أرضية بيضاء، أدوات قلم/يد/ممحاة، تكبير/تصغير/إعادة ضبط، والإحداثيات لسه موحّدة بين كل المشاركين.
- ✅ **تحسين الإرسال:** طلب الميكروفون والكاميرا منفصلين، تفعيلهما تلقائياً بعد السماح، رسالة خطأ وزر إعادة محاولة، TURN fallback للـ NAT، وإصلاح تماثل وسوم المسارات (audio/video/screen) بين الطرفين، ونجاة الاتصال بعد ICE restart.
- ✅ **اختبار الرابط العام:** فتح `/meet/demo?name=PublicStudent` عرض غرفة الانتظار، تغيير الحالة `waiting` → `approved` أدخل الطالب، الشات اتبعت، السبورة كتبت stroke في Firestore، ورد الفعل 🎉 ظهر — بلا أخطاء Console.
- ✅ **تنظيف بيانات الاختبار:** حذفت `rooms/sabeel_demo`، `meetRooms/sabeel_demo`، `meetRooms/sabeel_ruleprobe`، `meetRooms/sabeel_finalcheck` مع مجموعة `participants` التابعة لها، ومجموعة `settings`، ووثائق المستخدمين التجريبية. المتبقي في Firestore هو `users/M9voBtHHMDWIPCa7Ws1mrJvtuBb2` فقط بحالة `role: teacher`.

### اللي يحتاج تأكيد من جهازك أنت
- افتح الرابط العام باسمك وجرّب الميكروفون والكاميرا ومشاركة الشاشة؛ صلاحيات الوسائط في متصفح الاختبار كانت مرفوضة، فالصوت/الصورة الفعليين محتاجين جهازك.
- للاختبار بين طالبين استخدم Incognito/بروفايل تاني أو جهاز تاني؛ تابين في نفس البروفايل بيشاركوا نفس جلسة Anonymous.
- أنشئ غرفك الفعلية من `/rooms` بحساب المعلم وانسخ الرابط الثابت؛ الرابط التجريبي `demo` اتمسح بعد الاختبار.

---

## الحدود / الملاحظات
- P2P ممتاز لـ ٢–٦ طلاب. بعد ~٨ كل جهاز بيرفع لكل جهاز والأداء هيقل؛ وقتها محتاج SFU (Cloudflare Realtime).
- مشاركة الشاشة للمقدّم فقط. المعلم يبدأ Presenter، ويقدر يمنحها لطالب. الطالب العادي ما يقدرش يرفع شاشة.
- تحكم الطالب في شاشة المعلم عن بعد (زي AnyDesk) مستحيل في متصفح نقى.
- التسجيل مخفي — مفيش Egress/تخزين حقيقي.
- مفيش عدّاد دقائق، مفيش بطاقة، مفيش جهاز شغّال.
- صلاحية Presenter/Moderator الممنوحة داخل الحصة مش بتفضل بعد إعادة التحميل؛ الدور الدائم من `users/{uid}.role`.
- القواعد بتسمح للمالك/المسؤول بس بكتابة أوامر الإدارة؛ العميل مش قادر يزوّد صلاحيته.
- الحالة دي تخص الوضع `p2p`؛ LiveKit/Jitsi/demo محفوظة كبدائل وغير مفعّلة.
