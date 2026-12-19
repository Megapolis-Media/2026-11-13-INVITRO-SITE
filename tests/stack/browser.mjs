import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

export async function browserCheck(origin,studio,t) {
  const { chromium } = createRequire(import.meta.url)(process.env.INVITRO_PLAYWRIGHT_PATH || 'playwright-core');
  const browser = await chromium.launch({headless:true});
  try {
    for (const width of [390,1366]) {
      const page = await browser.newPage({viewport:{width,height:840},serviceWorkers:'block'});
      page.setDefaultTimeout(7500);
      const failures = [];
      page.on('pageerror',err => failures.push(err.message.slice(0,100)));
      page.on('console',message => {
        if (message.type()==='error' && /React error|hydration/i.test(message.text())) failures.push(message.text().slice(0,100));
      });
      page.on('response',response => {
        const url = new URL(response.url());
        if (url.origin === origin && response.status() >= 400 && !url.pathname.startsWith('/api/')) {
          failures.push(url.pathname+' '+response.status());
        }
      });
      await page.route('**/*',route => new URL(route.request().url()).origin === origin
        ? route.continue() : route.abort());
      const api = page.waitForResponse(res => res.url().startsWith(origin+'/api/event') && res.ok());
      await page.goto(origin+'/',{waitUntil:'domcontentloaded'});
      await api;
      await page.getByText('Команда организаторов',{exact:true}).first().click();
      await page.getByRole('dialog').waitFor();
      await page.keyboard.press('Escape');
      assert.deepEqual(failures,[]);
      if (width > 1000) {
        for (const path of ['/studio','/admin']) {
          await page.goto(origin+path,{waitUntil:'domcontentloaded'});
          const input = page.locator('input[type=password]');
          await input.fill(studio);
          const authenticated = page.waitForResponse(res => res.url().startsWith(origin+'/api/'+(path==='/studio'?'studio':'control')) && res.ok());
          await page.getByRole('button',{name:'Войти',exact:true}).click();
          await authenticated;
          await input.waitFor({state:'hidden'});
          assert.deepEqual(failures,[]);
        }
      }
      t.diagnostic('Chromium ' + width + ' px, static hydration OK');
      await page.close();
    }
  } finally { await browser.close(); }
}
