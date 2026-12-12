# Inno Robot — النسخة المبسّطة

الموقع فيه ثلاث حاجات بس:

1. **وجه الروبوت** (ملء الشاشة).
2. **زرار الاتصال بالروبوت عن طريق البلوتوث** (Web Bluetooth / BLE).
3. **فحص واجهة الـ AI**: بيبعت طلب صغير حقيقي للمزوّد ويقولك شغّالة ولا لا (وبتاخد كام ms).

## المحادثة الصوتية

- زرار **ابدأ محادثة**: إنّو يرحّب بيك، بعدين يسمعك، يسأل الـ AI، ويرد عليك بصوت كيوت، ويكرر كده لحد ما تدوس **إنهاء المحادثة** (فوق) فيقول مع السلامة.
- الشات: `/api/chat` بيستخدم نفس `AI_API_KEY` / `AI_MODEL` / `AI_BASE_URL`.
- الصوت: `/api/tts` بيستخدم Gemini TTS بنفس المفتاح. اضبط `GEMINI_TTS_MODEL` و `GEMINI_TTS_VOICE` (جرّب Leda / Zephyr / Aoede). لو خدمة الصوت فشلت بيرجع لصوت المتصفح تلقائياً.
- الاستماع (Speech Recognition) شغّال على Chrome / Edge بس.

## لوحة التحكم (/admin)

بتعلّم إنّو من غير ما تلمس الكود أو تعمل Deploy:

1. افتح `https://موقعك/admin` وادخل بـ `ADMIN_PASSWORD`.
2. **رفع ملفات**: PDF (لحد 4MB)، عروض `.pptx` (النص والصور الكبيرة اللي جواها)، Word، نصوص، وصور. الصور بتتصغّر في المتصفح قبل الرفع، وGemini بيوصفها بالعربي لوحده.
3. **تعليمات إنّو**: شخصيته وقواعده.
4. **الصور**: صلّح الوصف والكلمات المفتاحية بإيدك لو الـ AI غلط. الصور بتظهر جنب الوش لما حد يسأل عنها.
5. **مسح** أي ملف أو صورة وإنّو ينساها فوراً.

التخزين في Postgres (Neon): حط `DATABASE_URL` و `ADMIN_PASSWORD` في `.env.local` ولاحقاً في Vercel → Environment Variables. الجداول بتتعمل لوحدها.

## التشغيل

```bash
npm install
cp .env.example .env.local     # وحط AI_API_KEY (و AI_MODEL / AI_BASE_URL لو مختلفين)
npm run dev
```

افتح http://localhost:3000

## ملاحظات على البلوتوث

- بيشتغل على **Chrome / Edge** (أندرويد والكمبيوتر). **مش بيشتغل على iPhone/Safari**.
- لازم الموقع يتفتح من `https://` أو `localhost`.
- الروبوت لازم يكون بيعمل Advertise لـ BLE: ارفع `firmware/inno_robot_ble/inno_robot_ble.ino` على الـ ESP32
  (بيظهر باسم `INNO-01`). الفيرموير القديم كان Wi-Fi بس ومفيهوش بلوتوث.

## فحص الـ AI

- المفتاح بيتقري من السيرفر بس (`AI_API_KEY`) ومش بيتبعت للمتصفح.
- أي مزوّد متوافق مع OpenAI شغّال (OpenAI / OpenRouter / Groq / Azure…) عن طريق `AI_BASE_URL`.

## الرفع على Vercel

1. ارفع المجلد على GitHub (من غير `.env.local` — متجاهل في `.gitignore`).
2. في Vercel: **Add New → Project** واختار الريبو (Framework بيتعرّف لوحده: Next.js).
3. قبل أو بعد أول Deploy: **Settings → Environment Variables** وضيف:
   - `AI_API_KEY` = المفتاح بتاعك
   - `AI_MODEL` = اسم موديل Gemini زي ما هو في Google AI Studio
   - `DATABASE_URL` = رابط Neon، و `ADMIN_PASSWORD` = كلمة سر اللوحة
   - `AI_BASE_URL` = `https://generativelanguage.googleapis.com/v1beta/openai`
   وحدد Production (و Preview لو عايز).
4. أي تغيير في المتغيرات محتاج **Redeploy** عشان يتطبق.
5. افتح الرابط `https://…vercel.app` من Chrome — البلوتوث بيشتغل لأن Vercel بيدّيك https.
