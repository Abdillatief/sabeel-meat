# سبيل ميت — خلفية وسائط مجانية دائمة (Jitsi)

> 💡 لو مش عايز كريتيد كارد ولا VM: استخدم `deploy/livekit/README.md`. LiveKit Cloud Build مجاني بالإيميل فقط وواجهة سبيل بالكامل. الدليل ده لسه متاح لو حابب استضافة ذاتية كاملة.

الحل هنا: **Jitsi مستضاف ذاتياً** على سيرفر مجاني للأبد، مع تخصيص الشعار والواتermark **على السيرفر نفسه** (مش تغطية بـ CSS). كود التطبيق جاهز — بس نضبط 3 متغيرات.

## ليه ده الحل؟
- `meet.jit.si` يمنع التضمين ويحتاج حساب للمنشئ وينتهي بعد 5 دقائق → مستحيل يعمل كميتينج سبيل.
- JaaS (8x8) مجاني بس حتى 25 مستخدم نشط/شهر → محدود.
- الاستضافة الذاتية: مجاني فعلياً، بلا حد مستخدمين، وتحكم كامل في العلامة التجارية.

## 1) السيرفر (مجاني للأبد)
1. سجّل في Oracle Cloud Free Tier: https://www.oracle.com/cloud/free/ (بطاقة مطلوبة للتحقق فقط، بدون خصم).
2. Compute → Instances → Create instance:
   - Shape: `VM.Standard.A1.Flex` (Ampere ARM)، 2 OCPU / 12 GB.
   - Image: Ubuntu 24.04 (مش Minimal).
   - اضف SSH public key واترك الشبكة الافتراضية.
   - لو ظهر `Out of host capacity` جرّب availability domain تاني أو بعد ساعات.
3. افتح المنافذ في **Oracle VCN security list** (subnet → security list → ingress):
   - TCP `80`، TCP `443`، UDP `10000` (وسائط Jitsi).
4. افتح نفس المنافذ في جدار السيرفر:
   ```bash
   sudo iptables -I INPUT -p tcp --dport 80 -j ACCEPT
   sudo iptables -I INPUT -p tcp --dport 443 -j ACCEPT
   sudo iptables -I INPUT -p udp --dport 10000 -j ACCEPT
   sudo apt-get install -y iptables-persistent
   ```

## 2) نطاق مجاني
- من https://www.duckdns.org اختر اسماً مثل `sabeel-meet.duckdns.org` ووجّهه لـ IP السيرفر.
- حدّث الـ IP تلقائياً بـ cron:
  ```bash
  crontab -e
  */5 * * * * curl -fsS "https://www.duckdns.org/update?TOKEN&domains=sabeel-meet&ip=" >/dev/null 2>&1
  ```

## 3) تثبيت Jitsi المُبيّض
انسخ مجلد `deploy/jitsi` للسيرفر ثم:
```bash
cd deploy/jitsi
bash setup.sh sabeel-meet.duckdns.org admin@example.com https://sabeel-app.example.com
```
السكربت يثبّت Docker، يجلب stacking الرسمي، يولّد كلمات المرور، ينشئ مجلدات الإعداد، ينسخ ملفات التخصيص، ويشغّل الحاويات. شهادة HTTPS تُissued تلقائياً عبر Let's Encrypt.

## 4) ربط تطبيق سبيل
في ملف `.env` بمجلد المشروع:
```env
VITE_SABEEL_MEDIA_MODE=jitsi
VITE_JITSI_DOMAIN=sabeel-meet.duckdns.org
VITE_JITSI_ROOM_PREFIX=sabeel
```
ثم `npm run build` وأعد نشر الواجهة. روابط الدخول تظل `/meet/math` وما شابه، والغرفة على Jitsi تصير `sabeel_math`.

## 5) تحقق
```bash
curl -fsS https://sabeel-meet.duckdns.org/interface_config.js | grep SHOW_JITSI_WATERMARK
curl -fsS https://sabeel-meet.duckdns.org/config.js | grep toolbarButtons
```
افتح `/meet/math?name=Ahmed&role=teacher` في المتصفح: لازم ما يظهرش أي شعار أو كلمة Jitsi، والدخول يتم بدون لوبي.

## ملاحظة عن Oracle ومجانية "الأبد"
Oracle قد يسترد الـ VM إذا ظل خاملاً 7 أيام (CPU/شبكة/ذاكرة أقل من 20%). غرفة Jitsi خاملة معظم الوقت، فAktiv مع keep-alive اختياري:
```bash
sudo apt-get install -y stress-ng
crontab -e
10 * * * * /usr/bin/stress-ng --cpu 1 --cpu-load 30 -t 600 >/dev/null 2>&1
```
ده بيشغّل 30% من نواة لمدة 10 دقائق كل ساعة، ويبقي الـ VM dentro حدود Always Free.

## استكشاف أخطاء
- لو الشعار لسه ظاهر: `docker compose -f jitsi-docker/docker-compose.yml restart web` ثم hard refresh.
- لو الدخول وقف في اللوبي: تأكد `ENABLE_LOBBY=0` و `ENABLE_AUTH=0` في `.env` وأعد `docker compose up -d`.
- راجع السجلات: `docker compose -f jitsi-docker/docker-compose.yml logs --tail 200 web`.
