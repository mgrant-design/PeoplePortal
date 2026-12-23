/* api/_shared/mail-logo.js — the company's tooth on its tile, as the portal's emails show it.
   A PNG, because most mail apps drop SVG. */
const BASE = process.env.PORTAL_URL || 'https://peopleportal.puredental.com';
const mailLogo = (base = BASE) => `<div style="width:30px;height:30px;border-radius:9px;background:rgba(255,255,255,.2);text-align:center;line-height:0"><img src="${String(base).replace(/\/+$/, '')}/mail-icons/tooth.png" width="20" height="20" alt="" style="display:inline-block;width:20px;height:20px;margin-top:5px;border:0"></div>`;
module.exports = { mailLogo };
