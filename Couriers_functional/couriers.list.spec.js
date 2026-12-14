const fs = require('fs');
const { test, expect } = require('@playwright/test');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const LIST_URL = `${BASE_URL}/distributors/list`;
const USERNAME = 'Super';
const PASSWORD = 'Artur.qa';

const SEARCH_USERNAME = 'Carlos';
const SEARCH_NAME = 'Avagyan';
const NO_RESULTS = 'zzzz_no_courier';

const COL = {
  allowedDebt: 'Թույլատրելի պարտք',
  debtLimit: 'Դեբիտորական պարտքի սահմանաչափ',
  sanitary: 'Սանիտարական գրքույկ',
};

const COLUMNS = [
  'Օգտանուն',
  'Անուն',
  COL.allowedDebt,
  COL.debtLimit,
  'Վճարման ենթակա գումար',
  'Առցանց',
  COL.sanitary,
  'Տեղադիրքի վերջին թարմացում',
  'Օգտատիրոջ կարգավիճակ',
];

const SANITARY_STATUSES = [
  'Կցված չէ',
  'Ստուգման փուլում',
  'Հաստատված',
  'Մերժված',
  'Ժամկետանց',
  'Ժամկետը լրանում է',
];

const RED = 'rgb(206, 10, 78)';
const DEBT_LIMIT_THRESHOLD = 90;


async function login(page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(BASE_URL);
  await page.locator('input[placeholder="username@gmail.com"]').fill(USERNAME);
  await page.locator('input[placeholder="Գաղտնաբառ"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Մուտք' }).click();
  await page.waitForURL(/\/orders/);
}

const rows = (page) => page.locator('tbody tr.ant-table-row');
const byId = (page, id) => page.locator(`[data-test-id="${id}"]`);
const chip = (page, name) => byId(page, `distributors-qf-${name}`);
const searchInput = (page) => page.getByPlaceholder('Որոնել՝ օգտանուն, անուն…');

async function withListResponse(page, action) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/Distributors?') && r.request().method() === 'GET'),
    action(),
  ]);
  expect(response.ok(), `GET ${response.url()} → ${response.status()}`).toBe(true);
  const body = await response.json();
  expect(body.data, `Нет data в ответе: ${JSON.stringify(body).slice(0, 300)}`).toBeTruthy();
  const items = body.data.data;
  await expect(rows(page)).toHaveCount(items.length);
  return { url: decodeURIComponent(response.url()), items, total: body.data.totalRecords };
}

async function openList(page) {
  return withListResponse(page, () => page.goto(LIST_URL));
}

async function columnValues(page, header) {
  const headers = (await page.locator('thead th').allInnerTexts()).map((t) => t.trim());
  const index = headers.findIndex((t) => t.split('\n')[0].trim() === header);
  expect(index, `Колонка "${header}" не найдена`).toBeGreaterThanOrEqual(0);
  return rows(page).evaluateAll(
    (trs, i) => trs.map((tr) => tr.querySelectorAll('td')[i].innerText.replace(/\s+/g, ' ').trim()),
    index
  );
}

async function chipCount(page, name) {
  return Number((await chip(page, name).locator('span').innerText()).trim());
}

async function summaryCounts(page) {
  const text = (await byId(page, 'distributors-summary').innerText()).replace(/\s+/g, ' ');
  const pick = (re) => Number(text.match(re)[1]);
  return {
    total: pick(/(\d+) առաքիչ/),
    online: pick(/(\d+) ակտիվ/),
    offline: pick(/(\d+) պասիվ/),
    noSanitaryBook: pick(/(\d+) առանց սանգրքույկի/),
  };
}

const toNumber = (text) => (text === '—' || text === '' ? null : Number(text.replace(/[^\d.-]/g, '')));

const toTime = (text) => {
  const m = text.match(/(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})/);
  return m ? new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}`).getTime() : null;
};

function expectSorted(values, order, label = '') {
  const list = values.filter((v) => v !== null && !Number.isNaN(v));
  for (let i = 1; i < list.length; i++) {
    const msg = `${label} (${order}): строка ${i + 1}, ${list[i - 1]} → ${list[i]}`;
    if (order === 'asc') expect(list[i], msg).toBeGreaterThanOrEqual(list[i - 1]);
    else expect(list[i], msg).toBeLessThanOrEqual(list[i - 1]);
  }
}

async function getApiToken(request) {
  const response = await request.post(`${BASE_URL}/api/Auth/Managers`, {
    data: { username: USERNAME, password: PASSWORD },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data.token;
}


test.describe('Couriers list (Առաքիչներ)', () => {

  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('OMS-6: "Առաքիչներ" page opens from the side menu', async ({ page }) => {
    const menuItem = page.getByText('Առաքիչներ', { exact: true }).first();
    if (!(await menuItem.isVisible())) {
      await page.getByRole('button', { name: /Առաքիչների կառավարման գործիքներ/ }).first().click();
    }
    await withListResponse(page, () => menuItem.click());

    await expect(page).toHaveURL(/\/distributors\/list/);
    await expect(byId(page, 'distributors-summary')).toBeVisible();
    await expect(page.getByText('Առաքիչների կառավարման գործիքներ').last()).toBeVisible();
    await expect(page.getByText('Առաքիչներ', { exact: true }).last()).toBeVisible();
  });

  test('OMS-7: header counters match the filter chip counts', async ({ page }) => {
    await openList(page);
    const summary = await summaryCounts(page);

    expect(summary.total).toBe(await chipCount(page, 'all'));
    expect(summary.online).toBe(await chipCount(page, 'online'));
    expect(summary.offline).toBe(await chipCount(page, 'offline'));
    expect(summary.noSanitaryBook).toBe(await chipCount(page, 'noValidSanitaryBook'));
    expect(summary.online + summary.offline).toBe(summary.total);
  });

  test('OMS-8: couriers table displays all columns', async ({ page }) => {
    await openList(page);
    const headers = (await page.locator('thead th').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    expect(headers).toEqual(COLUMNS);
  });

  test('OMS-9: search couriers by username', async ({ page }) => {
    await openList(page);
    const { url } = await withListResponse(page, () =>
      searchInput(page).fill(SEARCH_USERNAME)
    );
    expect(url).toContain(`Search=${SEARCH_USERNAME}`);

    const usernames = await columnValues(page, 'Օգտանուն');
    expect(usernames.length).toBeGreaterThan(0);
    const names = await columnValues(page, 'Անուն');
    usernames.forEach((u, i) =>
      expect(`${u} ${names[i]}`.toLowerCase()).toContain(SEARCH_USERNAME.toLowerCase())
    );
  });

  test('OMS-10: search couriers by name', async ({ page }) => {
    await openList(page);
    await withListResponse(page, () => searchInput(page).fill(SEARCH_NAME));

    const names = await columnValues(page, 'Անուն');
    expect(names.length).toBeGreaterThan(0);
    const usernames = await columnValues(page, 'Օգտանուն');
    names.forEach((n, i) => expect(`${usernames[i]} ${n}`.toLowerCase()).toContain(SEARCH_NAME.toLowerCase()));
    expect(names.some((n) => n.toLowerCase().includes(SEARCH_NAME.toLowerCase()))).toBe(true);
  });

  test('OMS-11: empty state is displayed when the search has no results', async ({ page }) => {
    await openList(page);
    await withListResponse(page, () => searchInput(page).fill(NO_RESULTS));

    await expect(rows(page)).toHaveCount(0);
    await expect(page.getByText('Համընկնումներ չկան')).toBeVisible();
    await expect(page.getByText('Փոխեք ֆիլտրը կամ որոնման բառը։')).toBeVisible();
  });

  test('OMS-12: "Ակտիվ" quick filter shows only active couriers', async ({ page }) => {
    await openList(page);
    const expected = await chipCount(page, 'online');
    const { url, total } = await withListResponse(page, () => chip(page, 'online').click());

    expect(url).toContain('QuickFilters=1');
    await expect(chip(page, 'online')).toHaveAttribute('aria-pressed', 'true');
    expect(total).toBe(expected);
    (await columnValues(page, 'Առցանց')).forEach((v) => expect(v).toContain('Այո'));
  });

  test('OMS-13: "Պասիվ" quick filter shows only passive couriers', async ({ page }) => {
    await openList(page);
    const expected = await chipCount(page, 'offline');
    const { url, total } = await withListResponse(page, () => chip(page, 'offline').click());

    expect(url).toContain('QuickFilters=2');
    await expect(chip(page, 'offline')).toHaveAttribute('aria-pressed', 'true');
    expect(total).toBe(expected);
    (await columnValues(page, 'Առցանց')).forEach((v) => expect(v).toContain('Ոչ'));
  });

  test('OMS-14: "Պարտքով" quick filter shows only couriers with debt', async ({ page }) => {
    await openList(page);
    const expected = await chipCount(page, 'withDebt');
    const { url, total, items } = await withListResponse(page, () => chip(page, 'withDebt').click());

    expect(url).toContain('QuickFilters=3');
    await expect(chip(page, 'withDebt')).toHaveAttribute('aria-pressed', 'true');
    expect(total).toBe(expected);
    expect(items.length).toBeGreaterThan(0);
  });

  test('OMS-15: "Առանց սանգրքույկի" quick filter shows only couriers without a valid sanitary book', async ({ page }) => {
    await openList(page);
    const expected = await chipCount(page, 'noValidSanitaryBook');
    const { url, total } = await withListResponse(page, () => chip(page, 'noValidSanitaryBook').click());

    expect(url).toContain('QuickFilters=4');
    await expect(chip(page, 'noValidSanitaryBook')).toHaveAttribute('aria-pressed', 'true');
    expect(total).toBe(expected);
    (await columnValues(page, COL.sanitary)).forEach((v) => expect(v).not.toContain('Հաստատված'));
  });

  test('OMS-16: column filters filter the table', async ({ page }) => {
    await openList(page);

    const usernameFilter = page.locator('thead th', { hasText: 'Օգտանուն' }).locator('input');
    const { url } = await withListResponse(page, () => usernameFilter.fill(SEARCH_USERNAME));
    expect(url).toContain(`Username=${SEARCH_USERNAME}`);
    (await columnValues(page, 'Օգտանուն')).forEach((v) =>
      expect(v.toLowerCase()).toContain(SEARCH_USERNAME.toLowerCase())
    );
    await withListResponse(page, () => usernameFilter.fill(''));

    const sanitaryFilter = page.locator('thead th', { hasText: COL.sanitary }).locator('.ant-select');
    await sanitaryFilter.click();
    await withListResponse(page, () =>
      page.locator('.ant-select-dropdown:visible').getByText('Ժամկետանց', { exact: true }).click()
    );
    await page.keyboard.press('Escape');
    const statuses = await columnValues(page, COL.sanitary);
    expect(statuses.length).toBeGreaterThan(0);
    statuses.forEach((v) => expect(v).toContain('Ժամկետանց'));
  });

  test('OMS-17: sorting by sortable columns in ascending and descending order', async ({ page }) => {
    test.setTimeout(120_000);
    await openList(page);

    const sortable = [
      { header: COL.allowedDebt, parse: toNumber },
      { header: COL.debtLimit, parse: toNumber },
      { header: 'Վճարման ենթակա գումար', parse: toNumber },
      { header: 'Տեղադիրքի վերջին թարմացում', parse: toTime },
    ];
    const sortOrderOf = (url) => (url.match(/Sort\w*=(asc|desc)/i)?.[1] || 'none').toLowerCase();

    for (const { header, parse } of sortable) {
      const th = page.locator('thead th').filter({ hasText: header }).first();
      await expect(th, `Колонка "${header}" не найдена`).toBeVisible();
      const label = th.getByText(header, { exact: true }).first();

      // Кликаем 3 раза (asc → desc → сброс, порядок не важен) и проверяем сортировку на каждом шаге
      const seen = [];
      for (let click = 0; click < 3; click++) {
        const { url } = await withListResponse(page, () => label.click());
        const order = sortOrderOf(url);
        seen.push(order);
        if (order !== 'none') expectSorted((await columnValues(page, header)).map(parse), order, header);
      }
      expect(seen, `${header}: порядок сортировки по кликам`).toContain('asc');
      expect(seen, `${header}: порядок сортировки по кликам`).toContain('desc');

      // Возвращаем колонку в исходное состояние перед следующей
      if (seen[seen.length - 1] !== 'none') await withListResponse(page, () => label.click());
    }
  });

  test('OMS-18: "Մաքրել բոլորը" resets search and all filters', async ({ page }) => {
    const initial = await openList(page);
    const clearAll = byId(page, 'distributors-clear-all');
    await expect(clearAll).toBeDisabled();

    await withListResponse(page, () => searchInput(page).fill('a'));
    await withListResponse(page, () => chip(page, 'offline').click());
    await expect(clearAll).toBeEnabled();

    const after = await withListResponse(page, () => clearAll.click());

    await expect(searchInput(page)).toHaveValue('');
    await expect(chip(page, 'all')).toHaveAttribute('aria-pressed', 'true');
    await expect(chip(page, 'offline')).toHaveAttribute('aria-pressed', 'false');
    expect(after.total).toBe(initial.total);
    await expect(clearAll).toBeDisabled();
  });

  test('OMS-19: show/hide table columns via "Սյուների կարգավորում"', async ({ page }) => {
    await openList(page);
    const settings = byId(page, 'distributors-column-settings');
    const panel = page.locator('[role="dialog"]').filter({ hasText: 'ցուցադրված' });

    await settings.click();
    await expect(panel).toBeVisible();
    await expect(settings).toContainText('9');
    await expect(panel).toContainText('9 / 10');

    const nameToggle = panel.getByRole('button', { name: 'Անուն', exact: true });
    const nameColumn = page.getByRole('columnheader', { name: 'Անուն', exact: true });

    await nameToggle.press('Enter');
    await expect(nameToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(panel).toContainText('8 / 10');
    await expect(nameColumn).toHaveCount(0);

    await nameToggle.press('Enter');
    await expect(nameToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(panel).toContainText('9 / 10');
    await expect(nameColumn).toHaveCount(1);

    await expect(panel.getByRole('button', { name: /Օգտանուն/ })).toHaveAttribute('title', 'Միշտ ցուցադրվում է');
    await panel.getByRole('button', { name: /Վերականգնել/ }).press('Enter');
    await expect(panel).toContainText('9 / 10');
  });

  test('OMS-20: couriers list is downloaded via "Ներբեռնել CSV"', async ({ page }) => {
    const { total } = await openList(page);

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      byId(page, 'export-distributors').click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^Distributors_\d{8}_\d{6}\.csv$/);

    const content = fs.readFileSync(await download.path(), 'utf8').replace(/^﻿/, '');
    const lines = content.split(/\r?\n/).filter(Boolean);
    expect(lines[0]).toContain('Օգտանուն');
    expect(lines[0]).toContain('Սանիտարական գրքույկի կարգավիճակ');
    expect(lines.length - 1).toBe(total);
  });

  test('OMS-21: pagination works and shows correct range info', async ({ page }) => {
    const { total } = await openList(page);
    test.skip(total <= 100, 'Нужно больше 100 курьеров для второй страницы');

    const pager = byId(page, 'distributors-pager');
    await expect(pager.locator('.summary')).toHaveText(`Ցուցադրված է 1–100՝ ${total}-ից`);
    await expect(pager.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(pager.getByRole('button', { name: 'Նախորդ էջ' })).toBeDisabled();

    const page2 = await withListResponse(page, () => pager.getByRole('button', { name: '2', exact: true }).click());
    expect(page2.url).toContain('PageNumber=2');
    await expect(rows(page)).toHaveCount(Math.min(total - 100, 100));
    await expect(pager.locator('.summary')).toHaveText(`Ցուցադրված է 101–${Math.min(total, 200)}՝ ${total}-ից`);
    await expect(pager.getByRole('button', { name: '2', exact: true })).toHaveAttribute('aria-current', 'page');

    await withListResponse(page, () => pager.getByRole('button', { name: 'Նախորդ էջ' }).click());
    await expect(pager.locator('.summary')).toHaveText(`Ցուցադրված է 1–100՝ ${total}-ից`);
    await expect(pager.getByRole('button', { name: '1', exact: true })).toHaveAttribute('aria-current', 'page');
  });

  test('OMS-22: "Ավելացնել առաքիչ" button opens the add courier form', async ({ page }) => {
    await openList(page);
    await byId(page, 'add-distributor').click();

    await expect(page).toHaveURL(/\/distributors\/new/);
    await expect(page.getByText('Նոր առաքիչ').first()).toBeVisible();
    await expect(page.getByPlaceholder('օր. armen.hakobyan')).toBeVisible();
    await expect(page.getByRole('button', { name: /Ստեղծել/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Չեղարկել/ })).toBeVisible();
  });

  test('OMS-23: "Ավելին" dropdown opens with row actions', async ({ page }) => {
    await openList(page);
    await byId(page, 'row-more').first().click();

    const menu = page.locator('.ant-dropdown:visible [role="menu"]');
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('menuitem')).toHaveText([/Խմբագրել/, /Ապաակտիվացնել/, /Ջնջել/]);

    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
  });

  test('OMS-24: sanitary book status badges are displayed correctly', async ({ page }) => {
    await openList(page);
    const statuses = await columnValues(page, COL.sanitary);

    expect(statuses.length).toBeGreaterThan(0);
    statuses.forEach((v) => {
      expect(SANITARY_STATUSES.some((s) => v.endsWith(s)), `Неизвестный статус: "${v}"`).toBe(true);
    });
  });

  test('OMS-25: debt limit percentage is highlighted when it reaches the threshold', async ({ page }) => {
    await openList(page);
    const headers = (await page.locator('thead th').allInnerTexts()).map((t) => t.split('\n')[0].trim());
    const index = headers.indexOf(COL.debtLimit);
    expect(index, `Колонка "${COL.debtLimit}" не найдена`).toBeGreaterThanOrEqual(0);

    const cells = await rows(page).evaluateAll((trs, i) => trs.map((tr) => {
      const td = tr.querySelectorAll('td')[i];
      const el = td.querySelector('*') || td;
      return { text: td.innerText.trim(), color: getComputedStyle(el).color };
    }), index);

    const withPercent = cells.filter((c) => c.text.endsWith('%'));
    expect(withPercent.length).toBeGreaterThan(0);
    withPercent.forEach(({ text, color }) => {
      const value = Number(text.replace('%', ''));
      if (value >= DEBT_LIMIT_THRESHOLD) expect(color, text).toBe(RED);
      else expect(color, text).not.toBe(RED);
    });
  });
});

test.describe('Couriers API', () => {

  test('OMS-26: couriers API returns the list and stats', async ({ request, page }) => {
    const token = await getApiToken(request);
    const headers = { Authorization: `Bearer ${token}` };

    const listResponse = await request.get(`${BASE_URL}/api/Distributors?PageNumber=1&PageSize=100`, { headers });
    expect(listResponse.status()).toBe(200);
    const list = await listResponse.json();
    expect(list.success).toBe(true);
    expect(list.data.data.length).toBeGreaterThan(0);
    expect(list.data.data.length).toBeLessThanOrEqual(100);
    expect(list.data.data[0]).toHaveProperty('username');

    const statsResponse = await request.get(`${BASE_URL}/api/Distributors/stats`, { headers });
    expect(statsResponse.status()).toBe(200);
    const stats = (await statsResponse.json()).data;
    expect(stats.summary.total).toBe(list.data.totalRecords);
    expect(stats.summary.online + stats.summary.offline).toBe(stats.summary.total);
    expect(stats.quickFilters.all).toBe(stats.summary.total);

    await login(page);
    await openList(page);
    const ui = await summaryCounts(page);
    expect(ui.total).toBe(stats.summary.total);
    expect(ui.online).toBe(stats.summary.online);
    expect(ui.offline).toBe(stats.summary.offline);
    expect(ui.noSanitaryBook).toBe(stats.summary.noValidSanitaryBook);
  });
});
