/* start-words.js — the new hire forms in the languages a new hire can choose. The page is written in
   English (start.js); as it is drawn, every line that is here is put in the language they picked.
   A line that is missing here stays in English. */

/* [name in its own language, code, right to left, dates] */
const LANGS=[['English','en',0,'en-US'],['Español','es',0,'es-US'],['Українська','uk',0,'uk'],['العربية','ar',1,'ar-u-ca-gregory-nu-latn'],['فارسی','fa',1,'fa-u-ca-gregory'],['Filipino','fil',0,'fil-PH']];
/* English | Spanish | Ukrainian | Arabic | Farsi | Filipino */
const WORDS=`
Before then, we will have you answer a few questions to fill out the|Antes de eso, te vamos a hacer unas preguntas para llenar los|До цього ми поставимо вам кілька запитань, щоб заповнити|قبلها، رح نسألك كم سؤال عشان نعبّي|قبلش چند تا سؤال ازتون می‌پرسیم تا|Bago ’yon, may ilang tanong lang kami para ma‑fill out ang
new hire paperwork|documentos de contratación|документи для роботи|أوراق التوظيف|فرم‌های استخدام|mga new hire form
Have These Nearby|Ten esto a la mano|Тримайте під рукою|خلّي هالأشياء جنبك|اینا رو دم دست داشته باشید|Ihanda na ang mga ’to
Bank Info|Datos del banco|Дані банку|معلومات البنك|اطلاعات بانکی|Bank info
CPR Card|Tarjeta de RCP|Картка CPR|بطاقة الإنعاش (CPR)|کارت احیا (CPR)|CPR card
I Agree|Acepto|Погоджуюся|أوافق|موافقم|Payag ako
Background Check|Revisión de antecedentes|Перевірка біографічних даних|فحص الخلفية|بررسی سوابق|Background check
Give Permission|Autorizo|Даю дозвіл|أوافق|اجازه می‌دهم|Payag ako
Decline|No autorizo|Не даю дозволу|لا أوافق|اجازه نمی‌دهم|Hindi ako payag
Driver’s License|Licencia de conducir|Посвідчення водія|رخصة القيادة|گواهینامه رانندگی|Driver’s license
(We don’t save this picture.)|(No guardamos esta foto.)|(Ми не зберігаємо це фото.)|(ما رح نحفظ هالصورة.)|(این عکسو نگه نمی‌داریم.)|(Hindi namin sine-save ang picture na ’to.)
Personal information will be filled in automatically from the photo.|Tus datos personales se van a llenar solos con la foto.|Особисті дані заповняться самі з фото.|المعلومات الشخصية رح تتعبّى لحالها من الصورة.|مشخصات فردی خودش از روی عکس پر می‌شه.|Automatic na mafi-fill out ang personal info galing sa picture.
Take Photo|Tomar foto|Зробити фото|أخد صورة|عکس بگیرید|Mag-picture
Take It Again|Tomar otra foto|Інше фото|صورة تانية|یه عکس دیگه|Ulitin ang picture
Type It Instead|Escribir los datos|Ввести вручну|كتابة بدون صورة|نوشتن بدون عکس|I-type na lang
Personal Information|Datos personales|Особисті дані|المعلومات الشخصية|مشخصات فردی|Personal info
Name|Nombre completo|Ім’я та прізвище|الاسم الكامل|نام و نام خانوادگی|Buong pangalan
First Name|Nombre|Ім’я|الاسم الأول|نام|First name
Middle Name|Segundo nombre|Друге ім’я|الاسم الأوسط|نام میانی|Middle name
Last Name|Apellidos|Прізвище|اسم العائلة|نام خانوادگی|Apelyido
Other Last Names|Otros apellidos usados|Інші прізвища|أسماء عائلة أخرى|نام‌های خانوادگی دیگر|Iba pang apelyidong ginamit
None|Ninguno|Немає|لا يوجد|نداره|Wala
Birthday|Fecha de nacimiento|Дата народження|تاريخ الميلاد|تاریخ تولد|Birthday
Address|Dirección|Адреса|العنوان|آدرس|Address
Street Address|Calle y número|Вулиця, номер будинку|الشارع ورقم المبنى|خیابان و پلاک|Numero at street
Apartment|Apartamento|Квартира|رقم الشقة|واحد|Apartment
City|Ciudad|Місто|المدينة|شهر|City
State|Estado|Штат|الولاية|ایالت|State
ZIP Code|Código postal|Індекс (ZIP)|الرمز البريدي|کد پستی|ZIP code
Phone|Teléfono|Телефон|رقم التلفون|تلفن|Phone number
Email|Correo|Імейл|الإيميل|ایمیل|Email
Social Security Number|Número de Seguro Social|Номер Social Security (SSN)|رقم الضمان الاجتماعي (SSN)|شماره سوشال سکیوریتی (SSN)|Social Security number (SSN)
Edit|Editar|Змінити|تعديل|ویرایش|I-edit
Show|Mostrar|Показати|إظهار|نمایش|Ipakita
Back|Atrás|Назад|رجوع|بازگشت|Bumalik
Next|Siguiente|Далі|التالي|بعدی|Next
Finish|Terminar|Завершити|إنهاء|پایان|Tapusin
Done|Listo|Готово|تم|انجام شد|Tapos na
Skip for Now|Dejar para después|Пізніше|بعدين|باشه برای بعد|Skip muna
Work Eligibility|Autorización de empleo|Право на роботу|الأهلية للعمل|وضعیت اجازه کار|Work eligibility
U.S. Citizen|Ciudadano/a de EE. UU.|Громадянство США|مواطن أمريكي|شهروند آمریکا|U.S. citizen
Permanent Resident|Residente permanente|Постійний житель (ґрін-карта)|مقيم دائم (البطاقة الخضراء)|مقیم دائم (گرین‌کارت)|Permanent resident (green card)
Authorized to Work Until a Date|Con permiso de trabajo hasta una fecha|Маю дозвіл на роботу до певної дати|عندي تصريح عمل لتاريخ محدد|اجازه کار تا تاریخ مشخص|May work permit na may expiration
Noncitizen National of the U.S.|Nacional no ciudadano/a de EE. UU.|Національна особа США без громадянства|من رعايا الولايات المتحدة غير المواطنين|تبعه آمریکا بدون شهروندی|U.S. national, hindi citizen
Permanent Resident Card|Tarjeta de residente permanente|Ґрін-карта|البطاقة الخضراء|گرین‌کارت|Green card
Work Authorization|Permiso de trabajo|Дозвіл на роботу|تصريح العمل|اجازه کار|Work permit
USCIS or A-Number|Número de USCIS o número A|Номер USCIS або A-Number|رقم USCIS أو الرقم A|شماره USCIS یا A-Number|USCIS number o A-Number
A-Number, I-94 or Passport|Número A, I-94 o pasaporte|A-Number, I-94 або паспорт|الرقم A أو I-94 أو جواز السفر|A-Number، I-94 یا گذرنامه|A-Number, I-94 o passport
Expires|Vence|Дійсний до|تاريخ الانتهاء|تاریخ انقضا|Expiration
Taxes|Impuestos|Податки|الضرائب|مالیات|Tax
Married|Casado/a|У шлюбі|متزوج/ة|متأهل|May asawa
Form W-4|Formulario W-4|Форма W-4|نموذج W-4|فرم W-4|Form W-4
Download|Descargar|Завантажити|تنزيل|دانلود|I-download
Tax Details|Detalles de impuestos|Податкові деталі|تفاصيل الضرائب|جزئیات مالیات|Tax details
Working Spouse|Esposo/a que trabaja|Чоловік/дружина працює|شغل الزوج/ة|همسر سر کار می‌ره|May trabaho ang asawa
Taxes Filed Together|Declaración conjunta|Спільна декларація|إقرار ضريبي مشترك|اظهارنامه مشترک با همسر|Joint na tax return
Dependents|Dependientes|Утриманці|المعالين|افراد تحت تکفل|Mga dependent
Children or relatives listed on your tax return.|Hijos o familiares que aparecen en tu declaración de impuestos.|Діти або родичі у вашій податковій декларації.|أولاد أو قرايب مكتوبين بإقرارك الضريبي.|بچه‌ها یا فامیل‌هایی که توی اظهارنامه مالیاتی‌تون هستن.|Mga anak o kamag-anak na nakalista sa tax return mo.
Itemized Deductions|Deducciones detalladas|Детальні вирахування|خصومات مفصّلة|کسورات جزئی|Itemized deductions
Used on your tax return instead of the standard deduction.|Las usas en tu declaración en lugar de la deducción estándar.|У вашій декларації замість стандартного вирахування.|بتستخدمها بإقرارك الضريبي بدل الخصم الثابت.|توی اظهارنامه به جای کسر استاندارد استفاده می‌شه.|Ginagamit sa tax return mo kapalit ng standard deduction.
The total is on last year’s tax return, and an estimate works too.|El total está en tu declaración del año pasado, y también sirve un estimado.|Сума є в торішній податковій декларації, але підійде й приблизна.|المجموع مكتوب بإقرار السنة الماضية، والتقدير كمان بيمشي.|جمعش توی اظهارنامه پارساله، و یه عدد تقریبی هم کافیه.|Nasa tax return mo noong nakaraang taon ang total, at puwede rin ang estimate.
Federal Total (Schedule A, Line 17)|Total federal (Schedule A, línea 17)|Федеральна сума (Schedule A, рядок 17)|المجموع الفيدرالي (Schedule A، سطر 17)|جمع فدرال (Schedule A، خط ۱۷)|Federal total (Schedule A, line 17)
New York Total (Form IT-196, Line 49)|Total de New York (formulario IT-196, línea 49)|Сума штату Нью-Йорк (форма IT-196, рядок 49)|مجموع نيويورك (نموذج IT-196، سطر 49)|جمع نیویورک (فرم IT-196، خط ۴۹)|New York total (Form IT-196, line 49)
New Jersey Allowances|Exenciones de New Jersey (allowances)|Пільги штату Нью-Джерсі (allowances)|إعفاءات نيوجرسي (allowances)|معافیت‌های نیوجرسی (allowances)|New Jersey allowances
Full Size|Tamaño completo|Повний розмір|الحجم الكامل|اندازه کامل|Full size
Dependents Under 17|Dependientes menores de 17 años|Утриманці віком до 17 років|معالين تحت 17 سنة|افراد تحت تکفل زیر ۱۷ سال|Mga dependent na wala pang 17
Other Dependents|Otros dependientes|Інші утриманці|معالين تانيين|سایر افراد تحت تکفل|Iba pang dependent
Pays Over Half of Home Costs|Pago más de la mitad de los gastos de la casa|Плачу більше половини витрат на дім|بدفع أكتر من نص مصاريف البيت|بیشتر از نصف خرج خونه با منه|Sagot ko ang higit kalahati ng gastos sa bahay
Second Job|Segundo trabajo|Друга робота|شغل تاني|شغل دوم|May isa pang trabaho
Yes|Sí|Так|نعم|بله|Oo
No|No|Ні|لا|نه|Hindi
Emergency Contact|Contacto de emergencia|Контакт на всяк випадок|شخص للطوارئ|تماس اضطراری|Emergency contact
Relationship|Parentesco o relación|Ким вам доводиться|صلة القرابة|نسبت|Kaano-ano mo
Add File|Agregar archivo|Додати файл|إضافة ملف|افزودن فایل|Mag-add ng file
CPR and Hepatitis B|RCP y hepatitis B|CPR і гепатит B|الإنعاش (CPR) والتهاب الكبد B|احیا (CPR) و هپاتیت B|CPR at Hepatitis B
CPR Card Photo|Foto de la tarjeta de RCP|Фото картки CPR|صورة بطاقة الإنعاش (CPR)|عکس کارت احیا (CPR)|Picture ng CPR card
CPR Card Expires|Vencimiento de la tarjeta|Картка дійсна до|تاريخ انتهاء البطاقة|تاریخ انقضای کارت|Expiration ng CPR card
Hepatitis B Vaccine|Vacuna contra la hepatitis B|Щеплення від гепатиту B|لقاح التهاب الكبد B|واکسن هپاتیت B|Hepatitis B vaccine
Vaccinated|Ya me vacuné|Щеплення вже є|أخدت اللقاح|واکسن زدم|May vaccine na ako
Vaccine Requested|Quiero la vacuna|Хочу зробити щеплення|أريد اللقاح|واکسن می‌خوام|Gusto kong magpa-vaccine
Vaccine Declined|No quiero la vacuna|Не хочу щеплення|لا أريد اللقاح|واکسن نمی‌خوام|Ayaw kong magpa-vaccine
Declined|No quiero la vacuna|Не хочу щеплення|لا أريد اللقاح|واکسن نمی‌خوام|Ayaw kong magpa-vaccine
Uniform Size|Talla de uniforme|Розмір уніформи|مقاس اليونيفورم|سایز یونیفرم|Size ng uniform
Women|Mujer|Жіночий|نسائي|زنانه|Pambabae
Men|Hombre|Чоловічий|رجالي|مردانه|Panlalaki
Pay|Pago|Зарплата|الراتب|حقوق|Sahod
Pay Rate|Salario|Ставка|الأجر|دستمزد|Rate
First Paycheck|Primer pago|Перша зарплата|أول راتب|اولین حقوق|Unang sahod
Routing Number|Número de ruta (routing)|Номер банку (routing number)|رقم التوجيه (Routing Number)|شماره روتینگ (Routing Number)|Routing number
Account Number|Número de cuenta|Номер рахунку|رقم الحساب|شماره حساب|Account number
Account Type|Tipo de cuenta|Тип рахунку|نوع الحساب|نوع حساب|Account type
Checking|Cuenta corriente (checking)|Поточний (checking)|حساب جاري (Checking)|حساب جاری (Checking)|Checking
Savings|Cuenta de ahorros (savings)|Ощадний (savings)|حساب توفير (Savings)|حساب پس‌انداز (Savings)|Savings
Valid Format|Formato correcto|Формат правильний|شكل الرقم صح|قالب شماره درسته|Tama ang format
Not a Valid Routing Number|Número de ruta incorrecto|Неправильний номер банку|رقم التوجيه غلط|شماره روتینگ درست نیست|Mali ang routing number
Review Your Answers and Sign|Revisa tus respuestas y firma|Перевірка відповідей та підпис|مراجعة الإجابات والتوقيع|مرور جواب‌ها و امضا|I-check ang mga sagot at pirmahan
Tax Forms|Formularios de impuestos|Податкові форми|أوراق الضرائب|فرم‌های مالیاتی|Mga tax form
Direct Deposit|Depósito directo|Виплата на рахунок|الإيداع المباشر|واریز مستقیم|Direct deposit
Pay Notice|Aviso de pago|Умови оплати|إشعار الأجر|اطلاعیه دستمزد|Notice sa sahod
Policies|Políticas de la empresa|Правила компанії|سياسات الشركة|مقررات شرکت|Mga policy ng kumpanya
A full copy of each policy will be sent by email.|Te vamos a mandar por correo una copia completa de cada política.|Повний текст усіх правил ми надішлемо вам на імейл.|رح نبعت نسخة كاملة من كل سياسة على الإيميل.|یه نسخه کامل از هر کدوم براتون ایمیل می‌شه.|Ie-email namin sa ’yo ang buong copy ng bawat policy.
Policies Received|Políticas recibidas|Правила отримано|السياسات المستلمة|سیاست‌های دریافتی|Mga natanggap na policy
Handbook, Confidentiality, Patient Privacy, and Harassment Prevention|Manual, confidencialidad, privacidad del paciente y prevención del acoso|Довідник, конфіденційність, приватність пацієнтів, запобігання домаганням|دليل الموظف، والسرية، وخصوصية المرضى، ومنع التحرش|دفترچه راهنما، محرمانگی، حریم خصوصی بیماران و پیشگیری از آزار|Handbook, confidentiality, patient privacy, at harassment prevention
Handbook and Workplace Policies|Manual y políticas de trabajo|Довідник і правила роботи|دليل الموظف وسياسات العمل|دفترچه راهنما و سیاست‌های کاری|Handbook at mga policy sa trabaho
Handbook|Manual del empleado|Довідник працівника|دليل الموظف|دفترچه راهنمای کارکنان|Handbook
Confidentiality|Confidencialidad|Конфіденційність|السرية|محرمانگی|Confidentiality
Patient Privacy|Privacidad del paciente|Приватність пацієнтів|خصوصية المرضى|حریم خصوصی بیماران|Patient privacy
Harassment Prevention|Prevención del acoso|Запобігання домаганням|منع التحرش|پیشگیری از آزار|Harassment prevention
Schedules, time off, pay, and workplace rules at Pure Dental.|Horarios, días libres, pago y reglas de trabajo en Pure Dental.|Графіки, вихідні, оплата та правила роботи в Pure Dental.|جداول العمل والإجازات والأجور وقواعد العمل في Pure Dental.|برنامه کاری، مرخصی، حقوق و قوانین کار در Pure Dental.|Mga schedule, leave, sahod, at patakaran sa trabaho sa Pure Dental.
Sales reports, customer lists, and other company information stay private.|La información de la empresa, como informes de ventas y listas de clientes, se mantiene privada.|Інформація компанії, як-от звіти про продажі та списки клієнтів, залишається приватною.|تبقى معلومات الشركة، مثل تقارير المبيعات وقوائم العملاء، سرية.|اطلاعات شرکت، مانند گزارش‌های فروش و فهرست مشتریان، محرمانه می‌ماند.|Private ang impormasyon ng kumpanya, tulad ng mga sales report at listahan ng customer.
Patient records are only opened when the work requires it.|Los expedientes de los pacientes solo se abren cuando el trabajo lo requiere.|Картки пацієнтів відкривають лише тоді, коли цього потребує робота.|لا تُفتح ملفات المرضى إلا عندما يتطلب العمل ذلك.|پرونده بیماران فقط وقتی باز می‌شود که کار به آن نیاز داشته باشد.|Binubuksan lang ang record ng pasyente kapag kailangan sa trabaho.
Running Late|Llegar tarde|Запізнення|التأخر|دیر رسیدن|Kapag mahuhuli
The manager needs to know ASAP and at least 1 hour before the shift starts.|Hay que avisar al gerente lo antes posible y al menos 1 hora antes de que empiece el turno.|Про запізнення потрібно повідомити керівника якнайшвидше, щонайменше за 1 годину до початку зміни.|يجب إبلاغ المدير في أقرب وقت ممكن، وقبل بدء المناوبة بساعة واحدة على الأقل.|باید در اولین فرصت و دست‌کم ۱ ساعت پیش از شروع شیفت به مدیر خبر داد.|Kailangang malaman ito ng manager agad at hindi bababa sa 1 oras bago magsimula ang shift.
Time Off|Días libres|Вихідні|الإجازات|مرخصی|Leave
Planned time off is requested at least two weeks ahead.|Los días libres planificados se piden con al menos dos semanas de anticipación.|Заплановані вихідні погоджують щонайменше за два тижні.|تُطلب الإجازات المخطط لها قبل أسبوعين على الأقل.|مرخصی برنامه‌ریزی‌شده دست‌کم دو هفته زودتر درخواست می‌شود.|Hinihiling ang planadong leave nang hindi bababa sa dalawang linggo bago ito.
Time Clock|Registro de horas|Облік часу|تسجيل الدوام|ثبت ساعت کار|Pag-clock in
Hours are recorded on a computer at work, not on a phone.|Las horas se registran en una computadora del trabajo, no en un teléfono.|Робочі години відмічають на комп’ютері на роботі, а не на телефоні.|تُسجَّل ساعات العمل على جهاز كمبيوتر في مكان العمل، وليس على الهاتف.|ساعت‌های کار در محل کار با کامپیوتر ثبت می‌شود، نه با تلفن.|Itinatala ang oras sa computer sa trabaho, hindi sa cellphone.
Cell Phones|Celulares|Мобільні телефони|الهواتف المحمولة|تلفن همراه|Cellphone
Personal phones are for breaks and meals.|Los teléfonos personales se usan en los descansos y las comidas.|Особистими телефонами користуються під час перерв та обіду.|تُستخدم الهواتف الشخصية في أوقات الاستراحة والوجبات.|از تلفن شخصی در زمان استراحت و غذا استفاده می‌شود.|Ginagamit ang personal na cellphone tuwing break at oras ng kain.
What Is Private|Qué es privado|Що є приватним|ما هو سري|چه چیزی محرمانه است|Ano ang private
Sales reports, marketing plans, and customer lists are private.|Los informes de ventas, los planes de marketing y las listas de clientes son privados.|Звіти про продажі, маркетингові плани та списки клієнтів є приватними.|تقارير المبيعات وخطط التسويق وقوائم العملاء سرية.|گزارش‌های فروش، برنامه‌های بازاریابی و فهرست مشتریان محرمانه هستند.|Private ang mga sales report, marketing plan, at listahan ng customer.
Sharing|Compartir información|Поширення|المشاركة|در میان گذاشتن|Pagbabahagi
Company information is only shared with approval from management.|La información de la empresa solo se comparte con la aprobación de la gerencia.|Інформацію компанії передають лише з дозволу керівництва.|لا تُشارك معلومات الشركة إلا بموافقة الإدارة.|اطلاعات شرکت فقط با تأیید مدیریت در اختیار دیگران قرار می‌گیرد.|Ibinabahagi lang ang impormasyon ng kumpanya kapag may pahintulot ng management.
Reporting|Cómo informar|Повідомлення|الإبلاغ|گزارش دادن|Pagre-report
If someone is sharing company information, the supervisor needs to know.|Si alguien está compartiendo información de la empresa, hay que avisar al supervisor.|Якщо хтось поширює інформацію компанії, про це потрібно повідомити керівника.|إذا كان أحد يشارك معلومات الشركة، فيجب إبلاغ المشرف.|اگر کسی اطلاعات شرکت را در اختیار دیگران می‌گذارد، باید به سرپرست خبر داد.|Kung may nagbabahagi ng impormasyon ng kumpanya, kailangang malaman ito ng supervisor.
Names, photos, X-rays, appointments, treatment, insurance, and payments are private.|Los nombres, las fotos, las radiografías, las citas, los tratamientos, el seguro y los pagos son privados.|Імена, фото, рентгенівські знімки, записи на прийом, лікування, страхування та оплата є приватними.|الأسماء والصور والأشعة والمواعيد والعلاج والتأمين والمدفوعات سرية.|نام‌ها، عکس‌ها، تصاویر رادیولوژی، نوبت‌ها، درمان، بیمه و پرداخت‌ها محرمانه هستند.|Private ang mga pangalan, litrato, X-ray, appointment, treatment, insurance, at bayad.
Phones|Teléfonos|Телефони|الهواتف|تلفن‌ها|Mga cellphone
Patient photos are not kept on personal phones or posted online without the patient’s written permission.|Las fotos de los pacientes no se guardan en teléfonos personales ni se publican en internet sin el permiso escrito del paciente.|Фото пацієнтів не зберігають на особистих телефонах і не публікують в інтернеті без письмового дозволу пацієнта.|لا تُحفظ صور المرضى على الهواتف الشخصية ولا تُنشر على الإنترنت دون إذن كتابي من المريض.|بدون اجازه کتبی بیمار، عکس‌های او در تلفن شخصی نگه‌داری یا در اینترنت منتشر نمی‌شود.|Hindi itinatago sa personal na cellphone o ipino-post online ang litrato ng pasyente nang walang nakasulat na pahintulot niya.
A possible privacy problem is reported to Human Resources right away.|Un posible problema de privacidad se informa de inmediato a Recursos Humanos.|Про можливе порушення приватності одразу повідомляють відділ кадрів.|يُبلَّغ قسم الموارد البشرية فورًا بأي مشكلة محتملة تتعلق بالخصوصية.|هر مشکل احتمالی در حفظ حریم خصوصی بی‌درنگ به منابع انسانی گزارش می‌شود.|Inire-report agad sa Human Resources ang posibleng problema sa privacy.
Who Is Protected|A quién protege|Кого захищають|من تحميه السياسة|از چه کسانی محافظت می‌شود|Sino ang protektado
The policy protects employees, vendors, visitors, customers, and clients.|La política protege a empleados, proveedores, visitantes y clientes.|Правила захищають працівників, постачальників, відвідувачів і клієнтів.|تحمي السياسة الموظفين والموردين والزوار والعملاء.|این سیاست از کارکنان، تأمین‌کنندگان، بازدیدکنندگان و مشتریان محافظت می‌کند.|Pinoprotektahan ng policy ang mga empleyado, vendor, bisita, customer, at kliyente.
Harassment can be reported to Human Resources or any manager.|El acoso se puede denunciar ante Recursos Humanos o cualquier gerente.|Про домагання можна повідомити відділ кадрів або будь-якого керівника.|يمكن الإبلاغ عن التحرش إلى قسم الموارد البشرية أو أي مدير.|آزار را می‌توان به منابع انسانی یا هر مدیری گزارش داد.|Puwedeng i-report ang harassment sa Human Resources o sa sinumang manager.
After a Report|Después de una denuncia|Після повідомлення|بعد الإبلاغ|پس از گزارش|Pagkatapos mag-report
Every report is investigated, and nobody can be punished for making one.|Cada denuncia se investiga, y nadie puede ser castigado por presentarla.|Кожне повідомлення розслідують, і нікого не можна за нього покарати.|يُحقَّق في كل بلاغ، ولا يجوز معاقبة أحد على تقديمه.|هر گزارش بررسی می‌شود و هیچ‌کس را نمی‌توان به خاطر آن تنبیه کرد.|Iniimbestigahan ang bawat report, at walang puwedeng parusahan dahil dito.
Harassment is not allowed, and nobody can be punished for reporting it.|El acoso no está permitido, y nadie puede ser castigado por denunciarlo.|Домагання заборонені, і нікого не можна покарати за повідомлення про них.|التحرش ممنوع، ولا يجوز معاقبة أحد على الإبلاغ عنه.|آزار ممنوع است و هیچ‌کس را نمی‌توان به خاطر گزارش آن تنبیه کرد.|Bawal ang harassment, at walang puwedeng parusahan dahil sa pagre-report nito.
Read|Leer|Читати|قراءة|خواندن|Basahin
Progress:|Progreso:|Прогрес:|التقدم:|پیشرفت:|Progress:
Single|Soltero/a|Не в шлюбі|أعزب/عزباء|مجرد|Single
Head of Household|Cabeza de familia|Голова домогосподарства|رب/ربة الأسرة|سرپرست خانوار|Head of household
New York City|Ciudad de Nueva York|місто Нью-Йорк|مدينة نيويورك|شهر نیویورک|New York City
I agree to sign the forms above, and my answers are true to the best of my knowledge.|Acepto firmar los documentos de arriba, y mis respuestas son verdaderas a mi leal saber y entender.|Погоджуюся підписати документи вище. Наскільки мені відомо, мої відповіді правдиві.|أوافق على توقيع النماذج أعلاه، وإجاباتي صحيحة على حد علمي.|با امضای فرم‌های بالا موافقم و تا جایی که می‌دانم، پاسخ‌هایم درست است.|Payag akong pirmahan ang mga form sa itaas, at sa pagkakaalam ko, totoo ang mga sagot ko.
Under penalties of perjury, I declare that this certificate, to the best of my knowledge and belief, is true, correct, and complete.|Bajo pena de perjurio, declaro haber examinado este certificado, y que, a mi leal saber y entender, es verídico, correcto y completo.|Під страхом покарання за неправдиві свідчення заявляю, що цей документ, наскільки мені відомо, є правдивим, правильним і повним.|أُقر، تحت طائلة عقوبة شهادة الزور، بأن هذا المستند، على حد علمي واعتقادي، صحيح ودقيق وكامل.|با آگاهی از مجازات شهادت دروغ، اعلام می‌کنم که این سند تا آنجا که می‌دانم و باور دارم، درست، صحیح و کامل است.|Under penalties of perjury, ipinapahayag ko na ang certificate na ito, sa abot ng aking kaalaman at paniniwala, ay totoo, tama, at kumpleto.
Sign|Firmar|Підписати|توقيع|امضا|Pumirma
Redraw|Firmar otra vez|Підписати ще раз|توقيع من جديد|امضای دوباره|Pumirma ulit
Clear|Borrar|Очистити|مسح|پاک کردن|Burahin
Save|Guardar|Зберегти|حفظ|ذخیره|I-save
Signature|Firma|Підпис|التوقيع|امضا|Pirma
Remove|Quitar|Прибрати|إزالة|حذف|Alisin
Remove Signature|Quitar la firma|Прибрати підпис|إزالة التوقيع|حذف امضا|Alisin ang pirma
Add|Agregar|Додати|إضافة|افزودن|Idagdag
Change|Cambiar|Змінити|تغيير|تغییر|Palitan
Change Something|Cambiar algo|Змінити щось|تغيير شي|عوض کردن یه چیزی|I-edit ang sagot
Completed|Completado|Вже готово|اللي خلص|تموم‌شده‌ها|Tapos na
First Day|Primer día|Перший день|أول يوم|روز اول|First day
Bring ID|Trae tu identificación|Візьміть посвідчення|الهوية معك|کارت شناسایی همراهتون باشه|Magdala ng ID
New Hire Paperwork|Documentos de contratación|Документи для роботи|أوراق التوظيف|فرم‌های استخدام|Mga new hire form
Federal and State|Federales y estatales|Федеральні й штату Нью-Йорк|الفيدرالية وعلى مستوى الولاية|فدرال و ایالتی|Federal at state
Bank Account for Pay|Cuenta para recibir el pago|Рахунок для зарплати|الحساب اللي بينزل عليه الراتب|حساب واریز حقوق|Account na papasukan ng sahod
Pay Rate and Payday|Salario y día de pago|Ставка і день виплати|الأجر ويوم القبض|دستمزد و روز پرداخت|Rate at araw ng sahod
Tax and bank information is sent to Paychex for payroll. An electronic signature has the same legal effect as a signature on paper.|Los datos de impuestos y del banco se envían a Paychex para procesar la nómina. La firma electrónica tiene la misma validez legal que la firma en papel.|Податкові та банківські дані передаються до Paychex для нарахування зарплати. Електронний підпис має таку саму юридичну силу, як і підпис на папері.|تُرسَل البيانات الضريبية والبنكية إلى Paychex لصرف الرواتب. وللتوقيع الإلكتروني الأثر القانوني نفسه للتوقيع على الورق.|اطلاعات مالیاتی و بانکی برای پرداخت حقوق به Paychex ارسال می‌شود. امضای الکترونیکی همان اعتبار قانونی امضای روی کاغذ را دارد.|Ipinapadala sa Paychex ang tax at bank info para sa payroll. Ang electronic signature ay may parehong bisa sa batas gaya ng pirma sa papel.
Pure Dental may obtain a background report about you from HireRight, a consumer reporting agency, for employment purposes.|Pure Dental puede solicitar a HireRight, una agencia de informes del consumidor, un informe sobre sus antecedentes con fines de empleo.|Pure Dental може отримати від HireRight, агентства, що готує звіти про споживачів, звіт про Ваші біографічні дані для цілей працевлаштування.|يجوز لـ Pure Dental الحصول على تقرير عن خلفيتك من HireRight، وهي وكالة لإعداد تقارير المستهلكين، لأغراض التوظيف.|Pure Dental می‌تواند برای مقاصد استخدامی، گزارشی از سوابق شما را از HireRight، که یک مؤسسه گزارش‌دهی مصرف‌کنندگان است، دریافت کند.|Puwedeng kumuha ang Pure Dental ng background report tungkol sa iyo mula sa HireRight, isang consumer reporting agency, para sa trabaho.
Ask a Question|¿Alguna pregunta?|Є запитання?|عندك سؤال؟|سؤالی دارید؟|May tanong?
Answering|Respondiendo|Відповідаю|عم بجاوب|جواب می‌دم|Sumasagot
Listening|Te escucho|Слухаю|عم بسمعك|گوش می‌دم|Nakikinig
New Hire|Nuevo ingreso|Новий працівник|موظف جديد|همکار جدید|Bagong empleyado
Close|Cerrar|Закрити|إغلاق|بستن|Isara
Signed Copy Emailed|Copia firmada enviada|Копію вже надіслали|النسخة الموقّعة انبعتت|نسخه امضاشده ایمیل شد|Na-email na ang copy
Married, Filing Separately|Casado/a, declaración por separado|У шлюбі, окрема декларація|متزوج/ة، إقرار منفصل|متأهل، اظهارنامه جداگانه|May asawa, hiwalay na tax return
Married, Filing Together|Casado/a, declaración conjunta|У шлюбі, спільна декларація|متزوج/ة، إقرار مشترك|متأهل، اظهارنامه مشترک|May asawa, joint na tax return
Upload Signed Copy|Subir copia firmada|Додати підписану копію|رفع النسخة الموقّعة|بارگذاری نسخه امضاشده|I-upload ang pinirmahang kopya
Use Paper Forms|Usar formularios en papel|Паперові форми|استخدام أوراق مطبوعة|استفاده از فرم کاغذی|Gumamit ng papel na form
Paper Forms|Formularios en papel|Паперові форми|الأوراق المطبوعة|فرم‌های کاغذی|Mga papel na form
Fill Out Online|Llenar en línea|Заповнити онлайн|التعبئة أونلاين|پر کردن آنلاین|Mag-fill out online
Download Forms|Descargar formularios|Завантажити форми|تنزيل الأوراق|دانلود فرم‌ها|I-download ang mga form
Add More|Agregar más|Додати ще|إضافة المزيد|اضافه کردن بیشتر|Magdagdag pa
Sign and Date|Firma y fecha|Підпис і дата|التوقيع والتاريخ|امضا و تاریخ|Pirma at petsa
Date|Fecha|Дата|التاريخ|تاریخ|Petsa
Page|Página|Сторінка|الصفحة|صفحه|Page
Form|Formulario|Форма|النموذج|فرم|Form
New Hire Forms|Documentos de contratación|Документи для роботи|أوراق التوظيف|فرم‌های استخدام|Mga new hire form
About These Forms|Sobre estos formularios|Про ці форми|عن هالأوراق|درباره این فرم‌ها|Tungkol sa mga form na ito
Answers go in the yellow boxes.|Las respuestas van en los recuadros amarillos.|Відповіді пишуться в жовтих полях.|الأجوبة بتنكتب بالمربعات الصفرا.|جواب‌ها توی کادرهای زرد نوشته می‌شن.|Sa mga dilaw na box isusulat ang mga sagot.
Signed pages can be scanned or photographed, then uploaded at the same link.|Las páginas firmadas se pueden escanear o fotografiar y subir en el mismo enlace.|Підписані сторінки можна відсканувати або сфотографувати й додати за тим самим посиланням.|الصفحات الموقّعة ممكن تتصوّر بالسكانر أو بالتلفون، وبعدين تترفع على نفس الرابط.|صفحه‌های امضاشده رو می‌شه اسکن کرد یا ازشون عکس گرفت و توی همون لینک بارگذاری کرد.|Puwedeng i-scan o kunan ng picture ang mga pinirmahang page, tapos i-upload sa parehong link.
Cards to Upload with the Forms|Tarjetas para subir con los formularios|Картки, які додаються до форм|بطاقات بتترفع مع الأوراق|کارت‌هایی که با فرم‌ها بارگذاری می‌شن|Mga card na ia-upload kasama ng forms
Only if the Vaccine Is Declined|Solo si no quieres la vacuna|Лише в разі відмови від щеплення|بس في حال رفض اللقاح|فقط در صورت رد واکسن|Kung ayaw lang magpa-vaccine
I understand that due to my occupational exposure to blood or other potentially infectious materials I may be at risk of acquiring hepatitis B virus (HBV) infection. I have been given the opportunity to be vaccinated with hepatitis B vaccine, at no charge to myself. However, I decline hepatitis B vaccination at this time. I understand that by declining this vaccine, I continue to be at risk of acquiring hepatitis B, a serious disease. If in the future I continue to have occupational exposure to blood or other potentially infectious materials and I want to be vaccinated with hepatitis B vaccine, I can receive the vaccination series at no charge to me.|Entiendo que, debido a mi exposición laboral a sangre u otros materiales potencialmente infecciosos, puedo correr el riesgo de contraer la infección por el virus de la hepatitis B (VHB). Se me ha dado la oportunidad de recibir la vacuna contra la hepatitis B sin costo para mí. Sin embargo, rechazo la vacuna contra la hepatitis B en este momento. Entiendo que, al rechazar esta vacuna, sigo corriendo el riesgo de contraer hepatitis B, una enfermedad grave. Si en el futuro sigo teniendo exposición laboral a sangre u otros materiales potencialmente infecciosos y quiero vacunarme contra la hepatitis B, puedo recibir la serie de vacunas sin costo para mí.|Я розумію, що через контакт на роботі з кров’ю чи іншими потенційно інфекційними матеріалами я можу мати ризик зараження вірусом гепатиту B (HBV). Мені надали можливість безкоштовно зробити щеплення від гепатиту B. Однак наразі я відмовляюся від щеплення від гепатиту B. Я розумію, що через цю відмову ризик захворіти на гепатит B, серйозну хворобу, залишається. Якщо в майбутньому я й далі матиму на роботі контакт із кров’ю чи іншими потенційно інфекційними матеріалами й захочу зробити щеплення від гепатиту B, я зможу безкоштовно отримати повний курс.|أفهم أن تعرّضي أثناء العمل للدم أو لمواد أخرى قد تكون معدية قد يجعلني عرضة لخطر الإصابة بفيروس التهاب الكبد B (HBV). وقد أُتيحت لي فرصة أخذ لقاح التهاب الكبد B مجانًا. ومع ذلك، أرفض أخذ لقاح التهاب الكبد B في الوقت الحالي. وأفهم أن رفضي لهذا اللقاح يعني أنني سأبقى عرضة لخطر الإصابة بالتهاب الكبد B، وهو مرض خطير. وإذا استمر في المستقبل تعرّضي أثناء العمل للدم أو لمواد أخرى قد تكون معدية وأردت أخذ لقاح التهاب الكبد B، يمكنني الحصول على سلسلة اللقاح كاملة مجانًا.|می‌دانم که به دلیل تماس شغلی با خون یا سایر مواد بالقوه عفونی، ممکن است در معرض خطر ابتلا به ویروس هپاتیت B (HBV) باشم. به من فرصت داده شده است که واکسن هپاتیت B را رایگان دریافت کنم. با این حال، در حال حاضر واکسن هپاتیت B را رد می‌کنم. می‌دانم که با رد این واکسن، همچنان در معرض خطر ابتلا به هپاتیت B هستم که بیماری خطرناکی است. اگر در آینده تماس شغلی من با خون یا سایر مواد بالقوه عفونی ادامه داشته باشد و بخواهم واکسن هپاتیت B بزنم، می‌توانم دوره کامل واکسن را رایگان دریافت کنم.|Nauunawaan ko na dahil sa pagkakalantad ko sa trabaho sa dugo o iba pang posibleng nakakahawang materyal, maaaring nanganganib akong magkaroon ng hepatitis B virus (HBV) infection. Binigyan ako ng pagkakataong mabakunahan laban sa hepatitis B nang walang bayad. Gayunman, tinatanggihan ko ang bakuna laban sa hepatitis B sa ngayon. Nauunawaan ko na sa pagtanggi sa bakunang ito, patuloy akong nanganganib na magkaroon ng hepatitis B, na isang malubhang sakit. Kung sa hinaharap ay patuloy akong malantad sa trabaho sa dugo o iba pang posibleng nakakahawang materyal at gusto kong mabakunahan laban sa hepatitis B, maaari kong matanggap ang buong serye ng bakuna nang walang bayad.
Amount|Cantidad|Сума|المبلغ|مبلغ|Halaga
Full Paycheck|Sueldo completo|Уся зарплата|الراتب كامل|کل حقوق|Buong sahod
I authorize Pure Dental to deposit my pay into this account.|Autorizo a Pure Dental a depositar mi sueldo en esta cuenta.|Я дозволяю Pure Dental перераховувати мою зарплату на цей рахунок.|أفوّض Pure Dental بإيداع راتبي في هذا الحساب.|به Pure Dental اجازه می‌دهم حقوق مرا به این حساب واریز کند.|Pinapahintulutan ko ang Pure Dental na ideposito ang sahod ko sa account na ito.
I own this account, or I have permission to use it.|Esta cuenta es mía o tengo permiso para usarla.|Цей рахунок належить мені, або я маю дозвіл ним користуватися.|هذا الحساب ملكي أو لديّ إذن باستخدامه.|این حساب متعلق به من است یا اجازه استفاده از آن را دارم.|Akin ang account na ito, o may pahintulot akong gamitin ito.
If a deposit is wrong, Pure Dental may take back the incorrect amount.|Si un depósito es incorrecto, Pure Dental puede retirar la cantidad equivocada.|Якщо переказ помилковий, Pure Dental може повернути собі неправильну суму.|إذا كان الإيداع خاطئًا، يجوز لـ Pure Dental استرداد المبلغ غير الصحيح.|اگر واریزی اشتباه باشد، Pure Dental می‌تواند مبلغ نادرست را پس بگیرد.|Kung mali ang deposito, puwedeng bawiin ng Pure Dental ang maling halaga.
This permission ends after my final paycheck, or sooner if I end it in writing.|Este permiso termina después de mi último pago, o antes si lo cancelo por escrito.|Цей дозвіл припиняється після моєї останньої зарплати або раніше, якщо я скасую його письмово.|ينتهي هذا التفويض بعد آخر راتب لي، أو قبل ذلك إذا ألغيته كتابيًا.|این اجازه پس از آخرین حقوق من پایان می‌یابد، یا زودتر، اگر آن را کتباً لغو کنم.|Magtatapos ang pahintulot na ito pagkatapos ng huling sahod ko, o mas maaga kung tatapusin ko ito nang nakasulat.
Pay Notice (English)|Aviso de pago (inglés)|Умови оплати (англійською)|إشعار الأجر (بالإنجليزي)|اطلاعیه دستمزد (انگلیسی)|Notice sa sahod (English)
Pay Notice (Spanish)|Aviso de pago (español)|Умови оплати (іспанською)|إشعار الأجر (بالإسباني)|اطلاعیه دستمزد (اسپانیایی)|Notice sa sahod (Spanish)
New Jersey Notices|Avisos de New Jersey|Повідомлення штату Нью-Джерсі|إشعارات ولاية نيوجرسي|اطلاعیه‌های ایالت نیوجرسی|Mga notice ng New Jersey
A full copy of each notice will be sent by email.|La copia completa de cada aviso llegará por correo.|Повний текст кожного повідомлення надійде на пошту.|النسخة الكاملة من كل إشعار رح توصل بالإيميل.|نسخه کامل هر اطلاعیه با ایمیل فرستاده می‌شه.|Ipapadala sa email ang buong kopya ng bawat notice.
Pay rate, overtime rate, and payday.|Sueldo, pago de horas extra y día de pago.|Ставка, оплата понаднормових і день виплати.|الأجر، وأجر الساعات الإضافية، ويوم الدفع.|دستمزد، نرخ اضافه‌کاری و روز پرداخت.|Sahod, overtime rate, at araw ng sahod.
Sick Leave|Días por enfermedad|Лікарняні|الإجازة المرضية|مرخصی استعلاجی|Sick leave
One hour is earned for every 30 hours worked, up to 40 hours a year.|Se gana 1 hora por cada 30 trabajadas, hasta 40 al año.|1 година за кожні 30 відпрацьованих, до 40 годин на рік.|ساعة عن كل 30 ساعة شغل، لحد 40 ساعة بالسنة.|هر ۳۰ ساعت کار یک ساعت مرخصی داره، تا ۴۰ ساعت در سال.|1 oras sa bawat 30 oras ng trabaho, hanggang 40 oras kada taon.
Family Leave Insurance|Seguro de licencia familiar|Страхування сімейної відпустки|تأمين الإجازة العائلية|بیمه مرخصی خانوادگی|Family leave insurance
New Jersey pays part of a paycheck during family leave.|New Jersey paga parte del sueldo durante la licencia familiar.|Штат платить частину зарплати під час сімейної відпустки.|الولاية بتدفع جزء من الراتب خلال الإجازة العائلية.|ایالت بخشی از حقوق دوران مرخصی خانوادگی رو می‌ده.|May bahagi ng sahod na bayad ng New Jersey habang naka-family leave.
Whistleblower Protection|Protección al denunciar|Захист викривачів|حماية المبلّغين|حمایت از گزارش‌دهنده|Whistleblower protection
Nobody can be punished for reporting something illegal or unsafe.|Nadie puede ser castigado por denunciar algo ilegal o peligroso.|Не можна карати за повідомлення про незаконне чи небезпечне.|ممنوع معاقبة أي حدا بلّغ عن شي غير قانوني أو خطر.|کسی به خاطر گزارش کار غیرقانونی یا خطرناک مجازات نمی‌شه.|Bawal parusahan ang nag-report ng ilegal o delikadong bagay.
Earning Time|Cómo se ganan|Як накопичуються|كيف بتتجمّع|چطور جمع می‌شه|Paano naiipon
One hour of sick leave is earned for every 30 hours worked, up to 40 hours a year.|Se gana una hora por enfermedad por cada 30 horas trabajadas, hasta 40 horas al año.|За кожні 30 відпрацьованих годин нараховується 1 година лікарняних, до 40 годин на рік.|كل 30 ساعة شغل بتعطي ساعة إجازة مرضية، لحد 40 ساعة بالسنة.|به ازای هر ۳۰ ساعت کار، یک ساعت مرخصی استعلاجی جمع می‌شه، تا ۴۰ ساعت در سال.|May 1 oras na sick leave sa bawat 30 oras ng trabaho, hanggang 40 oras kada taon.
First Use|Primer uso|Коли можна взяти|أول استعمال|اولین استفاده|Unang paggamit
Sick leave can be used starting 120 days after the first day of work.|Se pueden usar a partir de los 120 días después del primer día de trabajo.|Лікарняні можна брати через 120 днів після першого робочого дня.|الإجازة المرضية ممكن تتاخد بعد 120 يوم من أول يوم شغل.|از ۱۲۰ روز بعد از اولین روز کار می‌شه از مرخصی استعلاجی استفاده کرد.|Puwedeng gamitin ang sick leave 120 araw matapos ang unang araw ng trabaho.
Covered Reasons|Motivos cubiertos|Причини|الأسباب المشمولة|موارد مجاز|Mga saklaw na dahilan
Illness, medical care, care for family, domestic or sexual violence, school meetings, and public health emergencies are covered.|Cubre enfermedad, atención médica, cuidado de la familia, violencia doméstica o sexual, reuniones escolares y emergencias de salud pública.|Сюди входять хвороба, лікування, догляд за рідними, домашнє чи сексуальне насильство, шкільні зустрічі та надзвичайні ситуації у сфері охорони здоров’я.|بتشمل المرض، والعلاج، ورعاية العائلة، والعنف المنزلي أو الجنسي، واجتماعات المدرسة، وحالات الطوارئ الصحية العامة.|بیماری، درمان، مراقبت از خانواده، خشونت خانگی یا جنسی، جلسه‌های مدرسه و شرایط اضطراری بهداشت عمومی رو شامل می‌شه.|Saklaw ang sakit, pagpapagamot, pag-aalaga sa pamilya, domestic o sexual violence, meeting sa school, at public health emergency.
Protection|Protección|Захист|الحماية|حمایت|Proteksyon
Nobody can be punished for asking for sick leave or using it.|Nadie puede ser castigado por pedir o usar días por enfermedad.|Нікого не можна карати за те, що він просить або бере лікарняні.|ممنوع معاقبة أي حدا طلب إجازة مرضية أو أخدها.|کسی به خاطر درخواست یا استفاده از مرخصی استعلاجی مجازات نمی‌شه.|Bawal parusahan ang humingi o gumamit ng sick leave.
New Jersey pays 85% of average weekly wages, up to a yearly limit.|New Jersey paga el 85% del sueldo semanal promedio, hasta un límite anual.|Штат платить 85% середньої тижневої зарплати, до річного ліміту.|الولاية بتدفع 85% من متوسط الأجر الأسبوعي، لحد سقف سنوي.|ایالت ۸۵٪ میانگین دستمزد هفتگی رو تا یه سقف سالانه می‌ده.|85% ng average na lingguhang sahod ang bayad ng New Jersey, hanggang sa taunang limit.
Length|Duración|Тривалість|المدة|مدت|Tagal
Payments last up to 12 weeks in a row, or 56 separate days, in a 12-month period.|Los pagos duran hasta 12 semanas seguidas, o 56 días separados, en un período de 12 meses.|Виплати тривають до 12 тижнів поспіль або 56 окремих днів протягом 12 місяців.|الدفعات بتستمر لحد 12 أسبوع ورا بعض، أو 56 يوم متفرّق، خلال 12 شهر.|پرداخت‌ها تا ۱۲ هفته پشت سر هم، یا ۵۶ روز جدا از هم، در یک دوره ۱۲ ماهه ادامه داره.|Hanggang 12 linggong sunod-sunod, o 56 magkakahiwalay na araw, ang bayad sa loob ng 12 buwan.
A new child, care for a loved one, and domestic or sexual violence are covered.|Cubre la llegada de un hijo, el cuidado de un ser querido y la violencia doméstica o sexual.|Сюди входять поява дитини, догляд за близькими та домашнє чи сексуальне насильство.|بتشمل قدوم طفل جديد، ورعاية شخص عزيز، والعنف المنزلي أو الجنسي.|فرزند جدید، مراقبت از عزیزان و خشونت خانگی یا جنسی رو شامل می‌شه.|Saklaw ang bagong anak, pag-aalaga sa mahal sa buhay, at domestic o sexual violence.
Applying|Cómo solicitarlo|Як подати заяву|تقديم الطلب|درخواست دادن|Pag-apply
Applications are made at myleavebenefits.nj.gov/fli.|La solicitud se hace en myleavebenefits.nj.gov/fli.|Заяву подають на сайті myleavebenefits.nj.gov/fli.|الطلب بيتقدّم على \u2066myleavebenefits.nj.gov/fli\u2069.|درخواست در \u2066myleavebenefits.nj.gov/fli\u2069 ثبت می‌شه.|Sa myleavebenefits.nj.gov/fli nag-a-apply.
Nobody can be punished for reporting something they reasonably believe is illegal, fraudulent, or unsafe for patients.|Nadie puede ser castigado por denunciar algo que razonablemente cree que es ilegal, fraudulento o peligroso para los pacientes.|Нікого не можна карати за повідомлення про те, що він обґрунтовано вважає незаконним, шахрайським або небезпечним для пацієнтів.|ممنوع معاقبة أي حدا بلّغ عن شي عنده سبب معقول يعتقد إنه غير قانوني أو احتيال أو خطر على المرضى.|کسی به خاطر گزارش چیزی که با دلیل معقول غیرقانونی، تقلب یا خطرناک برای بیماران می‌دونه، مجازات نمی‌شه.|Bawal parusahan ang nag-report ng bagay na may makatwirang dahilan para paniwalaang ilegal, panloloko, o delikado sa mga pasyente.
Refusing|Negarse|Відмова|الرفض|خودداری|Pagtanggi
Nobody can be punished for refusing to take part in it.|Nadie puede ser castigado por negarse a participar en eso.|Нікого не можна карати за відмову брати в цьому участь.|ممنوع معاقبة أي حدا رفض يشارك فيه.|کسی به خاطر شرکت نکردن در اون مجازات نمی‌شه.|Bawal parusahan ang tumangging makisali rito.
Reporting to the Government|Denuncia ante el gobierno|Звернення до державних органів|التبليغ للحكومة|گزارش به دولت|Pag-report sa gobyerno
A supervisor gets a written notice first, unless a supervisor already knows or it is an emergency.|Primero se avisa por escrito a un supervisor, a menos que un supervisor ya lo sepa o sea una emergencia.|Спершу письмово повідомляють керівника, якщо керівник ще не знає і це не надзвичайна ситуація.|بالأول بيتقدّم بلاغ مكتوب للمشرف، إلا إذا في مشرف بيعرف من قبل أو كانت حالة طارئة.|اول به سرپرست کتبی خبر داده می‌شه، مگر این‌که سرپرستی از قبل بدونه یا وضعیت اضطراری باشه.|Uunahing bigyan ng nakasulat na notice ang supervisor, maliban kung alam na ito ng isang supervisor o emergency ito.
Gender Equity Notice|Aviso de igualdad de género|Рівність статей|إشعار المساواة بين الجنسين|اطلاعیه برابری جنسیتی|Gender equity notice
Employer|Empleador|Роботодавець|صاحب العمل|کارفرما|Employer
Overtime Rate|Pago de horas extra|Оплата понаднормових|أجر الساعات الإضافية|نرخ اضافه‌کاری|Overtime rate
Pay Schedule|Frecuencia de pago|Графік виплат|جدول الدفع|زمان‌بندی پرداخت|Iskedyul ng sahod
Every Two Weeks|Cada dos semanas|Кожні два тижні|كل أسبوعين|هر دو هفته|Kada dalawang linggo
Payday|Día de pago|День виплати|يوم الدفع|روز پرداخت|Araw ng sahod
Friday|Viernes|П’ятниця|الجمعة|جمعه|Biyernes
Have This Nearby|Ten esto a la mano|Тримайте під рукою|خلّي هالشي جنبك|اینو دم دست داشته باشید|Ihanda na ito
An electronic signature has the same legal effect as a signature on paper.|La firma electrónica tiene la misma validez legal que la firma en papel.|Електронний підпис має таку саму юридичну силу, як і підпис на папері.|للتوقيع الإلكتروني الأثر القانوني نفسه للتوقيع على الورق.|امضای الکترونیکی همان اعتبار قانونی امضای روی کاغذ را دارد.|Ang electronic signature ay may parehong bisa sa batas gaya ng pirma sa papel.
That didn’t save. Please try again.|No se guardó. Inténtalo de nuevo.|Не вдалося зберегти. Спробуйте ще раз.|ما انحفظ. جرّب مرة تانية.|ذخیره نشد. لطفاً دوباره امتحان کنید.|Hindi na-save. Pakisubukan ulit.
The photo couldn’t be saved. Please try another one.|No se pudo guardar la foto. Prueba con otra.|Не вдалося зберегти фото. Спробуйте інше.|ما انحفظت الصورة. جرّب صورة تانية.|عکس ذخیره نشد. لطفاً یه عکس دیگه امتحان کنید.|Hindi na-save ang picture. Pakisubukan ang iba.
Back of the Card|La parte de atrás|Зворотний бік|الوجه الخلفي|پشت کارت|Likod ng card
The barcode couldn’t be read. Please try another photo.|No se pudo leer el código de barras. Prueba con otra foto.|Не вдалося зчитати штрихкод. Спробуйте інше фото.|ما انقرأ الباركود. جرّب صورة تانية.|بارکد خونده نشد. لطفاً یه عکس دیگه امتحان کنید.|Hindi nabasa ang barcode. Pakisubukan ang ibang picture.
Please type the account number again.|Escribe otra vez el número de cuenta.|Введіть номер рахунку ще раз.|اكتب رقم الحساب مرة تانية.|لطفاً شماره حساب رو دوباره بنویسید.|Pakilagay ulit ang account number.
The file couldn’t be opened. Please try another one.|No se pudo abrir el archivo. Prueba con otro.|Не вдалося відкрити файл. Спробуйте інший.|ما انفتح الملف. جرّب ملف تاني.|فایل باز نشد. لطفاً یکی دیگه امتحان کنید.|Hindi mabuksan ang file. Pakisubukan ang iba.
No more files can be added.|No se pueden agregar más archivos.|Більше файлів додати не можна.|ما فينا نضيف ملفات أكتر.|فایل بیشتری نمی‌شه اضافه کرد.|Hindi na puwedeng magdagdag ng file.
The forms couldn’t be downloaded. Please try again.|No se pudieron descargar los formularios. Inténtalo otra vez.|Не вдалося завантажити форми. Спробуйте ще раз.|ما تنزّلت الأوراق. جرّب مرة تانية.|فرم‌ها دانلود نشدن. لطفاً دوباره امتحان کنید.|Hindi na-download ang mga form. Pakisubukan ulit.
The I-9 is already finished, so this answer can’t be changed here.|El I-9 ya está terminado, así que esta respuesta ya no se puede cambiar aquí.|Форму I-9 вже завершено, тому цю відповідь тут змінити не можна.|ورقة I-9 خلصت، فما بيتغيّر هالجواب من هون.|فرم I-9 تکمیل شده، برای همین این جواب رو دیگه اینجا نمی‌شه عوض کرد.|Tapos na ang I-9, kaya hindi na puwedeng baguhin dito ang sagot na ito.
Questions can’t be answered here right now.|Ahora mismo no se pueden responder preguntas aquí.|Зараз тут не можна отримати відповідь на запитання.|حالياً ما في إمكانية للإجابة عن الأسئلة هون.|الان این‌جا نمی‌شه به سؤال‌ها جواب داد.|Hindi masasagot ang mga tanong dito sa ngayon.
The question didn’t go through. Please try again.|La pregunta no se envió. Inténtalo de nuevo.|Запитання не дійшло. Спробуйте ще раз.|السؤال ما وصل. جرّب مرة تانية.|سؤال ارسال نشد. لطفاً دوباره امتحان کنید.|Hindi natanggap ang tanong. Pakisubukan ulit.
The microphone is turned off for this page.|El micrófono está desactivado para esta página.|Мікрофон вимкнено для цієї сторінки.|المايكروفون مطفي لهالصفحة.|میکروفون برای این صفحه خاموشه.|Naka-off ang mikropono para sa page na ito.
Photo and Bio|Foto y presentación|Фото й розповідь про себе|الصورة والتعريف|عکس و معرفی|Photo at bio
Add Your Photo and Bio|Agregar foto y presentación|Додати фото й розповідь про себе|إضافة الصورة والتعريف|عکس و معرفی خودتون رو اضافه کنید|Idagdag ang photo at bio mo
Your photo and answers introduce you to everyone at Pure Dental.|Tu foto y tus respuestas te presentan a todo el equipo de Pure Dental.|Ваше фото й відповіді познайомлять вас з усіма в Pure Dental.|صورتك وأجوبتك بتعرّف كل فريق Pure Dental عليك.|عکس و جواب‌هاتون شما رو به همه توی Pure Dental معرفی می‌کنه.|Ipapakilala ka ng photo at mga sagot mo sa lahat sa Pure Dental.
Your Photo|Tu foto|Ваше фото|صورتك|عکس شما|Photo mo
Upload a favorite photo of yourself: a headshot, a casual snapshot, or you doing something you love.|Sube una foto tuya que te guste: un retrato, una foto casual o haciendo algo que te encanta.|Додайте своє улюблене фото: портрет, звичайний знімок або за улюбленою справою.|ارفع صورة بتحبها إلك: صورة شخصية، صورة عادية، أو وإنت عم تعمل شي بتحبه.|یه عکس از خودتون که دوست دارید بذارید: پرتره، یه عکس معمولی، یا موقع کاری که عاشقشید.|Mag-upload ng paborito mong picture: headshot, simpleng kuha, o habang ginagawa ang gusto mo.
Drag the photo to line up your head and shoulders.|Arrastra la foto para alinear la cabeza y los hombros.|Перетягніть фото, щоб голова й плечі збіглися з контуром.|اسحب الصورة لتطابق الراس والكتاف مع الخط.|عکس رو بکشید تا سر و شونه‌ها روی خط بیفتن.|I-drag ang photo para tumapat ang ulo at balikat mo.
Add Photo|Agregar foto|Додати фото|إضافة صورة|افزودن عکس|Magdagdag ng photo
Choose Another|Elegir otra|Вибрати інше|اختيار صورة تانية|یکی دیگه انتخاب کنید|Pumili ng iba
Size|Tamaño|Розмір|الحجم|اندازه|Laki
Sky Blue Background|Fondo azul cielo|Блакитний фон|خلفية زرقا سماوية|پس‌زمینه آبی آسمانی|Sky blue na background
Professional Background|Experiencia profesional|Професійний досвід|الخبرة المهنية|سابقه کاری|Karanasan sa trabaho
Tell us about your professional background. Where have you worked previously, what do you enjoy doing most in your role, or what excited you about joining us?|Cuéntanos de tu experiencia profesional. ¿Dónde has trabajado, qué es lo que más te gusta de tu trabajo o qué te animó a unirte a nosotros?|Розкажіть про свій професійний досвід. Де ви працювали, що вам найбільше подобається у вашій роботі або чому ви вирішили приєднатися до нас?|خبرنا عن خبرتك المهنية. وين اشتغلت قبل، شو أكتر شي بتحبه بشغلك، أو شو حمّسك تنضم إلنا؟|از سابقه کاریتون بگید. قبلاً کجا کار کردید، از چه بخشی از کارتون بیشتر لذت می‌برید، یا چی باعث شد به ما بپیوندید؟|Ikuwento mo ang karanasan mo sa trabaho. Saan ka dating nagtrabaho, ano ang pinakagusto mo sa role mo, o bakit ka na-excite sumali sa amin?
What Motivates You|Qué te motiva|Що вас мотивує|شو بيحفّزك|چی بهتون انگیزه می‌ده|Ano ang nagmo-motivate sa ’yo
What drives you at work: solving tough problems, helping others, learning new skills, or hitting big goals?|¿Qué te impulsa en el trabajo: resolver problemas difíciles, ayudar a otros, aprender cosas nuevas o lograr grandes metas?|Що рухає вами на роботі: складні задачі, допомога іншим, нові навички чи великі цілі?|شو بيدفعك بالشغل: حل المشاكل الصعبة، مساعدة الناس، تعلّم مهارات جديدة، أو تحقيق أهداف كبيرة؟|توی کار چی شما رو جلو می‌بره: حل مسئله‌های سخت، کمک به بقیه، یاد گرفتن مهارت‌های تازه، یا رسیدن به هدف‌های بزرگ؟|Ano ang nagtutulak sa ’yo sa trabaho: paglutas ng mahihirap na problema, pagtulong sa iba, pag-aaral ng bagong skills, o pag-abot ng malalaking goal?
Productivity Hacks|Trucos para ser productivo|Хитрощі продуктивності|حيل لتوفير الوقت|ترفندهای بهره‌وری|Mga productivity hack
Share your favorite time-saving tip, favorite app, or daily routine that keeps you on track.|Comparte tu truco favorito para ahorrar tiempo, tu app favorita o la rutina diaria que te mantiene al día.|Поділіться улюбленою порадою, як заощадити час, застосунком або щоденною звичкою, що допомагає все встигати.|شاركنا نصيحة بتوفّر وقت، تطبيقك المفضّل، أو روتينك اليومي اللي بيساعدك.|ترفند محبوبتون برای صرفه‌جویی توی وقت، اپ مورد علاقه‌تون، یا روال روزانه‌ای که کمکتون می‌کنه رو بگید.|I-share ang paborito mong tip para makatipid ng oras, paboritong app, o daily routine na tumutulong sa ’yo.
Book, Podcast or Show|Libro, podcast o serie|Книга, подкаст чи серіал|كتاب أو بودكاست أو مسلسل|کتاب، پادکست یا سریال|Libro, podcast o palabas
What’s the best book, podcast, or show you’ve enjoyed recently? We’re always looking for great recommendations!|¿Cuál es el mejor libro, podcast o serie que has disfrutado últimamente? ¡Siempre buscamos buenas recomendaciones!|Яка книга, подкаст чи серіал вам найбільше сподобалися останнім часом? Ми завжди раді гарним порадам!|شو أحلى كتاب أو بودكاست أو مسلسل عجبك مؤخراً؟ دايماً مندوّر على اقتراحات حلوة!|بهترین کتاب، پادکست یا سریالی که این اواخر ازش لذت بردید چی بوده؟ ما همیشه دنبال پیشنهادهای خوبیم!|Ano ang pinakamagandang libro, podcast, o palabas na nagustuhan mo kamakailan? Lagi kaming naghahanap ng magagandang recommendation!
Life Outside of Work|La vida fuera del trabajo|Життя поза роботою|الحياة برا الشغل|زندگی بیرون از کار|Buhay sa labas ng trabaho
Hidden talents, hobbies, pets, family, or favorite weekend activities: whatever makes you, you.|Talentos ocultos, pasatiempos, mascotas, familia o lo que más te gusta hacer el fin de semana: todo lo que te hace ser tú.|Приховані таланти, захоплення, улюбленці, родина чи заняття на вихідних: усе, що робить вас собою.|مواهب مخفية، هوايات، حيوانات أليفة، عيلة، أو نشاطات نهاية الأسبوع: كل شي بيخلّيك إنت.|استعدادهای پنهان، سرگرمی‌ها، حیوون خونگی، خانواده، یا کارهای محبوب آخر هفته: هر چیزی که شما رو شما می‌کنه.|Mga tagong talento, hobby, alaga, pamilya, o paboritong gawin tuwing weekend: kung ano ang bumubuo sa ’yo.
Any question can be left blank.|Puedes dejar en blanco cualquier pregunta.|Будь-яке запитання можна пропустити.|فيك تترك أي سؤال فاضي.|هر سؤالی رو می‌تونید خالی بذارید.|Puwedeng iwanang blangko ang kahit anong tanong.
Send|Enviar|Надіслати|إرسال|ارسال|Ipadala
Sending|Enviando|Надсилання|عم ينبعت|در حال ارسال|Ipinapadala
Your photo and bio are on the team’s Home page.|Tu foto y tu presentación ya están en la página de inicio del equipo.|Ваше фото й розповідь уже на головній сторінці команди.|صورتك وتعريفك صاروا على صفحة الفريق الرئيسية.|عکس و معرفی شما توی صفحه اصلی تیمه.|Nasa Home page na ng team ang photo at bio mo.
Please add a photo.|Agrega una foto.|Додайте фото.|ضيف صورة لو سمحت.|لطفاً یه عکس اضافه کنید.|Pakidagdag ng photo.
Please answer at least one question.|Responde al menos una pregunta.|Дайте відповідь хоча б на одне запитання.|جاوب على سؤال واحد عالأقل.|لطفاً حداقل به یه سؤال جواب بدید.|Pakisagot ang kahit isang tanong.
The photo couldn’t be opened. Please try another one.|No se pudo abrir la foto. Prueba con otra.|Не вдалося відкрити фото. Спробуйте інше.|ما انفتحت الصورة. جرّب صورة تانية.|عکس باز نشد. لطفاً یکی دیگه امتحان کنید.|Hindi mabuksan ang photo. Pakisubukan ang iba.
Language|Idioma|Мова|اللغة|زبان|Wika
`.trim().split('\n').map(l=>l.split('|'));
/* each language counts in its own way: Ukrainian and Arabic change the word with the number, and Farsi has its own digits */
const ln=n=>n+([4,6,9].includes(n%10)?' na':'');
const um=(n,a,b,c)=>n%10===1&&n%100!==11?a:n%10>1&&n%10<5&&(n%100<12||n%100>14)?b:c;
const am=(n,one,two,few,many)=>n===1?one:n===2?two:n+' '+(n<11?few:many),AM=n=>am(n,'دقيقة وحدة','دقيقتين','دقايق','دقيقة'),ua=n=>n+' '+um(n,'хвилину','хвилини','хвилин'),em=n=>n+(n===1?' minuto':' minutos'),fd=n=>String(n).replace(/\d/g,d=>'۰۱۲۳۴۵۶۷۸۹'[d]);
/* sentences with a name, a date or a number in them */
const LINES=[
 [/^Welcome, (.+)\.$/,a=>`¡Hola, ${a}!`,a=>`Раді вас бачити, ${a}!`,a=>`أهلا وسهلا، \u2068${a}\u2069!`,a=>`${a} عزیز، خوش اومدید.`,a=>`Kumusta, ${a}!`],
 [/^All Done, (.+)\.$/,a=>`¡Listo, ${a}!`,a=>`Усе готово, ${a}!`,a=>`كل شي جاهز، \u2068${a}\u2069!`,a=>`${a} عزیز، همه‌چیز آماده‌ست.`,a=>`Ayos na lahat, ${a}!`],
 [/^Introduce Yourself, (.+)\.$/,a=>`Preséntate, ${a}.`,a=>`Розкажіть про себе, ${a}.`,a=>`عرّف عن نفسك، \u2068${a}\u2069.`,a=>`${a} عزیز، خودتون رو معرفی کنید.`,a=>`Ipakilala ang sarili mo, ${a}.`],
 [/^Your first day is (.+)\.$/,a=>`Tu primer día es el ${a}.`,a=>`Ваш перший робочий день\u00a0— ${a}.`,a=>`أول يوم شغل: ${a}.`,a=>`اولین روز کارتون ${a} هست.`,a=>`Sa ${a} ang first day mo.`],
 [/^Women’s (\w+)$/,z=>`Mujer ${z}`,z=>`Жіночий ${z}`,z=>`نسائي \u2066${z}\u2069`,z=>`زنانه \u2066${z}\u2069`,z=>`Pambabae ${z}`],
 [/^Men’s (\w+)$/,z=>`Hombre ${z}`,z=>`Чоловічий ${z}`,z=>`رجالي \u2066${z}\u2069`,z=>`مردانه \u2066${z}\u2069`,z=>`Panlalaki ${z}`],
 [/^(\d+)% Complete$/,n=>`${n}% completado`,n=>`Готово ${n}%`,n=>`خلص ${n}%`,n=>`${fd(n)}٪ تموم شده`,n=>`${n}% tapos na`],
 [/^\. It will take about 5 minutes, and you can sign electronically at the end\.$/,()=>'. Son unos 5 minutos, y puedes firmar en línea al final.',()=>'. Це хвилин на 5, а наприкінці все можна підписати онлайн.',()=>'. كلها حوالي 5 دقايق، والتوقيع أونلاين بالآخر.',()=>' پر بشه. حدود ۵ دقیقه طول می‌کشه و آخرش می‌تونید آنلاین امضا کنید.',()=>'. Mga 5 minuto lang ’to, at puwede kang mag-sign online sa dulo.'],
 [/^Finished in (\d+) minutes?\.$/,n=>`Terminaste en ${em(+n)}.`,n=>`Це зайняло ${ua(+n)}.`,n=>`كلها أخدت ${AM(+n)}.`,n=>`توی ${fd(n)} دقیقه تموم شد.`,n=>`Natapos mo sa loob ng ${ln(+n)} minuto.`],
 [/^(\d+) Items? Left$/,n=>+n===1?'Falta 1 respuesta':`Faltan ${n} respuestas`,n=>+n===1?'Залишилася 1 відповідь':`Залишилося ${n} ${um(+n,'відповідь','відповіді','відповідей')}`,n=>+n===1?'باقي جواب واحد':+n===2?'باقي جوابين':`باقي ${n} ${+n<11?'أجوبة':'جواب'}`,n=>`${fd(n)} تا جواب مونده`,n=>`${ln(+n)} sagot na lang ang kulang`],
 [/^Checking ending in (\d+)$/,n=>`Corriente, termina en ${n}`,n=>`Поточний …${n}`,n=>`حساب جاري آخره ${n}`,n=>`حساب جاری، پایان با ${n}`,n=>`Checking, ${n} sa dulo`],
 [/^Savings ending in (\d+)$/,n=>`Ahorros, termina en ${n}`,n=>`Ощадний …${n}`,n=>`حساب توفير آخره ${n}`,n=>`حساب پس‌انداز، پایان با ${n}`,n=>`Savings, ${n} sa dulo`],
 [/^(\$[\d,.]+) an Hour$/,a=>a+' por hora',a=>a+' за годину',a=>`\u2066${a}\u2069 للساعة`,a=>`ساعتی \u2066${a}\u2069`,a=>a+' kada oras'],
 [/^(.+), Manager$/,a=>a+', gerente',a=>a+', керівник',a=>a+'، الإدارة',a=>'مدیر: '+a,a=>a+', manager'],
 [/^The forms can be signed by hand, then scanned or photographed and uploaded here before (.+)\.$/,a=>`Los formularios se pueden firmar a mano, escanear o fotografiar y subir aquí antes del ${a}.`,a=>`Форми можна підписати від руки, відсканувати або сфотографувати й додати тут до ${till(a)}.`,a=>`الأوراق ممكن تتوقّع بالقلم، وتتصوّر بالسكانر أو بالتلفون، وتترفع هون قبل ${a}.`,a=>`فرم‌ها رو می‌شه با خودکار امضا کرد، بعد اسکن کرد یا ازشون عکس گرفت و قبل از ${a} اینجا بارگذاری کرد.`,a=>`Puwedeng pirmahan ang mga form gamit ang ballpen, i-scan o kunan ng picture, tapos i-upload dito bago mag-${a}.`],
 [/^There are (\d+) places to sign, and each one has a yellow tag with a number\.$/,n=>`Hay ${n} lugares para firmar, y cada uno tiene una etiqueta amarilla con un número.`,n=>`Підпис потрібен у ${n} місцях, і кожне позначене жовтою міткою з номером.`,n=>`في ${n} أماكن للتوقيع، وكل واحد عليه علامة صفرا ورقم.`,n=>`${fd(n)} جا برای امضا هست و هر کدوم یه برچسب زرد با شماره داره.`,n=>`May ${ln(+n)} lugar na pipirmahan, at bawat isa ay may dilaw na tag na may number.`],
 [/^First Paycheck (.+)$/,a=>'Primer pago: '+a,a=>'Перша зарплата: '+a,a=>'أول راتب: '+a,a=>'اولین حقوق: '+a,a=>'Unang sahod: '+a],
 [/^(\$[\d,.]+) a Year$/,a=>a+' al año',a=>a+' на рік',a=>`\u2066${a}\u2069 بالسنة`,a=>`سالی \u2066${a}\u2069`,a=>a+' kada taon']];
function say(s,code){const k=LANGS.findIndex(l=>l[1]===code),t=s.trim();if(k<1||!t)return s;const one=x=>WORDS.find(w=>w[0]===x)?.[k]||(()=>{for(const l of LINES){const m=l[0].exec(x);if(m)return l[k](...m.slice(1).map(y=>WORDS.find(w=>w[0]===y)?.[k]||y));}})();
  let r=one(t);if(!r&&t.includes(', ')){const p=t.split(', ').map(x=>one(x)||x);if(p.join(', ')!==t)r=p.join(', ');}return r?s.replace(t,()=>r):s;}
function sayAll(root,code){if(code==='en')return;if(root.nodeType===3){const r=say(root.data,code);if(r!==root.data)root.data=r;return;}if(root.nodeType!==1)return;
  const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);while(w.nextNode())if(!w.currentNode.parentElement.closest('.ink,.glm,.fk,.dtx,style')){const r=w.currentNode.parentElement.tagName==='OUTPUT'&&code==='fa'?fd(w.currentNode.data):say(w.currentNode.data,code);if(r!==w.currentNode.data)w.currentNode.data=r;}
  [root,...root.querySelectorAll('[aria-label]')].forEach(e=>{const a=e.getAttribute('aria-label');if(a)e.setAttribute('aria-label',say(a,code));});}
if(typeof module!=='undefined'&&module.exports)module.exports={LANGS,say};
