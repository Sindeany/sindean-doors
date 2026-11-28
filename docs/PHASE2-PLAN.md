# المرحلة 2: إعدادات المصنع ومسار العمل المرن — الخطة وسجل التنفيذ

الفرع: `feat/phase2-workflow-settings` (من `feat/phase1-small-items` @ 76732e7).
المبدأ: صرامة في السجلات، بساطة أمام الموظف. الأقفال الصلبة فقط: اعتماد الإدارة قبل التصنيع، والجودة + السداد المؤكد قبل خروج الأبواب. ما عدا ذلك تنبيهات، وكل سلوك متغير إعداد تملكه الإدارة.

## 1. الثوابت

### تتغير (بإعداد أو بنص المهمة)
| الثابت الحالي | الموضع | بعد المرحلة 2 |
|---|---|---|
| الفريق لا يبدأ ولا يُتم قبل **إتمام** السابق | `evaluatePredecessors` في workOrders.router.ts | `teamSequence`: strict = كما هو؛ flexible = البدء بعد بدء السابق والإتمام بعد إتمامه؛ free = بلا شرط بدء |
| الإنتاج التجاري يتطلب `materialState = released` | `evaluateProductionExecution` | `productionMaterialGate`: block = كما هو؛ warn = يُسمح + `startedBeforeMaterialRelease` في المهمة + حدث تدقيق + شارة؛ off = بلا قيد |
| الفحص النهائي والإفراج التجاري والتسليم تتطلب صرف المواد | `finalInspectionBlockers`، commercial-release.ts، delivery.ts | block = كما هو؛ warn/off = لا يمنع (تنبيه فقط في warn). انظر القرار ق3 |
| الاعتماد يُرفض إن لم توجد قواعد مواد منشورة مطبقة | `applyCommercialCommand("approve")` | block = كما هو؛ warn/off = يُعتمد بلا ربط ويظهر تنبيه "قواعد المواد غير مربوطة" |
| الحجز يتطلب بلوغ الدفعة المقدمة | `reserveOrderInTx`، `olderProtectedGaps` | `approvalAdvanceGate = block` كما هو؛ `warn` = الحجز مفصول عن الدفعة |
| صرف المواد يتطلب الدفعة المقدمة وإجمالي القبول | `releaseInTx` | block كما هو؛ warn = بلا شرط دفعة (يبقى شرط اكتمال الحجز) |
| تسجيل الدفعة بعد الاعتماد وربط القواعد فقط | `recordConfirmedPayment` | يُسجَّل من المسودة حتى الاعتماد وبعده؛ الدفعة **غير مؤكدة** حتى تأكيد الإدارة |
| كل دفعة في `order_payments` = مؤكدة | `sumConfirmedPayments` | المؤكد = ما له صف في `order_payment_confirmations` |
| الرفض حالة نهائية `rejected` | TRANSITIONS | الرفض بسبب مكتوب يعيد إلى `draft`؛ `rejected` يبقى للصفوف القديمة فقط |
| الإلغاء بلا سبب | TRANSITIONS | سبب مكتوب إلزامي |
| الإفراج التجاري يتطلب السداد الكامل دائماً | `issueCommercialRelease` | `releaseBeforeFullPayment = admin_with_reason`: الإدارة وحدها بسبب ≥ 10 أحرف |
| المندوب يرى كل الطلبات | commercialQueue/Details | `salesPersonVisibility = own` |

### لا تتغير
- قفل الجودة: لا إفراج تجاري دون اجتياز الفحص النهائي لكل أمر تشغيل نشط. لا يُتجاوز بأي إعداد.
- إفراج تجاري واحد لكل طلب (UNIQUE على `commercial_releases.door_order_id`).
- شرط إتمام التغليف: اكتمال مساري الخط الآلي والحلق والبرواز، في كل أوضاع التسلسل.
- سقوف الكميات (`requiredTaskQuantity`) وفحص الجودة بعد التغليف.
- `order_payments` إضافة فقط (مشغلات قاعدة البيانات باقية). التأكيد في جدول منفصل.
- ثبات `accepted_total_minor` بعد تعيينه (المشغل باق)، وثبات `approved_bom_rule_set_id` و`reservation_advance_policy_id`.
- ترتيب الأقفال: door_orders ← work_orders، وقفل المخصص المسمى للحجز.
- لقطة المواد ثابتة؛ الخصم الفعلي (صرف المواد) نقرة واحدة من مسؤول المخزون ومرة واحدة لكل طلب.
- الطلبات القديمة (`commercial_status IS NULL`) تسلك المسار القديم كما هو.

## 2. الجداول والـ migrations

ملف واحد مولّد عبر `drizzle-kit generate` ثم مراجَع يدوياً (لقطات meta متوقفة عند 0011، فالمولّد سيعيد إنتاج 0012–0015؛ تُحذف تلك الأجزاء من SQL وتبقى اللقطة الجديدة كاملة لتصحيح السلسلة).

- `factory_settings` (صف واحد، `id = 1` بقيد CHECK):
  `production_material_gate enum(block,warn,off) default warn`، `team_sequence enum(strict,flexible,free) default flexible`، `approval_advance_gate enum(block,warn) default warn`، `release_before_full_payment enum(forbidden,admin_with_reason) default admin_with_reason`، `sales_person_visibility enum(own,all) default own`، `updated_at bigint`، `updated_by_staff_user_id int null FK`.
  الـ migration يزرع الصف بالقيم الافتراضية.
- `order_payment_confirmations`: `payment_id` UNIQUE FK، `door_order_id` FK، `confirmed_by_staff_user_id` FK، `confirmed_at`، `note varchar(500) null`، `created_at`. مشغلات إضافة فقط (لا تعديل ولا حذف).
  **ترحيل**: كل دفعة قائمة في `order_payments` سُجّلت سابقاً كدفعة مؤكدة، فتُزرع لها صفوف تأكيد (الموظف = من سجّلها، الملاحظة "ترحيل المرحلة 2"). بذلك لا تتغير أهلية الإفراج للطلبات القائمة.
- `door_orders`: `created_by_staff_user_id int null FK`، `contract_total_minor bigint null`، `rejection_reason text null`، `rejected_at bigint null`، `rejected_by_staff_user_id int null FK`، `cancel_reason text null`.
- `commercial_releases`: `released_before_full_payment boolean not null default false`، `override_reason text null`.
- مهام أمر التشغيل (JSON في `work_orders.dept_tasks`): حقل اختياري `startedBeforeMaterialRelease` و`startedAt`. لا عمود جديد.

## 3. ترتيب التنفيذ (commit لكل بند)
0. الخطة (هذا الملف).
1. إعدادات المصنع: الجدول، `server/factory-settings.ts`، الراوتر، الصفحة `/admin/settings/factory`، الـ migration.
2. التسلسل المرن.
3. المواد: تنبيه بدل قفل (production gate + QC + release + delivery + شارات).
4. المواد تلقائياً عند الاعتماد (لقطة + حجز بعد الالتزام، idempotent) + تنبيهات + فصل الحجز عن الدفعة في warn.
5. الدفعات: تسجيل مبكر، تأكيد الإدارة، مكتب تأكيد، الإجمالي التعاقدي في نموذج الإنشاء، شاشة الاعتماد.
6. الإفراج قبل السداد الكامل.
7. الرفض بسبب والعودة مسودة، وتعديل المسودة.
8. منشئ الطلب ورؤية المندوب.
9. صفحة قواعد المواد.
10. صفحات المخزون بدخول الموظف.
11. الفحص الكامل، الـ migrations المحلية، الـ rehearsal، إعادة بناء الصورة.

## 4. التعارضات والقرارات
- **ق1 — الإجمالي التعاقدي قابل للتعديل حتى الاعتماد** يتعارض مع مشغل `door_orders_accepted_total_immutable`. القرار: عمود جديد `contract_total_minor` يُدخل مع الطلب ويُعدَّل حتى الاعتماد؛ عند الاعتماد يُنسخ إلى `accepted_total_minor` (إن كان فارغاً) مع حدث `order.accepted_total.set` المعتاد، فيُقفل بالمشغل القائم. `setAcceptedTotal` يبقى للطلبات القديمة.
- **ق2 — الاعتماد يرفض الطلب إن لم تكن قواعد المواد جاهزة** يتعارض مع "الاعتماد ينجح والتنبيه يظهر". القرار: مربوط بـ `productionMaterialGate`: block يحتفظ بالرفض (السلوك الحالي واختباراته)، warn/off يعتمد بلا ربط ويسجل سبب عدم الربط في التدقيق، ويظهر التنبيه.
- **ق3 — صرف المواد شرط للفحص النهائي والإفراج والتسليم**. مع warn/off لا يبقى شرطاً (وإلا عاد القفل من باب آخر)؛ يظهر تنبيه "المواد لم تُصرف بعد" في الإفراج والتسليم، ويبقى زر الصرف متاحاً للمخزون حتى بعد التسليم لضبط الأرصدة. block يحتفظ بالسلوك الحالي.
- **ق4 — الحجز وصرف المواد مربوطان بالدفعة المقدمة**. مع `approvalAdvanceGate = warn`: الحجز لا يشترط الدفعة، والطلبات الأقدم تُحمى أولويتها دون شرط الدفعة، وصرف المواد لا يشترط الدفعة ولا إجمالي القبول. السياسة الحالية تُثبَّت في `reservation_advance_policy_id` إن وُجدت (لأن `material_releases.advance_policy_id` إلزامي)؛ إن لم توجد سياسة منشورة إطلاقاً يُحجز دون تثبيت ويُرفض الصرف برسالة واضحة "انشر سياسة الدفعة المقدمة". مع block: السلوك الحالي.
- **ق5 — "المؤكد" بعد الآن = تأكيد الإدارة**. الدفعات القديمة تُرحَّل كمؤكدة (انظر §2). سقف الدفعات: مجموع كل الدفعات (مؤكدة وغير مؤكدة) ≤ الإجمالي (التعاقدي قبل الاعتماد، المقبول بعده). تعديل الإجمالي التعاقدي لا ينزل تحت مجموع الدفعات.
- **ق6 — الرفض يعيد إلى draft**. الحالة `rejected` تبقى في enum للصفوف القديمة. الرفض لم يعد idempotent بالحالة (الطلب المسودة لا "يُرفض" مرة ثانية). الاختبارات التي تتوقع `rejected` تُحدَّث لأن المهمة غيّرت السلوك صراحة.
- **ق7 — الإفراج التجاري قبل السداد**: الإجراء العادي يبقى للمنسق بالسداد الكامل المؤكد. إجراء جديد `issueBeforeFullPayment` للإدارة وحدها بسبب ≥ 10 أحرف، ويُرفض مع `forbidden`. الجودة والإفراج الواحد لا يُتجاوزان.
- **ق8 — قراءة الإعدادات**: من القاعدة عند كل قرار عبر `getFactorySettings()` (لا تخزين مؤقت). إن كان الصف مفقوداً تُستخدم القيم الافتراضية المعلنة (نفس قيم الزرع). الاختبارات القديمة المبنية على قاعدة وهمية تُثبّت الإعدادات strict/block عبر `vi.mock("./factory-settings.js")`.
- **ق9 — رؤية المندوب**: تُفرض في commercialQueue وcommercialDetails وإجراءات الإرسال/التعديل وbomRules.previewOrderReadiness. المندوب لا يرى ولا يرسل طلب غيره.
- **ق10 — التعديل في المسودة**: دالة واحدة `updateDraftFactoryOrder` (قابلة للتوسع في المرحلة 3) للمنسق والإدارة، وللمندوب على طلباته فقط.
- **ق11 — التسلسل المرن والمهام القديمة**: المهام التي بدأت قبل هذه المرحلة لا تحمل `startedAt`؛ "بدأ" = الحالة `in_progress` أو `completed`.

## 5. سجل التنفيذ
(يُحدَّث مع كل commit)

- [x] 0 الخطة
- [x] 1 إعدادات المصنع — `factory_settings` + migration `0016_factory_settings` (يزرع الصف)، `server/factory-settings.ts`، راوتر `factorySettings` (get/current/save)، صفحة `/admin/settings/factory`، تبويب "الإدارة" في قائمة الموظفين.
- [x] 2 التسلسل المرن — `shared/team-sequence.ts` (قاعدة نقية مشتركة)، `evaluateSequenceForAction` في workOrders.router (strict يفوض للدالة القديمة حرفياً)، floorQueue يعيد سبب منع البدء/الإتمام لكل مهمة، أرضية المصنع تعرض السبب وتعطل زر الإتمام أيضاً. قرار: free بلا شروط بدء ولا شروط إتمام إلا للتغليف.
- [x] 3 المواد تنبيه — `evaluateProductionExecution/lockProductionContext/finalInspectionBlockers` تأخذ `materialGate` (الافتراضي block)؛ startTask/completeTask تسجل `startedBeforeMaterialRelease` وحدثي تدقيق `work_order.task.{started,completed}_before_material_release`؛ floorQueue يعيد `materialWarning`؛ الإفراج التجاري والتسليم والفحص النهائي لا يشترطون الصرف في warn/off (تنبيه في warn)؛ شارة صفراء في أرضية المصنع (تشمل عرض مدير الإنتاج) ومكتب صرف المواد ومكتب الإفراج.
- [x] 4 المواد تلقائياً — `server/material-autoflow.ts` بعد التزام الاعتماد (ربط متأخر عند الحاجة ← لقطة ← حجز، كل خطوة في معاملتها وidempotent، لا خصم). `applyCommercialCommand` يأخذ `CommercialPolicy`؛ في warn/off يعتمد بلا ربط ويسجل `bomBindingIssue`. `bindApprovedOrderBomRuleSet` يربط لاحقاً فقط الطلبات المعتمدة بلا ربط في warn/off. `reserveOrder/releaseMaterials` يأخذان `advanceGate` (warn يفصل الحجز والصرف عن الدفعة؛ الطلبات الأقدم المحجوزة في warn تُحمى ولا تُعد تالفة في block). تنبيهات `shared/material-alerts.ts` في طابور الاعتماد ومكتب المخزون. زر "إعادة محاولة تجهيز المواد" (`materialRelease.prepare`) وتسمية الصرف "تم تسليم المواد للفرق". التحقق على MySQL في rehearsal البند 11.
- [x] 5 الدفعات — جدول `order_payment_confirmations` + عمود `door_orders.contract_total_minor` (migration `0017_payment_confirmations`، يرحّل كل دفعة قائمة كمؤكدة، ومشغلات إضافة فقط). المؤكد وحده "مدفوع" (`readPaymentTotals/sumConfirmedPayments`) في الأهلية والحجز والصرف والإفراج والتسليم. التسجيل من المسودة حتى بعد الاعتماد، والسقف = المقبول أو التعاقدي، ويُحتسب فيه غير المؤكد. `confirmPayment/pendingConfirmations` للإدارة ومكتب "تأكيد الدفعات". `setContractTotal` قبل الاعتماد، ونموذج الإنشاء يقبل الإجمالي التعاقدي ودفعة مقدمة (للمنسق). الاعتماد ينسخ التعاقدي إلى المقبول (حدث `order.accepted_total.set`) ويطبق `approvalAdvanceGate`؛ لا سياسة منشورة = لا شرط. شاشة الاعتماد تعرض الإجمالي والمؤكد وغير المؤكد والمطلوب. اختبارات قديمة لقاعدة "الدفع بعد الاعتماد فقط" أُعيدت كتابتها للقاعدة الجديدة.
- [x] 6 الإفراج قبل السداد — أعمدة `commercial_releases.released_before_full_payment/override_reason` وإعادة تعريف قيد `commercial_releases_paid_ck` (migration `0018_release_before_full_payment`): السداد الكامل أو علم الإفراج المبكر مع سبب. `commercialRelease.issueBeforeFullPayment` للإدارة فقط، سبب ≥ 10 أحرف، ومرفوض مع `forbidden`. الجودة والإفراج الواحد وعدد الأبواب كما هي. التسليم يقبل الطلب المُفرج مبكراً. "أُفرج قبل السداد" مع المتبقي في مكتب الإفراج والتسليم وتفاصيل الطلب.
- [x] 7 الرفض والمسودة — أعمدة `door_orders.rejection_reason/rejected_at/rejected_by_staff_user_id/cancel_reason` (migration `0019_order_rejection_cancel_reasons`). الرفض يتطلب سبباً (5 أحرف على الأقل) ويعيد إلى draft، والإلغاء يتطلب سبباً. `server/order-draft-edit.ts` (`updateDraftFactoryOrder`) مسار التعديل الوحيد، و`orders.updateDraft`، والنموذج نفسه بوضع `?edit=`. السبب ظاهر في قائمة المنسق وتفاصيل الطلب. القيمة الافتراضية لسياسة الاعتماد عند الاستدعاء المباشر (السكربتات) = سلوك ما قبل المرحلة 2 (لا فحص دفعة عند الاعتماد).
- [x] 8 المنشئ والرؤية — عمود `door_orders.created_by_staff_user_id` + فهرس (migration `0020_order_created_by`) يُملأ من جلسة المنشئ. `server/order-visibility.ts` يفرض `salesPersonVisibility` في commercialQueue وcommercialDetails وأوامر الدورة وupdateDraft وbomRules.previewOrderReadiness؛ الطلبات القديمة بلا منشئ لا تظهر للمندوب.
- [x] 9 صفحة قواعد المواد — `/admin/bom-rules` (`StaffBomRulesPage`): قائمة السلالات والإصدارات، تحرير المسودة (المادة، الكمية، طريقة الحساب، الشروط، الهدر %)، نشر بتأكيد، إصدار تالٍ، معاينة على طلب قائم (`bomRules.list/get/materials/previewOrders/previewForOrder`). رابط BOM القديم أُزيل و`/admin/bom` يحوّل. كود الخادم القديم باقٍ.
- [x] 10 المخزون بدخول الموظف — حارس جديد `adminSessionOrStaffRole` في trpc.ts (جلسة المدير، أو جلسة موظف بأحد الأدوار، مع فحص Origin). `inventory.list/create/update/delete` تقبل جلسة المدير أو موظفاً بدور stock_manager أو admin. بلا تغيير: `addTransaction` و`bulkAdjustForStocktaking` لمسؤول المخزون بجلسة موظف وحده (يحتاجان هوية الموظف فاعلاً في السجل، والإدارة ليست عضواً ضمنياً في دور المخزون)، و`seed` و`consumeForWorkOrder` لجلسة المدير وحدها. الواجهة: `StockDeskLayout` يختار واجهة الموظفين لجلسة موظف مأذونة، ويُبقي AdminLayout لجلسة المدير القديمة، ويعرض "ليست لديك صلاحية" لغيرهما، ويحوّل غير المسجل إلى دخول الموظفين. "إدارة المخزون" و"الجرد الدوري" في قائمة المستودع بعد "صرف المواد" (صفحة هبوط مسؤول المخزون لم تتغير). زر الحذف يعرض رفض الخادم بدل "تم الحذف" دائماً. اختبارات: `inventory-staff-access.test.ts` (24)، `stock-desk-shell.test.ts` (5)، تحديث `staff-desk-nav.test.ts`.
- [x] 11 التحقق الكامل — انظر §6.

## 6. التحقق على القاعدة المحلية (2026-11-28)
- **نسخة احتياطية** قبل أي migration: `.local-staging/backups/sindian_local_pre_0016_20261128_121439.sql.gz` (22,783 بايت، gzip سليم، 61 جدولاً، 9 مشغلات).
- **الصورة قبل الترحيل**: خدمة migration تعمل بصورة `sindian-doors:staging`، والصورة السابقة لا تحمل 0016–0020، فبُنيت من نسخة مؤقتة لـ HEAD أولاً. أول بناء فشل في التشغيل (`exec docker-entrypoint.sh: no such file or directory`) لأن `git archive` مع `core.autocrlf=true` أخرج CRLF. الحل: التصدير بـ `git -c core.autocrlf=false archive`، وأُضيف `*.sh text eol=lf` إلى `.gitattributes`.
- **الترحيل** `pnpm local:migrate`: 0016–0020 طُبّقت (21 صفاً في `__drizzle_migrations`). لم يلزم تعديل أي migration.
- **فحص MySQL مباشر**: صف `factory_settings` واحد بالقيم الافتراضية (warn/flexible/warn/admin_with_reason/own)، وقيد `id = 1` يرفض صفاً ثانياً. مشغلا `order_payment_confirmations` يرفضان UPDATE وDELETE (45000 "append-only")، داخل معاملة ثم ROLLBACK. `commercial_releases_paid_ck` يرفض العلم بلا سبب ويرفض السبب بلا علم مع سداد ناقص (3819)، ويقبل العلم مع السبب، ثم ROLLBACK. الدفعات الثلاث رُحّلت مؤكدة (المؤكِّد = المسجِّل، الوقت = وقت الدفعة، الملاحظة العربية سليمة). الطلبات SD-2026-000001..3 بنفس الحالة والمواد وupdated_at قبل الترحيل وبعده. ملاحظة: القيد يقبل `override_reason = ''`؛ شرط الطول (10 أحرف) في الخادم (الراوتر والدالة)، والبروفة تتحقق منهما.
- **Rehearsal**: كل السكربتات تعمل الآن على `sindian-local-mysql` (127.0.0.1:3318) فقط، داخل قواعد مؤقتة `sindian_rh_*`، بمستخدم مخصص صلاحياته ALL على `sindian\_rh\_%` وSELECT على `sindian_doors_staging` فقط، عبر `scripts/rehearsal-target.ts` (`REHEARSAL_MYSQL_URL`). لا تقرأ `.env`، وترفض `sindian_doors` وأي حاوية أخرى، وتقارن لقطة القاعدة المختبرية قبل وبعد.
  - `reservation-rehearsal` ✓، `material-release-rehearsal` ✓ (البذور تضيف صف تأكيد للدفعة وفق ق5).
  - `payment-idempotency-rehearsal` ✓ (المنفذ 3318 والحاوية المحلية؛ حُذف مستخدم التشغيل الفرعي لأن MySQL لا يمنح على قاعدة محددة من صلاحية نمطية؛ تفعيل `PAYMENT_REHEARSAL_DIAGNOSTICS` داخل السكربت). السيناريو B: الخاسر deadlock 1213 مثبت.
  - `bom-binding-rehearsal` ✓ (قاعدة الترقية تتوقف عند 0009 لا "كل ما عدا 0010"، والبذور تحمل المواصفات التصنيعية الإلزامية المضافة في ac7f4ad، ومقارنة اللقطة أُصلحت، وخطأ السيناريو لم يعد يُخفى في finally).
  - جديد `phase2-workflow-rehearsal` ✓ عبر الراوتر بجلسات موظفين حقيقية: (A) الاعتماد في warn ينشئ اللقطة والحجز (4)، وثلاث إعادات متزامنة لـ prepare وإعادة الاعتماد لا تكرر شيئاً؛ (B) حجز بلا أي دفعة في warn مع تثبيت السياسة، وblock يرفض الاعتماد بلا أثر، و8 طلبات صرف متزامنة (4 بمفتاح واحد و4 بمفاتيح مختلفة) = صرف واحد وحركة خصم واحدة (40 ← 36)؛ (C) تأكيدان متزامنان = صف تأكيد واحد وحدث تدقيق واحد والآخر replay؛ (D) الإفراج المبكر للإدارة بسبب، ورفض المنسق والمندوب والمخزون (FORBIDDEN) والسبب الفارغ والقصير والفارغ تحت الراوتر (BAD_REQUEST)، وإعادة بنفس المفتاح replay، ومفتاح ثان CONFLICT، وسباق إداريين = إفراج واحد، وforbidden يرفض الإدارة.
  - لم يظهر خلل في كود التطبيق؛ كل الإصلاحات في السكربتات.
  - سكربتات `server/*.rehearsal.ts` الأربعة محلية مستثناة من git (`.git/info/exclude`) ومبنية على بيانات `sindian_doors` التاريخية (13 طلباً بلا أرقام). وُجّهت للخادم المحلي: `commercial-lifecycle-hardening` ✓؛ الثلاثة الباقية لا تنطبق على نسخة المختبر (تشترط طلبات تاريخية بلا أرقام، أو قواعد مواد لمنتجها، أو نسخة فارغة).
- **الفحص والاختبارات**: `pnpm check` نظيف، و`pnpm test` = 1363 ناجحة (كانت 1333؛ +30). `bom-rules-page.test.ts` كان يتجاوز مهلة 5 ثوانٍ تحت الحمل الكامل لأن استيراد شجرة الراوترات داخل الحالة الأولى؛ نُقل إلى beforeAll.
