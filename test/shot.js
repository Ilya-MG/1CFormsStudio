const fs = require('fs');
const { chromium } = require('playwright');
const { page } = require('./harness');
(async () => {
  const b = await chromium.launch();
  for (const theme of ['dark', 'light']) {
    const p = await b.newPage({ viewport: { width: 1500, height: 880 } });
    fs.writeFileSync('/tmp/h-' + theme + '.html', page({ theme }));
    await p.goto('file:///tmp/h-' + theme + '.html'); await p.waitForSelector('.tree .row[data-id]'); await p.waitForTimeout(700);
    await p.click('.tree .row[data-id]:has(> .nm:text-is("Номер"))'); await p.check('.fp-props-all'); await p.waitForTimeout(300);
    await p.screenshot({ path: `/tmp/s-${theme}-props.png` });
    await p.click('.toolbar .tb.pri'); await p.waitForTimeout(200);
    await p.screenshot({ path: `/tmp/s-${theme}-add.png` });
    await p.click('.tab[data-tab=attrs]'); await p.click('.tree .row:has(> .nm:text-is("Товары"))'); await p.waitForTimeout(300);
    await p.screenshot({ path: `/tmp/s-${theme}-attrs.png` });
    await p.close();
  }
  await b.close();
})();
