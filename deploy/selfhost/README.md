# سبيل ميت — وسائط بلا حدود ومجانية بالكامل (استضافة ذاتية)

دي الطريقه الوحيدة اللي **مفيهاش أي ليميت دقائق** و**بدون كريتيد كارد**: تركّب خادم LiveKit مفتوح المصدر عندك، وتعرّضه بالإنترنت عبر **Cloudflare Tunnel** (مجاني). المتصفح هيستخدم نفس كود سبيل — مفيش أي واجهة أو شعار لطرف تالت.

> لازم يكون عندك كمبيوتر/سيرفر شغّال وقت الحصة. الدقائق هنا بلا حد؛ الحد الوحيد هو سرعة الإنترنت وCPU الجهاز.

---

## ١) ثبّت LiveKit (٥ دقائق)

1. ثبّت **Docker Desktop** (مجاني للاستخدام الشخصي) من https://www.docker.com/products/docker-desktop/
2. في PowerShell داخل المجلد ده:

```powershell
Copy-Item livekit.yaml.example livekit.yaml
notepad livekit.yaml
```

ولّد مفتاحين عشوائيين وبدّل بهم `REPLACE_WITH_API_KEY` و`REPLACE_WITH_API_SECRET`:

```powershell
-join ((48..57 + 97..102) | Get-Random -Count 32 | ForEach-Object { [char]$_ })
```

3. شغّل الخادم:

```powershell
docker compose up -d
```

اختبره محلياً: `http://localhost:7880` هيرد (حتى لو صفحة فاضية) — يعني الخادم شغال.

---

## ٢) اعمل رابط عام بدون بطاقة (Cloudflare Tunnel)

### الخيار (أ) — دومين عندك (مستقر، موصى به)
1. اضف دومينك على Cloudflare (مجاني) واعمل **Tunnel** من `dash.cloudflare.com → Zero Trust → Networks → Tunnels`.
2. انسخ الـ token، واعمل توجيه (Public Hostname):
   - Hostname: `livekit.your-domain.example`
   - Service: `HTTP` → `localhost:7880`
3. شغّل cloudflared على نفس الجهاز:

```powershell
cloudflared tunnel run <TUNNEL_NAME>
```

### الخيار (ب) — بدون دومين (تجربة سريعة)
```powershell
cloudflared tunnel --url http://localhost:7880
```
هيديك رابط `https://xxxx.trycloudflare.com`. **`VITE_LIVEKIT_URL` هيبقى `wss://xxxx.trycloudflare.com`**. الرابط بيتغيّر لما تعمل restart — كويس للاختبار بس مش للإطلاق.

---

## ٣) اربط سبيل بالخادم

عدّل `.env.local` في جذر المشروع:

```env
VITE_SABEEL_MEDIA_MODE=livekit
VITE_LIVEKIT_URL=wss://livekit.your-domain.example
VITE_LIVEKIT_TOKEN_URL=/api/livekit-token

# نفس القيم اللي حطيتها في livekit.yaml
LIVEKIT_API_KEY=your_random_key
LIVEKIT_API_SECRET=your_random_secret
LIVEKIT_TOKEN_PORT=8787

# أدوات المعلم: إيميلات موثّقة بس
FIREBASE_WEB_API_KEY=AIzaSyAD5-W_Xqg13kVjHFOEwRDRZ-yjqU8uhuY
SABEEL_TEACHER_EMAILS=teacher@sabeel.example
```

ثم شغّل اتنين terminals في جذر المشروع:

```powershell
npm run dev
npm run livekit:token
```

---

## ٤) إيه المتغير اللي بيخلّيها "بلا حدود"؟

السيرفر عندك: مفيش عدّاد دقائق ولا فاتورة. التكلفة = صفر. لازم بس:
- الجهاز يفضل شغال، والـ Docker container يفضل `Up` (راقبه بـ `docker ps`).
- Well-known ports مفتوحة للـ tunnel (cloudflared بيعمل connection outward — مفيش port forwarding فيRouter).
- لو الطلاب من خارج الشبكة، استخدم الخيار (أ) عشان الرابط ثابت.

---

## ٥) الأمان (مهم قبل أي إطلاق)

- سيرفر التوكن بيتحقق من **Firebase ID token** قبل ما يدي دور المعلم — `?role=teacher` في الرابط ملوش تأثير.
- أدوات الطرد/الكتم/منح المدير بتتحقق من الإيميل في `SABEEL_TEACHER_EMAILS`.
- سجّل الأحداث في `sabeel-audit.log` (أو KV في الإنتاج).
- راجع `deploy/livekit/README.md` و`SABEEL_REPORT.md` للنشر على Cloudflare Workers.

---

## ٦) استكشاف أخطاء

| العرض | السبب | الحل |
|---|---|---|
| `Could not join the meeting room` | `VITE_LIVEKIT_URL` غلط أو الـ tunnel واقف | جرّب `wss://...` في المتصفح، وتأكد `docker ps` |
| الصوت/الصورة مش بيوصل | TURN مش متعرّف | أضف TURN (Cloudflare TURN مجاني ١٠٠٠ جيجا) في `livekit.yaml` |
| `token HTTP 401` | Firebase token غير موثّق | سجّل دخول Google بحساب Verified، أو استخدم «دخول تجريبي» للاختبار |
| أدوات المعلم مش ظاهرة | الإيميل مش في `SABEEL_TEACHER_EMAILS` | أضفه وأعد تشغيل سيرفر التوكن |

> لو حابب ترجع لـ LiveKit Cloud (أسهل بس بـ ٥٬٠٠٠ دقيقة): غيّر `VITE_LIVEKIT_URL` و`LIVEKIT_API_*` بالقيم القديمة في `.env.local`.
