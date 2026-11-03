# دليل نشر بيئة الاختبار المعتمد (Coolify Staging Deployment Runbook)
## مشروع SINDEAN Doors ERP — حزمة النشر Phase Deployment-5

هذا المستند يمثل الدليل التشغيلي المعتمد لتجهيز ونشر نسخة Staging من نظام SINDEAN Doors ERP على خادم مستقل باستخدام منصة **Coolify** أو **Docker Compose**، مع الالتزام الصارم بمعايير الأمان وعزل البيانات.

---

### 1. نظرة عامة على معمارية النشر (Architecture Overview)

```mermaid
flowchart TD
    Client["متصفح العميل / شاشات المصنع (HTTPS)"]
    CoolifyProxy["Coolify Reverse Proxy (Traefik v3) + SSL"]
    
    subgraph Isolated_Docker_Network ["شبكة داخلية معزولة (sindean-staging-net)"]
        App["تطبيق SINDEAN Doors ERP\n(Node.js 22 / Express / tRPC)\nالمنفذ: 3000"]
        DB["قاعدة بيانات MySQL 8.0\n(utf8mb4 / skip-public-ports)\nالمنفذ: 3306 (داخلي فقط)"]
    end
    
    VolApp["مجلد المرفقات الدائم\n/app/uploads"]
    VolDB["مجلد قاعدة البيانات الدائم\n/var/lib/mysql"]
    
    Client -->|HTTPS / 443| CoolifyProxy
    CoolifyProxy -->|HTTP / 3000| App
    App -->|اتصال داخلي DNS: db:3306| DB
    App --- VolApp
    DB --- VolDB
```

#### المكونات الرئيسية:
1. **تطبيق Node.js مستقل (`app`):**
   - صورة Docker متعددة المراحل (`Dockerfile`) مبنية على `node:22-bookworm-slim`.
   - خادم Express مدمج مع حزمة واجهة المستخدم المنتجة عبر `pnpm build`.
   - محددات أمان نشطة افتراضياً: Rate Limiting مفعل، CORS مقيد بـ `ALLOWED_ORIGIN`.
   - فحص صحي مدمج `HEALTHCHECK` يتحقق دورياً من الاستجابة على `http://localhost:3000/`.
2. **قاعدة بيانات MySQL 8 مستقلة (`db`):**
   - لا يتم نشر منفذ MySQL للإنترنت أو للشبكة المحلية العامة. الاتصال محصور داخل شبكة Docker الداخلية.
   - تخزين دائم لملفات قاعدة البيانات عبر Docker Volume مسمى.
   - إعداد إلزامي: `--log-bin-trust-function-creators=1` لدعم Triggers الترحيل 0010 بدون اشتراط صلاحية SUPER.

---

### 2. فصل حسابات قاعدة البيانات (Database Account Segregation)

لضمان مبدأ الحد الأدنى من الصلاحيات (Least Privilege)، يتم تقسيم الوصول إلى حسابين مستقلين:

| الحساب | الصلاحيات الممنوحة | الغرض والاستخدام |
|---|---|---|
| **حساب الترحيلات (`sindian_migrator`)** | كامل صلاحيات DDL وDML وTriggers على قاعدة Staging | يُستخدم **حصراً** أثناء تشغيل سكريبت الترحيلات `node scripts/migrate.mjs`، وهو الحساب الذي يُسجل كـ **DEFINER** دائم لجميع الـ Triggers التسعة في النظام. |
| **حساب التطبيق التشغيلي (`sindian_app`)** | `SELECT, INSERT, UPDATE, DELETE` فقط | يُستخدم من قبل خادم الويب للتشغيل اليومي (`DATABASE_URL`). يُمنع منعاً باتاً من تنفيذ أي DDL (`CREATE`, `DROP`, `ALTER`) أو منح صلاحيات (`GRANT`) أو استخدام `SUPER`. |

> [!IMPORTANT]
> يتم إنشاء الحسابين وتعيين الصلاحيات آلياً عبر السكريبت [`scripts/init-staging-db.sql`](../scripts/init-staging-db.sql).

---

### 3. إعداد الإدارة والمصادقة (Authentication Architecture)

يحتوي النظام على مسارين مستقلين للمصادقة:

#### أ. جلسة الإدارة العامة (`adminSession`)
- **الهدف:** حماية لوحة الإدارة العامة والإجراءات الموروثة (`adminProcedure`).
- **المسار:** تسجيل الدخول عبر واجهة المتصفح على المسار `/admin/login`.
- **آلية التحقق:** يتم التحقق بمقارنة كلمة المرور المدخلة مع تجزئة Bcrypt الممررة في متغير البيئة `ADMIN_PASSWORD_HASH`.
- **طريقة توليد التجزئة:**
  ```bash
  node -e "require('bcryptjs').hash('كلمة_المرور_القوية', 12).then(console.log)"
  ```
  توضع القيمة الناتجة في `ADMIN_PASSWORD_HASH` في لوحة تحكم Coolify، دون كتابة كلمة المرور الصريحة في أي ملف نصي.

#### ب. جلسات موظفي ومكاتب المصنع (`staffSession`)
- **الهدف:** إدارة عمليات ومكاتب المصنع (المبيعات، المستودع، الإنتاج، الفنيين، الجودة).
- **المسار:** تسجيل الدخول عبر `/staff/login`.
- **آلية التحقق:** حسابات مخزنة ومفهرسة في جدول `staff_users` مع أدوار محددة في `staff_user_roles`.
- **إنشاء أول حساب إداري:**
  - في بيئة Staging المعملية: عبر سكريبت التهيئة `node scripts/bootstrap-seed.mjs` الذي ينشئ الحسابات التجريبية.
  - في بيئة الإنتاج النظيفة: عبر استدعاء إجراء `staffAuth.bootstrapFirstAdmin` من قبل المدير المسجل دخوله عبر `adminSession`.

---

### 4. دورة الترحيلات والتهيئة الأولية (Step-by-Step Initialization)

تُنفذ التهيئة الأولية بالتتابع المنفصل التالي (وليس تلقائياً مع كل إعادة تشغيل):

```mermaid
sequenceDiagram
    autonumber
    actor Admin as مهندس النشر / DevOps
    participant DB as MySQL 8 Container
    participant App as App Container

    Admin->>DB: تشغيل scripts/init-staging-db.sql (إنشاء القاعدة وحسابات migrator و app)
    Admin->>App: تنفيذ الترحيلات: node scripts/migrate.mjs (عبر sindian_migrator)
    Note over DB: تطبيق الترحيلات 0000 إلى 0015 وإنشاء 9 Triggers بـ DEFINER سليم
    Admin->>DB: التحقق من وجود 61 جدولاً و 9 Triggers وسلامة DEFINER
    Admin->>App: ضبط متغيرات البيئة (ADMIN_PASSWORD_HASH)
    opt عند اختيار وضع المختبر التجريبي فقط (Lab Mode)
        Admin->>App: تنفيذ التهيئة: node scripts/bootstrap-seed.mjs
    end
    Admin->>App: بدء تشغيل التطبيق في وضع الإنتاج: node dist/index.js
```

> [!CAUTION]
> - `RUN_MIGRATIONS=false`: لا يجوز تشغيل الترحيلات تلقائياً عند كل إعادة تشغيل للتطبيق لتجنب بطء الإقلاع أو إحداث أقفال غير متوقعة.
> - `RUN_BOOTSTRAP_SEED=false`: ممنوع تشغيل بيانات التهيئة التجريبية تلقائياً في بيئة الإنتاج أو الاستبدال.

---

### 5. استراتيجية النسخ الاحتياطي والاستعادة (Backup & Disaster Recovery)

#### أ. النسخ الاحتياطي الدوري (`scripts/backup-db.sh`)
- استخدام `mysqldump` مع الخيارات الاحترافية:
  - `--single-transaction`: لضمان لقطة بيانات متسقة دون قفل جداول InnoDB.
  - `--routines --triggers --events`: لتضمين Triggers والوظائف المخزنة.
  - `--hex-blob`: لتفادي تشوه الحقول الثنائية.
  - `--quick`: لدفق السجلات مباشرة دون استهلاك ذاكرة الحاوية.
- ضغط النسخة الناتجة بـ `gzip` وفحص سلامتها بـ `gzip -t`.
- **نطاق التخزين الفعلي:** يتم حفظ وأرشفة النسخ **محلياً داخل الخادم/المجلد المخصص** (`/backups/mysql`) مع تدوير تلقائي لمدة 14 يوماً.
- **التخزين السحابي الخارجي (Off-site):** السكريبت يتيح ربط النسخ بسحابة خارجية (مثل Cloudflare R2 أو AWS S3)، ولكنه **لا يُعد نسخاً خارجياً فعلياً** إلا بعد تزويد بيانات الاعتماد وإعداد أداة النقل (مثل `rclone` أو `aws-cli`).

#### ب. تدريب الاستعادة والتحقق (`scripts/restore-verify-db.sh`)
- لإثبات جاهزية النسخ الاحتياطي، يُنفذ تدريب استعادة دوري على قاعدة منفصلة بالكامل (`sindian_doors_restore_verify`).
- يتحقق السكريبت من:
  1. مطابقة عدد الجداول (61 جدولاً أساسياً).
  2. استعادة الـ Triggers التسعة بالكامل.
  3. التأكد من أن حساب `DEFINER` (`sindian_migrator@%`) مسجل وصالح.

---

### 6. جدول متغيرات البيئة لبيئة Coolify

> [!NOTE]
> لا يفترض الدليل نطاقاً مسبقاً ثابتاً؛ يتم ضبط `APP_URL` و`ALLOWED_ORIGIN` وفق النطاق الفعلي المعين في لوحة Coolify مع دعم التوجيه التلقائي لـ HTTPS عبر Traefik Proxy.

| المتغير | القيمة النموذجية لبيئة Staging | هل يحتوي سراً؟ | الغرض |
|---|---|:---:|---|
| `NODE_ENV` | `production` | لا | تفعيل نمط الإنتاج الصارم |
| `PORT` | `3000` | لا | المنفذ المستهدف لـ Traefik Proxy |
| `APP_URL` | `https://<your-staging-domain>` | لا | حماية Origin وCSRF (يُضبط وفق نطاق Coolify الفعلي) |
| `ALLOWED_ORIGIN` | `https://<your-staging-domain>` | لا | تقييد CORS بالنطاق المصرح (أو تركه فارغاً لنفس النطاق) |
| `DATABASE_URL` | `mysql://sindian_app:****@db:3306/sindian_doors_staging` | **نعم** | اتصال التطبيق اليومي المحدود (صلاحيات DML فقط) |
| `MIGRATION_DATABASE_URL` | `mysql://sindian_migrator:****@db:3306/sindian_doors_staging` | **نعم** | اتصال سكريبت الترحيلات (مستبعد من حاوية الويب ومحصور بأمر migration فقط) |
| `ADMIN_PASSWORD_HASH` | تجزئة Bcrypt (`$2a$12$...`) | **نعم** | كلمة مرور الإدارة المركزية |
| `RUN_MIGRATIONS` | `false` | لا | منع الترحيل التلقائي عند الإقلاع |
| `RUN_BOOTSTRAP_SEED` | `false` | لا | منع التهيئة التجريبية التلقائية |
| `WAIT_FOR_DB` | `true` | لا | انتظار جاهزية MySQL عند الإقلاع |
