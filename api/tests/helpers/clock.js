/* The tests run on a set day, so a change of year or a weekend never changes what they see. The clock
   starts at this time and runs from there. Loaded before every test file (npm test, and the deploy). */
const START = Date.parse(process.env.TEST_CLOCK || '2026-12-30T15:00:00Z');
const Real = Date, began = Real.now(), now = () => START + (Real.now() - began);
global.Date = class Date extends Real {
  constructor(...a) { if (a.length) super(...a); else super(now()); }
  static now() { return now(); }
};
/* a screen's code run in a sandbox of its own reads the same clock */
const vm = require('vm');
for (const name of ['createContext', 'runInNewContext']) {
  const was = vm[name], at = name === 'createContext' ? 0 : 1;
  vm[name] = function (...a) { a[at] = a[at] || {}; if (!('Date' in a[at])) a[at].Date = global.Date; return was.apply(vm, a); };
}
