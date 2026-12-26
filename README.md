# IKIU GeoTV — تلویزیون اینترنتی انجمن علمی زمین‌شناسی دانشگاه بین‌المللی امام خمینی (ره)

Official Internet Television of the Geological Sciences Student Association, Imam Khomeini International University.

## معماری پروژه (تفکیک Frontend و Backend)

این پروژه از دو بخش مجزا تشکیل شده است:

### ۱. بخش Frontend (قابل انتشار روی GitHub Pages)
- ساخته شده با **React + TypeScript + Vite + Tailwind CSS**
- مسیریابی داخلی مبتنی بر Hash (`#/schedule`, `#/archive`, ...) برای جلوگیری از خطای 404 پس از Refresh در GitHub Pages
- شامل فایل `.nojekyll` و تنظیم مسیر پایه از طریق `VITE_BASE_PATH`
- در صورتی که به یک سرور Backend متصل نباشد، رابط کاربری وارد **حالت پیش‌نمایش ایستا (Static Preview)** می‌شود (صفحه اصلی، پلیر دمو، جدول و آرشیو عمومی بدون خطا اجرا می‌شوند و برای بخش‌های نیازمند سرور پیام شفاف نمایش داده می‌شود).

### ۲. قابلیت‌های نیازمند Backend (نیازمند سرور Node.js / Express)
قابلیت‌های زیر به سرور دائماً فعال (`server.ts`) نیاز دارند و صرفاً با میزبانی ایستای GitHub Pages قابل اجرا نیستند:
- **جدول پخش مرکزی و مشترک (24/7 Server Clock Sync)** به وقت تهران بین همه مخاطبان
- **پنل مدیریت، مدیریت برنامه‌ها و جابه‌جایی جدول پخش**
- **ذخیره و مدیریت اطلاعات منابع بین‌المللی و بخش «کشف برنامه‌های جدید»**
- **مدیریت کاربران، احراز هویت مدیران و ذخیره پیام‌های فرم «ارتباط با ما»**
- **ترجمه خودکار، تولید زیرنویس دوزبانه علمی و دوبله صوتی هم‌زمان فارسی** (مبتنی بر `GEMINI_API_KEY` و `ffmpeg` در سمت سرور)
- **موتور پخش مرکزی HLS / LL-HLS و ثبت خطاهای پخش**

## متغیرهای محیطی (Environment Variables)

### متغیرهای سمت سرور (Backend)
- `GEMINI_API_KEY` *(الزامی برای ترجمه خودکار، زیرنویس دوزبانه و دوبله فارسی)*
- `YOUTUBE_API_KEY` *(اختیاری برای جست‌وجوی مستقیم کانال‌های YouTube در پنل مدیریت)*
- `ALLOWED_ORIGIN` *(اختیاری — مبدأ مجاز GitHub Pages برای درخواست‌های CORS، مثلاً `https://username.github.io`)*
- `APP_URL` *(آدرس دامنه سرور میزبان)*
- `PORT` *(پورت سرور، پیش‌فرض `3000`)*

> هیچ کلید محرمانه یا رمز عبوری در کد Frontend قرار داده نمی‌شود و فایل `.env` به همراه پوشه `data/` در `.gitignore` مستثنا شده‌اند.

### متغیرهای سمت کلاینت (Frontend / GitHub Actions)
- `VITE_BASE_PATH`: مسیر پایه پروژه هنگام Build (در GitHub Actions به‌صورت خودکار برابر `/<repo-name>/` تنظیم می‌شود)
- `VITE_API_BASE_URL`: آدرس کامل سرور Backend در صورت میزبانی جداگانه Frontend روی GitHub Pages (مثلاً `https://api.example.com`)

## اجرای محلی (Full-Stack)

```bash
npm install
cp .env.example .env
# مقدار GEMINI_API_KEY را در .env تنظیم کنید
npm run dev
```

## ساخت نسخه انتشار (Build)

```bash
npm run lint
npm run build
```
