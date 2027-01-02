// Isolated browser smoke test; never uses the owner's running Hex or real DNS.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const out = process.env.HEX_SCREENSHOTS;
(async () => {
  const { openLocalDatabase } = await import('../local/database.mjs');
  const { startLocalRuntime } = await import('../local/server.mjs');
  const db = openLocalDatabase(':memory:');
  let proof = '',
    requests = [];
  const runtime = await startLocalRuntime({
    db,
    port: 0,
    schedule: false,
    resolver: async (host) => {
      if (host === 'service.example') return [{ address: '8.8.8.8', family: 4 }];
      if (host === 'private.example') return [{ address: '192.168.1.10', family: 4 }];
      throw new Error('Unrecognized test destination');
    },
    transport: async (url, resolved, method) => {
      requests.push({ url: url.href, method });
      return { status: 200, retryAfter: null, body: method === 'GET' ? proof : '' };
    },
  });
  let browser;
  try {
    browser = await chromium.launch({
      headless: true,
      ...(process.env.HEX_CHROMIUM ? { executablePath: process.env.HEX_CHROMIUM } : {}),
    });
    const context = await browser.newContext({ viewport: { width: 1440, height: 960 } });
    await context.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(runtime.url + '/')
        ? route.continue()
        : route.abort(),
    );
    const page = await context.newPage(),
      errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => errors.push(e.message));
    async function shot(name) {
      if (out) {
        fs.mkdirSync(out, { recursive: true });
        await page.screenshot({ path: path.join(out, name + '.png'), fullPage: true });
      }
    }
    const go = (hash) => page.goto(runtime.url + '/' + hash, { waitUntil: 'domcontentloaded' });
    async function create(name, url) {
      await go('#/novo');
      await page.getByRole('heading', { name: 'Novo monitor' }).waitFor();
      await page.getByLabel('Nome', { exact: true }).fill(name);
      await page.getByLabel('URL HTTPS').fill(url);
      await page.getByLabel('Exibir na página de status').check();
      await page.getByRole('button', { name: 'Criar monitor' }).click();
      await page.getByRole('heading', { name, exact: true }).waitFor();
    }
    await go('#/monitores');
    await page.getByRole('heading', { name: 'Meus monitores' }).waitFor();
    assert.equal(await page.locator('.watch-card').count(), 0);
    await shot('empty');
    await create('Public service', 'https://service.example/health');
    assert.equal(requests.length, 0);
    await runtime.tick();
    await create('Private service', 'https://private.example:8443/health');
    await page.getByRole('heading', { name: 'Verifique o controle do serviço' }).waitFor();
    assert.equal(
      await page.getByLabel('Endereço do arquivo').inputValue(),
      'https://private.example:8443/.well-known/hex-verification.txt',
    );
    proof = await page.getByLabel('Conteúdo do arquivo').inputValue();
    assert.match(proof, /^[A-Za-z0-9_-]{43}$/);
    await runtime.tick();
    assert.equal(requests.filter((r) => r.url.includes('private.example')).length, 0);
    await shot('private-verification');
    await page.getByRole('button', { name: 'Verificar controle' }).click();
    await page.getByRole('heading', { name: 'Controle do destino verificado' }).waitFor();
    assert.equal(requests.filter((r) => r.url.includes('private.example')).length, 1);
    assert.equal(requests.at(-1).method, 'GET');
    await runtime.tick();
    assert.equal(requests.at(-1).method, 'HEAD');
    await go('#/monitores');
    await page.locator('.watch-card').filter({ hasText: 'Public service' }).waitFor();
    await shot('monitors');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 1440);
    await page.getByRole('textbox', { name: 'Buscar monitor' }).fill('Private service');
    assert.equal(await page.locator('.watch-card').count(), 1);
    await page.locator('.watch-card-top').filter({ hasText: 'Private service' }).click();
    await page.getByRole('heading', { name: 'Private service', exact: true }).waitFor();
    await shot('detail');
    await go('#/novo');
    await page.getByRole('heading', { name: 'Novo monitor' }).waitFor();
    await shot('new');
    await go('#/status');
    await page.getByText('Public service', { exact: true }).first().waitFor();
    await shot('status');
    await page.setViewportSize({ width: 390, height: 844 });
    await shot('status-mobile');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await go('#/monitores');
    await page.getByRole('heading', { name: 'Meus monitores' }).waitFor();
    await shot('monitors-mobile');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('link', { name: 'Incidentes', exact: true }).click();
    await page.getByRole('heading', { name: 'Incidentes', exact: true }).waitFor();
    assert.deepEqual(errors, []);
    console.log(
      'PASS isolated desktop/mobile browser: empty install, dynamic cadastro, LAN proof, monitor list/search/details, public status, navigation; no external target requests.',
    );
  } finally {
    await browser?.close();
    await runtime.close();
    db.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
