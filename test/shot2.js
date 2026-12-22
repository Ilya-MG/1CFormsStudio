const fs = require('fs');
const { chromium } = require('playwright');
const { page } = require('./harness');
(async () => {
  const b = await chromium.launch();
  for (const [w, h, name] of [[1100, 760, 'm1100'], [1400, 760, 'w1400'], [720, 760, 'm720'], [480, 760, 'n480']]) {
    const p = await b.newPage({ viewport: { width: w, height: h } });
    fs.writeFileSync('/tmp/h2.html', page({ theme: 'dark' }));
    await p.goto('file:///tmp/h2.html'); await p.waitForSelector('.tree .row[data-id]'); await p.waitForTimeout(800);
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))').catch(() => {});
    await p.waitForTimeout(300);
    await p.screenshot({ path: `/tmp/L-${name}.png` });
    console.log(name, await p.evaluate(() => document.getElementById('studio').className));
    await p.close();
  }
  await b.close();
})();
