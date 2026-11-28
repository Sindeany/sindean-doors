# بيئة Staging المحلية المعزولة

نسخة من نشر Coolify على هذا الجهاز (Windows + Docker Desktop): نفس `Dockerfile` و`docker-compose.staging.yml` وسكربتات التهيئة، مع MySQL فارغة داخل Docker. لا تتصل بـ Staging ولا بـ Coolify.

مشروع Compose: `sindian-local`. الحاويات والـ volumes والشبكة تبدأ بـ `sindian-local-`. التطبيق على `127.0.0.1:3010` فقط، وMySQL على `127.0.0.1:3318` فقط.

## التشغيل والإيقاف

```
pnpm local:up
pnpm local:logs
pnpm local:migrate
pnpm local:down
```

- العنوان: http://localhost:3010
- `local:up` يشغّل `app` و`db` فقط. لا يعيد الترحيلات ولا الـ seed.
- `local:migrate` يشغّل خدمة `migration` مرة عند الطلب.
- `local:down` يوقف الحاويات ويبقي البيانات. لا يستخدم `-v`.

أول مرة: ابنِ الصورة ثم شغّل القاعدة، ثم الترحيل، ثم الـ seed، ثم التطبيق. الترتيب في القسم 4 من `docs/COOLIFY_STAGING_DEPLOYMENT_GUIDE.md`.

## بيانات الدخول

- المدير: `.local-staging/admin-credentials.txt`
- الموظفون: `.local-staging/staff-credentials.json`

المجلد مُتجاهَل من Git. لا تنسخ هذه الملفات إلى Git ولا إلى أي تقرير.

في `.env.local-staging` ضاعف كل `$` داخل `ADMIN_PASSWORD_HASH` إلى `$$`. Compose يفسّر `$` ويُتلف تجزئة bcrypt إن بقيت كما هي.

## عنوان العميل وحد الطلبات

`TRUST_PROXY_HOPS` هو عدد قفزات البروكسي الموثوقة أمام Express. إن تُرك فارغاً فالقيمة 1 في الإنتاج (قفزة Coolify/Traefik الواحدة، فيصبح `req.ip` عنوان العميل) و0 خارج الإنتاج. النشر المحلي يفتح `127.0.0.1:3010` مباشرة بلا Traefik، لذلك `docker-compose.local.yml` يضبط `TRUST_PROXY_HOPS=0` وتُتجاهل `X-Forwarded-For`.

حد `/api` العام: 300 طلب كل 15 دقيقة لكل عنوان بلا جلسة (الموقع والعملاء والموزعون)، و3000 طلب كل 15 دقيقة لكل موظف أو جلسة إدارة بعد التحقق من الجلسة. حدود الدخول وحد الرفع لم يتغيرا.

## تحذير

ممنوع:

- `docker compose down -v`
- `docker volume rm`
- `docker system prune` بكل أشكاله

لا توقف ولا تحذف أي حاوية أو volume أو شبكة ليست ببادئة `sindian-local-`. لا تمس `sindian-mysql` ولا `hasaad-mysql` ولا قاعدة `sindian_doors`.
