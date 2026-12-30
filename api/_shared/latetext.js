/* api/_shared/latetext.js — the text to a new hire who skipped a question on the new hire forms and
   hasn't come back to it. It goes out once, the next morning (api/onboardingdaily), in the language they
   read the forms in, and only to someone who signed up for texts (outbound.sendText). */

const outbound = require('./outbound');
const startdata = require('./startdata');
const ob = require('./onboarding');

const LANGS = ['en', 'es', 'uk', 'ar', 'fa', 'fil'];   // the order of the words below
const WHAT = {
  ssn: ['Social Security Number', 'Número de Seguro Social', 'Номер Social Security (SSN)', 'رقم الضمان الاجتماعي (SSN)', 'شماره سوشال سکیوریتی (SSN)', 'Social Security number (SSN)'],
  right: ['Personal Information', 'Datos personales', 'Особисті дані', 'المعلومات الشخصية', 'مشخصات فردی', 'Personal info'],
  us: ['Work Eligibility', 'Autorización de empleo', 'Право на роботу', 'الأهلية للعمل', 'وضعیت اجازه کار', 'Work eligibility'],
  num: ['Work Eligibility', 'Autorización de empleo', 'Право на роботу', 'الأهلية للعمل', 'وضعیت اجازه کار', 'Work eligibility'],
  tax: ['Taxes', 'Impuestos', 'Податки', 'الضرائب', 'مالیات', 'Tax'],
  tax2: ['Tax Details', 'Detalles de impuestos', 'Податкові деталі', 'تفاصيل الضرائب', 'جزئیات مالیات', 'Tax details'],
  tax3: ['Itemized Deductions', 'Deducciones detalladas', 'Детальні вирахування', 'خصومات مفصّلة', 'کسورات جزئی', 'Itemized deductions'],
  emer: ['Emergency Contact', 'Contacto de emergencia', 'Контакт на всяк випадок', 'شخص للطوارئ', 'تماس اضطراری', 'Emergency contact'],
  cpr: ['CPR and Hepatitis B', 'RCP y hepatitis B', 'CPR і гепатит B', 'الإنعاش (CPR) والتهاب الكبد B', 'احیا (CPR) و هپاتیت B', 'CPR at Hepatitis B'],
  bank: ['Direct Deposit', 'Depósito directo', 'Виплата на рахунок', 'الإيداع المباشر', 'واریز مستقیم', 'Direct deposit'],
};
const TEXT = [
  (x, link) => `Pure Dental: ${x} is still missing from the new hire forms. Add it here: ${link}. Reply STOP to opt out.`,
  (x, link) => `Pure Dental: falta un dato en tus documentos de contratación: ${x}. Agrégalo aquí: ${link}. Responde STOP para no recibir más mensajes.`,
  (x, link) => `Pure Dental: у ваших документах для роботи бракує одного: ${x}. Додайте тут: ${link}. Щоб не отримувати повідомлень, надішліть STOP.`,
  (x, link) => `Pure Dental: باقي معلومة وحدة بأوراق التوظيف: ${x}. للإضافة: \u2066${link}\u2069. لإيقاف الرسائل، أرسل STOP.`,
  (x, link) => `Pure Dental: یه مورد توی فرم‌های استخدامتون مونده: ${x}. اینجا اضافه کنید: \u2066${link}\u2069. برای لغو پیامک‌ها، STOP بفرستید.`,
  (x, link) => `Pure Dental: may isa pang kulang sa mga new hire form mo: ${x}. Idagdag dito: ${link}. I-reply ang STOP kung ayaw mo nang makatanggap ng text.`,
];
function textFor(miss, lang, link) {
  const n = Math.max(0, LANGS.indexOf(lang));
  return WHAT[miss] ? TEXT[n](WHAT[miss][n], link) : '';
}

const WAIT = 12 * 36e5;   // they left the forms at least this long ago, so it is the next morning
const due = (run, now) => !!(run.forms && run.forms.miss && WHAT[run.forms.miss] && !run.late && now - run.forms.at > WAIT && startdata.open(run, now));

/* → how many went out */
async function remind(context, { base, now = Date.now() }) {
  let sent = 0;
  for (const run of (await ob.listRuns()).filter(r => due(r, now))) {
    const at = new Date(now).toISOString();
    /* saved first, so a run that stops half way never texts anyone twice */
    const held = await ob.update(run.id, (r) => (r.late ? r : { ...r, late: { outcome: 'sent', at } }));
    if (!held || held.late.at !== at) continue;
    const { v } = await startdata.readAnswers(run), body = textFor(run.forms.miss, run.forms.lang, startdata.linkOf(run, base));
    const r = await outbound.sendText({ to: (v && v.cell) || run.mobile, name: run.name, body, why: 'Missing answer text for ' + run.name });
    const late = r.sent ? { outcome: r.redirected ? 'test' : 'sent', at, body: outbound.withoutPassword(body) } : /not signed up/.test(r.reason || '') ? { outcome: 'skipped', at } : { outcome: 'failed', at, reason: r.reason || 'not sent' };
    await ob.update(run.id, (x) => ({ ...x, late }));
    if (r.sent) sent++;
  }
  return sent;
}

module.exports = { remind, textFor, due };
