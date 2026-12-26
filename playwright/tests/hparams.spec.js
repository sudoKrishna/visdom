/**
 * Copyright 2017-present, The Visdom Authors
 * All rights reserved.
 *
 * This source code is licensed under the license found in the
 * LICENSE file in the root directory of this source tree.
 *
 */

const { test, expect } = require('@playwright/test');

const RUNS = [
  { layers: [64, 64], optim: { name: 'adam', eps: 1 } },
  { layers: [64, 64], optim: { eps: 1, name: 'adam' } },
  { layers: [64, 64], optim: { name: 'sgd' } },
  { layers: [128], optim: { name: 'sgd' }, blocks: [{ width: 64 }] },
  { layers: [128], optim: { name: 'sgd' }, blocks: [{ width: 128 }] },
];

test.describe('HParams Pane', () => {
  let eid;
  let envs;

  test.beforeEach(async ({ page, request }) => {
    eid = 'hparams-' + Date.now();
    envs = RUNS.map((_, i) => `${eid}-run${i}`);
    const post = async (route, data) => {
      const response = await request.post(route, { data });
      expect(response.ok()).toBeTruthy();
    };
    for (const [i, params] of RUNS.entries()) {
      await post('/experiments/log', { eid: envs[i], params });
    }
    await post('/experiments/hparams', { eid, env_ids: envs });
    await page.goto(`/env/${eid}`);
    await expect(page.locator('.content-hparams')).toBeVisible();
  });

  test.afterEach(async ({ request }) => {
    for (const env of [eid, ...envs]) {
      await request.post('/delete_env', { data: { eid: env } });
    }
  });

  test('compare treats equal list params as identical', async ({ page }) => {
    for (const env of envs.slice(0, 3)) {
      await page.getByLabel(`Select ${env}`).check();
    }
    await page.getByRole('tab', { name: 'Compare' }).click();

    await expect(page.locator('.hparams-compare-lead')).toHaveText(
      'Comparing 3 runs — 1 differ, 1 identical'
    );
  });

  test('filters match list and dict params by content', async ({ page }) => {
    const shown = page.locator('.hparams-filters-count');

    await page.getByLabel('[64,64]').check();
    await expect(shown).toHaveText('showing 3 of 5 runs');

    await page.getByLabel('"adam"').check();
    await expect(shown).toHaveText('showing 2 of 5 runs');
  });

  test('search and labels use the text of nested params', async ({ page }) => {
    const shown = page.locator('.hparams-filters-count');
    const labels = page.locator('.hparams-filter-check');
    await expect(labels.getByText('[{"width":64}]')).toBeVisible();
    await expect(labels.getByText('[{"width":128}]')).toBeVisible();

    await page.getByLabel('Search runs').fill('adam');
    await expect(shown).toHaveText('showing 2 of 5 runs');
  });
});

test('missing experiment fields ignore inherited object properties', async ({
  page,
  request,
}) => {
  const eid = 'hparams-own-fields-' + Date.now();
  const present = eid + '-present';
  const missing = eid + '-missing';
  const post = async (route, data) => {
    const response = await request.post(route, { data });
    expect(response.ok()).toBeTruthy();
  };

  try {
    await post('/experiments/log', {
      eid: present,
      params: { constructor: 42 },
      tags: { ['__proto__']: 'run-tag' },
    });
    await post('/experiments/log', {
      eid: present,
      action: 'metrics',
      metrics: { toString: 0.5 },
    });
    await post('/experiments/log', { eid: missing });
    await post('/experiments/hparams', {
      eid,
      env_ids: [present, missing],
    });
    await page.goto('/env/' + eid);
    await expect(page.locator('.content-hparams')).toBeVisible();

    const row = (id) =>
      page.locator('.hparams-row').filter({
        has: page.getByLabel('Select ' + id, { exact: true }),
      });
    const presentCells = row(present).locator('td');
    const missingCells = row(missing).locator('td');
    await expect(presentCells).toHaveText(['', '42', '0.5', 'run-tag']);
    await expect(missingCells).toHaveText(['', '—', '—', '—']);

    for (const field of ['constructor', 'toString', '__proto__']) {
      const filter = page.locator('.hparams-filter-row').filter({
        has: page.getByText(field, { exact: true }),
      });
      await expect(filter.getByText('include missing (1)')).toBeVisible();
    }

    const constructorFilter = page.locator('.hparams-filter-row').filter({
      has: page.getByText('constructor', { exact: true }),
    });
    await constructorFilter.getByLabel('include missing (1)').uncheck();
    await expect(row(missing)).toHaveCount(0);
    await expect(row(present)).toBeVisible();
  } finally {
    for (const env of [eid, present, missing]) {
      await request.post('/delete_env', { data: { eid: env } });
    }
  }
});
