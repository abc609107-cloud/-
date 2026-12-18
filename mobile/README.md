# تطبيق سِكّة Android

هذا مجلد مستقل لتطبيق Android. لا يغيّر ملفات الموقع أو إعدادات Cloudflare Worker أو قاعدة D1.

## الوضع الحالي
- التطبيق يستخدم Capacitor.
- معرّف التطبيق: `com.sekka.auto`.
- اسم التطبيق: `سِكّة`.
- عنوان الخدمات الحالي: `https://worker.abc609107.workers.dev/`.
- التطبيق يتصل بالموقع المنشور؛ لا يتم إنشاء قاعدة بيانات ثانية.

## بناء APK محلياً
المتطلبات: Node.js LTS وAndroid Studio مع Android SDK.

```bash
cd mobile
npm install
npx cap add android
npx cap sync android
npx cap open android
```

من Android Studio اختر Build > Build Bundle(s) / APK(s) > Build APK(s).

## ملاحظة مهمة
هذا إصدار تغليف أولي آمن للموقع الحالي داخل تطبيق Android. لا ينشر تغييرات على Worker ولا يغيّر الفرع main. تطوير واجهات تشخيص أصلية بالكامل وربطها المباشر بالـ API مرحلة تالية بعد اختبار التطبيق والتأكد من دعم تدفقات الحماية (Turnstile) داخل WebView.
