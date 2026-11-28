import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/index.js';

test('serves the calculator and isolated assets from Cloudflare without intercepting other studio paths', async (t) => {
  const origin = 'https://feiyastudio.com';
  const paths = [];
  const env = { ASSETS: { fetch: (request) => {
    paths.push(new URL(request.url).pathname);
    return new Response('asset');
  } } };
  const studio = t.mock.method(globalThis, 'fetch', async () => new Response('studio'));

  for (const path of ['/?tool=contribution&section=upgrades', '/assets/sxstx/main.js']) {
    assert.equal(await (await worker.fetch(new Request(origin + path), env)).text(), 'asset');
  }
  assert.deepEqual(paths, ['/index.html', '/assets/sxstx/main.js']);
  for (const path of ['/home/', '/assets/studio.js', '/Beichen/rilu/', '/sitemap.xml', '/ads.txt']) {
    assert.equal(await (await worker.fetch(new Request(origin + path), env)).text(), 'studio');
  }
  assert.equal(studio.mock.callCount(), 5);
});

test('the legacy form redirects to server-time reporting and the report API validates reads', async () => {
  const origin = 'https://feiyastudio.com';
  const redirect = await worker.fetch(new Request(origin + '/submit-target-time.html?season=S6'), {});
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Location'), origin + '/?season=S6&tool=contribution');
  const report = await worker.fetch(new Request(origin + '/api/sxstx/upgrade-reports'), {});
  assert.equal(report.status, 400);
  assert.deepEqual(await report.json(), { error: 'invalid_season' });
  const unknown = await worker.fetch(new Request(origin + '/api/sxstx/other'), {});
  assert.equal(unknown.status, 404);
});
