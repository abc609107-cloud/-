# نشر سكة على Cloudflare Workers

## الملفات
- `sekka-worker.js`: واجهة الموقع وواجهات API في Worker واحد.
- `schema.sql`: إنشاء جداول D1 وإضافة قائمة بداية من الماركات والموديلات.
- `wrangler.toml`: إعداد ربط D1 (استبدل معرّف قاعدة البيانات).

## 1) إنشاء قاعدة D1
من Cloudflare Dashboard:
1. افتح Workers & Pages ثم D1 SQL Database.
2. أنشئ قاعدة باسم `sekka-db`.
3. افتح Console ونفّذ محتوى `schema.sql` بالكامل.
4. انسخ Database ID وضعه في `wrangler.toml` مكان `PUT_YOUR_D1_DATABASE_ID_HERE`.
5. في إعدادات Worker > Settings > Bindings أضف D1 Database:
   - Variable name: `DB`
   - Database: `sekka-db`

### توسعة الكتالوج (ماركات وموديلات وأكواد أعطال عامة)
بعد schema.sql و database_expansion.sql، شغّل `catalog_expansion.sql` في D1 Console. يمكن إعادة تشغيله بأمان. يضيف نحو 250 موديل في 42 ماركة (نطاقات سنوات تعريفية) و51 كود عطل OBD-II عام. المواصفات وجداول الصيانة الخاصة بكل موديل غير مضافة لأنها تحتاج مصدراً موثقاً.

## 2) إضافة مفتاح Gemini
من Worker > Settings > Variables and Secrets:
- أضف Secret باسم `GEMINI_API_KEY` وضع مفتاح Google AI Studio.
- اختياري: أضف متغير نصي `GEMINI_MODEL`، والقيمة الافتراضية في الكود `gemini-3.8-flash`.
لا تضع المفتاح في HTML أو GitHub أو ملف عام.

## تحديثات واجهة SEKKA (ديسمبر 2026)
- الواجهة تدعم التبديل بين العربية والإنجليزية مع اتجاه RTL/LTR وحفظ الاختيار على الجهاز.
- المساعد الذكي وبحث المواصفات وجدول الصيانة يجيبان باللغة المختارة.
- شجرة التشخيص تعرض تقدّم الخطوات وتتيح الرجوع وإعادة التشخيص، مع ترجمة الأسئلة والنتائج الأساسية.
- لوحة الإدارة على `/admin` أصبحت تدعم العربية والإنجليزية، وتتكيف مع شاشات الهاتف، مع تحسين إدخال رمز الإدارة وتنسيق التاريخ.
- هذه التحديثات لا تتطلب Migration جديدة ولا تغيّر جداول D1 الحالية.

## 3) النشر
1. ارفع `sekka-worker.js` كملف Worker أو انشره باستخدام Wrangler.
2. تأكد من وجود ربط D1 باسم `DB`.
3. افتح رابط Worker ثم اختبر `/api/health`.
4. افتح الصفحة واختبر تحميل الماركات ثم إنشاء طلب صيانة.

باستخدام Wrangler من جهازك:
```bash
npm install -g wrangler
wrangler login
wrangler d1 create sekka-db
# ضع database_id الذي ظهر لك داخل wrangler.toml
wrangler d1 execute sekka-db --remote --file=./schema.sql
wrangler deploy
```

## 4) تحديث كتالوج السيارات
الكتالوج الابتدائي قائمة بحث مختصرة، وليس قاعدة مواصفات فنية كاملة. لإضافة موديل أو نطاق سنوات:
```sql
INSERT INTO vehicle_models (make, model, year_from, year_to, engine_options, market)
VALUES ('Hyundai', 'Tucson', 2020, 2020, '["غير محدد","2.0 بنزين"]', 'مصر');
```
لا تضف سعة محرك أو فئة إلا بعد التحقق من نسخة السوق ورقم الشاسيه أو مصدر موثوق. لتغيير خيارات محرك سجل موجود:
```sql
UPDATE vehicle_models
SET engine_options='["غير محدد","2.0 بنزين"]'
WHERE make='Hyundai' AND model='Tucson' AND year_from=2020;
```

## نقاط مهمة قبل الإطلاق العام
- عدّل رقم واتساب `201067816535` في ملف Worker إلى الرقم التجاري الصحيح إن لزم.
- طلبات الصيانة تُحفظ في D1، وتتوفر لوحة إدارة على المسار `/admin` لعرض آخر 300 طلب وتغيير الحالة.
- حدود المساعد الذكي في النسخة الحالية: 20 عملية ذكاء اصطناعي لكل زائر يومياً، و60 عملية إجمالية للموقع يومياً. الحد الإجمالي منفصل عن حد الزائر، لكنه مضبوط حالياً كثابت في Worker وليس إعداداً قابلاً للتغيير من لوحة الإدارة. يعتمد عدّاد D1 على عمليات ذرية لكل مفتاح.
- كتالوج البداية يضم ماركات وموديلات شائعة فقط ونطاقات سنوات عامة؛ لا يمثل كل الفئات أو المحركات. لا تستخدمه لتأكيد توافق قطع الغيار أو تشخيص فني.
- أضف سياسة خصوصية وشروط استخدام ووسيلة لطلب حذف البيانات قبل استقبال بيانات عملاء على نطاق واسع.
- يوصى بإضافة Cloudflare Turnstile لمنع إساءة استخدام نموذج الطلب وواجهة المساعد.

## لوحة تحكم الإدارة

من Cloudflare Workers > Settings > Variables and Secrets أضف Secret باسم `ADMIN_TOKEN` بقيمة طويلة عشوائية (32 حرفاً أو أكثر). افتح `https://YOUR-WORKER-DOMAIN/admin` وسجّل الدخول بالرمز. لا تضع الرمز في ملفات المشروع أو تشاركه مع العملاء. تعرض اللوحة الطلبات وإحصاءاتها وتتيح تحديث الحالات.

إذا كانت قاعدة D1 قديمة ولا تحتوي عمود الحالة، نفّذ مرة واحدة: `ALTER TABLE service_requests ADD COLUMN status TEXT NOT NULL DEFAULT 'new';`

### مزوّد الذكاء الاصطناعي (Secrets في Cloudflare)
الخيار المجاني: GROQ_API_KEY من console.groq.com مع TAVILY_API_KEY من tavily.com. الموديل الافتراضي llama-3.3-70b-versatile ويمكن تغييره بمتغير GROQ_MODEL.
الخيار البديل: GEMINI_API_KEY من aistudio.google.com/apikey.
لو الاتنين موجودين يُستخدم Groq مع Tavily. لو مفتاح واحد فقط من (Groq, Tavily) موجود يُستخدم Gemini.


حدود الاستخدام الحالية (في الكود): PER_VISITOR=20 عملية ذكاء اصطناعي لكل زائر يومياً، PER_DAY=60 إجمالي يومياً، PER_REQUESTS=5 طلبات صيانة لكل زائر يومياً. الحد الإجمالي مستقل عن حد الزائر. تعديل الحدود يتم حالياً من ثوابت أول sekka-worker.js؛ لم تُنفذ بعد واجهة إعدادات إدارية لهذه الحدود.

Cloudflare Turnstile (اختياري، يمنع الروبوتات): من لوحة Cloudflare > Turnstile أنشئ Widget لدومين الموقع، ثم في Worker > Settings > Variables and Secrets أضف TURNSTILE_SITEKEY كمتغير نصي (Text) وTURNSTILE_SECRET كـ Secret. لو واحد منهم ناقص يبقى التحقق متوقف.

صفحة الخصوصية والشروط متاحة على /privacy ومربوطة من أسفل الصفحة الرئيسية.
