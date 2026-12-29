#!/usr/bin/env node
/* Regenerates the pictures of docs/img from the test harness (needs playwright and its chromium). */
const path = require('path');
const { chromium } = require('playwright');
const { tempPage } = require('../test/harness');
const out = (n) => path.join(__dirname, '..', 'docs', 'img', n);
(async () => {
  const b = await chromium.launch();
  const shot = async (name, opts, size, steps) => {
    const p = await b.newPage({ viewport: size });
    await p.goto(tempPage('shot-' + name + '.html', opts));
    await p.waitForSelector('.tree .row[data-id]');
    await p.waitForFunction(() => window.__studio.S.procsLoaded);
    await p.waitForTimeout(900);
    if (steps) await steps(p);
    await p.screenshot({ path: out(name + '.png') });
    await p.close();
  };
  await shot('workbench-dark', { theme: 'dark' }, { width: 1440, height: 860 }, async (p) => {
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))');
    await p.check('.fp-props-all'); await p.waitForTimeout(300);
  });
  await shot('workbench-light', { theme: 'light' }, { width: 1100, height: 760 }, async (p) => {
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Покупатель"))'); await p.waitForTimeout(300);
  });
  await shot('rename-and-warnings', { theme: 'dark' }, { width: 1250, height: 820 }, async (p) => {
    await p.evaluate(() => { window.__moduleHits = [{ line: 12, text: 'Элементы.Номер.Видимость = Ложь;' }, { line: 48, text: 'Если Номер > 0 Тогда' }]; });
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))'); await p.focus('.tree'); await p.keyboard.press('F2');
    await p.keyboard.press('Control+a'); await p.keyboard.type('НомерДок'); await p.keyboard.press('Enter');
    await p.waitForSelector('.mentions:not([hidden])'); await p.waitForTimeout(500);
    await p.click('.chip >> nth=1'); await p.waitForTimeout(500);
  });
  await shot('extension-form-events', {
    theme: 'dark', xmlFile: 'FormExt.xml', ctx: { namePrefix: 'Расш1_' },
    procs: ['Расш1_ПриОткрытииПосле', 'Расш1_НомерПриИзмененииПосле', 'Расш1_ПокупательПриИзмененииПеред', 'Расш1_СформироватьОтчетПеред', 'Расш1_РасшПолеПриИзменении', 'Расш1_РасшКомандаВыполнить'],
  }, { width: 1250, height: 820 }, async (p) => {
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))'); await p.waitForSelector('.ext-events');
    await p.click('.ext-ev:has(.fp-prop-name:text-is("ПриИзменении")) .ext-chip:text-is("Перед")'); await p.waitForTimeout(300);
  });
  await b.close();
  console.log('docs/img обновлены');
})().catch((e) => { console.error(e); process.exit(1); });
