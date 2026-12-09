const fs = require('fs');
const { chromium } = require('playwright');
// QA_WORK holds: qa-run/ (checkout of the commit under test), qa-testdata/, qa-evidence/
const S = process.env.QA_WORK || process.cwd();
const BASE = 'http://localhost:3000';
const EV = S + '/qa-evidence/screens';
fs.mkdirSync(EV, { recursive: true });
const RES = S + '/qa-evidence/results.json';
function record(id, result, actual) {
  const all = fs.existsSync(RES) ? JSON.parse(fs.readFileSync(RES)) : {};
  all[id] = { result, actual, at: new Date().toISOString() };
  fs.writeFileSync(RES, JSON.stringify(all, null, 2));
  console.log(`${id}: ${result} — ${actual}`);
}
const LOG = S + '/qa-evidence/web-server.log';
function lastLinkFor(email) {
  const txt = fs.readFileSync(LOG, 'utf8');
  const re = new RegExp(`Verification link for ${email.replace(/[.+]/g, m => '\\' + m)}:\\s*\\n(\\S+)`, 'g');
  let m, last = null; while ((m = re.exec(txt))) last = m[1]; return last;
}
async function api(page, method, path, body, isForm) {
  return page.evaluate(async ({ method, path, body }) => {
    const opt = { method };
    if (body !== undefined) { opt.body = JSON.stringify(body); opt.headers = { 'content-type': 'application/json' }; }
    const r = await fetch(path, opt); const t = await r.text(); return { status: r.status, body: t.slice(0, 300) };
  }, { method, path, body });
}
async function signupUI(page, name, email, pw, pw2) {
  await page.goto(BASE + '/signup');
  await page.fill('#name', name); await page.fill('#email', email);
  await page.fill('#password', pw); await page.fill('#confirmPassword', pw2 ?? pw);
  await page.click('button:has-text("Create account")');
  await page.waitForTimeout(1500);
}
async function loginUI(page, email, pw) {
  await page.goto(BASE + '/login');
  await page.fill('#email', email); await page.fill('#password', pw);
  await page.click('button:has-text("Sign in")');
  await page.waitForTimeout(2500);
}
async function newUser(browser, tag) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  const email = `qa.${tag.toLowerCase()}.${Date.now()}@example.test`, pw = 'QaPass!234';
  await signupUI(page, `QA ${tag}`, email, pw);
  await page.goto(lastLinkFor(email)); await loginUI(page, email, pw);
  return { ctx, page, email, pw };
}
function db() { return JSON.parse(fs.readFileSync(S + '/qa-run/.local-data/datastore.json', 'utf8')); }
module.exports = { chromium, BASE, EV, record, lastLinkFor, api, signupUI, loginUI, newUser, db, S };
