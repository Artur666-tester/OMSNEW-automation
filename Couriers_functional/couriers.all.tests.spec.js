'use strict';

// Все тесты курьеров в одном файле.
// Собран из: couriers.list.spec.js, couriers.add.spec.js, couriers.details.edit.spec.js, couriers.edit.deactivate.delete.spec.js, couriers.api.spec.js.
// Каждый исходный файл обёрнут в свой блок { ... }, чтобы их константы и хелперы не конфликтовали.
// Запуск: npx playwright test couriers.all.tests.spec.js

// ===================== couriers.list.spec.js =====================
{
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
}

// ===================== couriers.add.spec.js =====================
{
const path = require('path');
const fs = require('fs');
const os = require('os');
const { test, expect } = require('@playwright/test');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const LIST_URL = `${BASE_URL}/distributors/list`;
const FORM_URL = `${BASE_URL}/distributors/new`;
const USERNAME = 'Super';
const PASSWORD = 'Artur.qa';
const EXISTING_COURIER = 'Carlos';

const MSG = {
  required: 'Պարտադիր դաշտ:',
  username: 'Օգտանունը պետք է պարունակի առնվազն՝ 5 և առավելագույնը՝ 25 սիմվոլ',
  usernameSpaces: 'Մուտքանունը չի կարող պարունակել բացատներ:',
  usernameLatin: 'Օգտանունը կարող է պարունակել միայն լատինատառեր, թվեր և «.», «_», «-» նշանները',
  phoneChars: 'Հեռախոսահամարը կարող է պարունակել միայն թվեր (թույլատրվում են «+» նշանը սկզբում, բացատ, «(», «)» և «-»)',
  name: 'Անունը պետք է պարունակի առնվազն՝ 2 և առավելագույնը՝ 64 սիմվոլ',
  phone: 'Հեռախոսահամարը պետք է պարունակի առնվազն՝ 9 և առավելագույնը՝ 64 սիմվոլ',
  emailFormat: 'Սխալ էլ. հասցե:',
  emailLength: 'Էլեկտրոնային հասցեն պետք է պարունակի առնվազն՝ 6 և առավելագույնը՝ 64 սիմվոլ',
  password: 'Նվազագույնը 8 նիշ՝ 1 մեծատառ, 1 փոքրատառ, 1 թիվ, 1 խորհրդանիշ:',
  passwordMismatch: 'Գաղտնաբառերը չեն համընկնում',
  tin: 'Ուղիղ 8 թվանշան',
  bankAccount: 'Հաշվեհամարը պետք է լինի ուղիղ 16 թվանշան',
  tipShare: 'Արժեքը պետք է լինի 0–100, առավելագույնը 2 տասնորդական:',
  softPosEmail: 'Սոֆտ տերմինալի դեպքում էլ. հասցեն պարտադիր է:',
};

const VALID = {
  name: 'AutotestCourier',
  phone: '+37494700804',
  email: 'autotest.courier@example.com',
  password: 'Valid123!',
};

const uniqueUsername = () => `autotest${Date.now().toString().slice(-9)}`;

async function login(page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(BASE_URL);
  await page.locator('input[placeholder="username@gmail.com"]').fill(USERNAME);
  await page.locator('input[placeholder="Գաղտնաբառ"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Մուտք' }).click();
  await page.waitForURL(/\/orders/);
}

async function openForm(page) {
  await page.goto(FORM_URL);
  await expect(page.locator('#username')).toBeVisible();
}

const byId = (page, id) => page.locator(`[data-test-id="${id}"]`);
const field = (page, id) => page.locator(`#${id}`);
const formItem = (page, id) =>
  field(page, id).locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " ant-form-item ")][1]');
const fieldError = (page, id) => formItem(page, id).locator('.ant-form-item-explain-error');
const fieldErrors = (page, id) => formItem(page, id).locator('.ant-form-item-explain');
const dateValue = (page, id) => field(page, id).locator('.value');

async function typeAndBlur(page, id, value) {
  const input = field(page, id);
  await input.fill('');
  await input.fill(value);
  await input.blur();
}

async function expectError(page, id, value, message) {
  await typeAndBlur(page, id, value);
  await expect(fieldErrors(page, id), `${id} = "${value}"`).toContainText(message);
}

async function expectNoError(page, id, value) {
  await typeAndBlur(page, id, value);
  await expect(fieldError(page, id), `${id} = "${value}"`).toHaveCount(0);
}

async function fillRequired(page, username = uniqueUsername()) {
  await field(page, 'username').fill(username);
  await field(page, 'name').fill(VALID.name);
  await field(page, 'phone').fill(VALID.phone);
  await field(page, 'email').fill(VALID.email);
  await field(page, 'password').fill(VALID.password);
  await field(page, 'confirmPassword').fill(VALID.password);
  return username;
}

function parseMultipart(body) {
  const result = {};
  const re = /name="([^"]+)"(?:; filename="[^"]*")?\r\n(?:Content-Type: [^\r\n]+\r\n)?\r\n([\s\S]*?)\r\n--/g;
  let m;
  while ((m = re.exec(body)) !== null) result[m[1]] = m[2];
  return result;
}

async function blockCreate(page) {
  const calls = [];
  await page.route('**/api/Distributors', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    const buffer = route.request().postDataBuffer();
    calls.push(parseMultipart(buffer ? buffer.toString('utf8') : ''));
    return route.fulfill({
      status: 400,
      contentType: 'application/json',
      body: JSON.stringify({ success: false, data: null, warnings: ['Blocked by autotest'] }),
    });
  });
  return calls;
}

async function submitAndCapture(page, calls) {
  const before = calls.length;
  await byId(page, 'distributor-form-submit').click();
  await expect.poll(() => calls.length, { message: 'Форма не отправила POST /api/Distributors' }).toBeGreaterThan(before);
  return calls[calls.length - 1];
}

const todayDdMmYyyy = () => {
  const d = new Date();
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
};

async function pickDay(page, pickerId, day) {
  await field(page, pickerId).click();
  const calendar = page.locator('[role="dialog"]:visible').last();
  await expect(calendar).toBeVisible();
  await calendar.locator('[aria-disabled="false"]').getByText(String(day), { exact: true }).last().click();
}

function tempFile(name, content) {
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, content);
  return file;
}

const PNG_1PX = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);

async function getApiToken(request) {
  const response = await request.post(`${BASE_URL}/api/Auth/Managers`, {
    data: { username: USERNAME, password: PASSWORD },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data.token;
}

async function findCourierByUsername(request, username) {
  const token = await getApiToken(request);
  const response = await request.get(`${BASE_URL}/api/Distributors?PageNumber=1&PageSize=100&Username=${username}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data.data.find((c) => c.username === username);
}

test.describe('Add courier form (Նոր առաքիչ)', () => {
  let createCalls;

  test.beforeEach(async ({ page }) => {
    await login(page);
    createCalls = await blockCreate(page);
  });

  test('OMS-27: "Ավելացնել առաքիչ" opens the "Նոր առաքիչ" page', async ({ page }) => {
    await page.goto(LIST_URL);
    await byId(page, 'add-distributor').click();

    await expect(page).toHaveURL(/\/distributors\/new/);
    await expect(page.getByText('Նոր առաքիչ').last()).toBeVisible();
    await expect(page.getByText('7 բաժին · 51 դաշտ · պարտադիր՝ 7')).toBeVisible();
    await expect(byId(page, 'distributor-form-cancel')).toBeVisible();
    await expect(byId(page, 'distributor-form-submit')).toBeVisible();
  });

  test('OMS-28: sections navigation panel scrolls to the selected section', async ({ page }) => {
    await openForm(page);
    const counter = page.getByText(/^\d\/7$/).first();
    await expect(counter).toHaveText('1/7');

    for (const n of [5, 3, 7, 1]) {
      await byId(page, `rail-section-${n}`).click();
      await expect(counter).toHaveText(`${n}/7`);
    }
  });

  test('OMS-29: onboarding hint can be navigated and closed', async ({ page }) => {
    await openForm(page);
    const hint = byId(page, 'form-step-hint');

    await expect(hint).toContainText('ՔԱՅԼ 1 / 7');
    await byId(page, 'form-step-hint-action').click();
    await expect(hint).toContainText('ՔԱՅԼ 2 / 7');

    await hint.getByRole('button', { name: 'Փակել' }).click();
    await expect(hint).toBeHidden();
  });

  test('OMS-32: validation errors are shown when required fields are empty', async ({ page }) => {
    await openForm(page);
    await byId(page, 'distributor-form-submit').click();

    for (const id of ['username', 'name', 'phone', 'email', 'password', 'confirmPassword']) {
      await expect(fieldErrors(page, id), id).toContainText(MSG.required);
    }
    await expect(page.getByText('6 սխալ · 1 բաժին')).toBeVisible();
    await expect(page).toHaveURL(/\/distributors\/new/);
    expect(createCalls).toHaveLength(0);
  });

  test('OMS-33: "Օգտանուն" accepts 5–25 characters without spaces', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'username', 'abcd', MSG.username);
    await expectNoError(page, 'username', 'abcde');
    await expectNoError(page, 'username', 'a'.repeat(25));
    await expectError(page, 'username', 'a'.repeat(26), MSG.username);
    await expectError(page, 'username', 'test user', MSG.usernameSpaces);
    await expectNoError(page, 'username', 'test_user.1');
  });

  test('OMS-33: "Օգտանուն" rejects non-Latin characters', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'username', 'Արմեն123', MSG.usernameLatin);
    await expectError(page, 'username', 'Иван1234', MSG.usernameLatin);
    await expectNoError(page, 'username', 'test_user.1');
  });

  test('OMS-35: "Անուն" accepts 2–64 characters', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'name', 'A', MSG.name);
    await expectNoError(page, 'name', 'Ab');
    await expectNoError(page, 'name', 'A'.repeat(64));
    await expectError(page, 'name', 'A'.repeat(65), MSG.name);
  });

  test('OMS-36: "Հեռախոս" accepts 9–64 characters', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'phone', '12345678', MSG.phone);
    await expectNoError(page, 'phone', '123456789');
    await expectNoError(page, 'phone', '+374 94 70-08-04');
    await expectError(page, 'phone', '1'.repeat(65), MSG.phone);
  });

  test('OMS-36: "Հեռախոս" rejects letters', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'phone', 'abcdefghij', MSG.phoneChars);
    await expectNoError(page, 'phone', '+374 94 70-08-04');
  });

  test('OMS-37: "Էլեկտրոնային հասցե" accepts only a valid email of 6–64 characters', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'email', 'testmail.ru', MSG.emailFormat);
    await expectError(page, 'email', 'test@x', MSG.emailFormat);
    await expectError(page, 'email', 'a@b.c', MSG.emailLength);
    await expectError(page, 'email', `${'a'.repeat(60)}@m.ru`, MSG.emailLength);
    await expectNoError(page, 'email', 'test@mail.ru');
  });

  test('OMS-38: only one preferred language can be selected', async ({ page }) => {
    await openForm(page);
    const chip = (code) => byId(page, `language-chip-${code}`);

    await expect(chip('hy')).toHaveAttribute('aria-checked', 'true');
    await expect(chip('en')).toHaveAttribute('aria-checked', 'false');

    await chip('en').click();
    await expect(chip('en')).toHaveAttribute('aria-checked', 'true');
    await expect(chip('hy')).toHaveAttribute('aria-checked', 'false');
    await expect(chip('ru')).toHaveAttribute('aria-checked', 'false');

    await chip('more').click();
    const moreList = page.locator('.ant-dropdown:visible, [role="menu"]:visible, [role="listbox"]:visible').last();
    await expect(moreList).toContainText('Հինդի');
    await expect(moreList).toContainText('Ֆրանսերեն');
    await moreList.getByText('Ֆրանսերեն').first().click();

    for (const code of ['hy', 'en', 'ru']) await expect(chip(code)).toHaveAttribute('aria-checked', 'false');
    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(payload.language).toBe('fr');
  });

  test('OMS-39: password must meet complexity rules', async ({ page }) => {
    await openForm(page);

    for (const weak of ['short1!', 'alllower1!', 'ALLUPPER1!', 'NoDigits!!', 'NoSymbol12']) {
      await expectError(page, 'password', weak, MSG.password);
    }
    await expectNoError(page, 'password', VALID.password);
  });

  test('OMS-40: error is shown when the password confirmation does not match', async ({ page }) => {
    await openForm(page);
    await typeAndBlur(page, 'password', VALID.password);

    await expectError(page, 'confirmPassword', 'Other123!', MSG.passwordMismatch);
    await expectNoError(page, 'confirmPassword', VALID.password);
  });

  test('OMS-41: "Հզորի օգտատեր" toggle can be enabled and is sent', async ({ page }) => {
    await openForm(page);
    const toggle = field(page, 'isHzorUser');

    await expect(toggle).toHaveAttribute('aria-checked', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(payload.isHzorUser).toBe('true');
  });

  test('OMS-42: cooperation type can be switched between "Գործընկեր" and "Աշխատակից"', async ({ page }) => {
    await openForm(page);
    const group = field(page, 'distributorCooperationType');
    const partner = group.getByRole('radio', { name: /Գործընկեր/ });
    const employee = group.getByRole('radio', { name: /Աշխատակից/ });

    await expect(partner).toHaveAttribute('aria-checked', 'true');
    await employee.click();
    await expect(employee).toHaveAttribute('aria-checked', 'true');
    await expect(partner).toHaveAttribute('aria-checked', 'false');

    await fillRequired(page);
    const employeePayload = await submitAndCapture(page, createCalls);

    await partner.click();
    await expect(partner).toHaveAttribute('aria-checked', 'true');
    const partnerPayload = await submitAndCapture(page, createCalls);

    expect(partnerPayload.distributorCooperationType).toBe('1');
    expect(employeePayload.distributorCooperationType).not.toBe('1');
  });

  test('OMS-43: contract date defaults to today and can be changed', async ({ page }) => {
    await openForm(page);
    const date = dateValue(page, 'contractDate');

    await expect(date).toHaveText(todayDdMmYyyy());
    await pickDay(page, 'contractDate', 15);
    await expect(date).toHaveText(/^15\.\d{2}\.\d{4}$/);

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(new Date(payload.contractDate).getDate()).toBe(15);
  });

  test('OMS-44: "Առաքման գործընկեր" and "Տարածաշրջան" dropdowns support search and selection', async ({ page }) => {
    await openForm(page);

    await field(page, 'distributionPartner').click();
    await expect(page.locator('.ant-select-dropdown:visible')).toBeVisible();
    await page.keyboard.press('Escape');

    await field(page, 'area').click();
    const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    await expect(options.first()).toBeVisible();
    const firstName = (await options.first().innerText()).trim();

    await field(page, 'area').fill(firstName.slice(0, 3));
    await expect(options.first()).toContainText(firstName.slice(0, 3));
    await options.first().click();
    await expect(formItem(page, 'area')).toContainText(firstName);

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(payload.area).toBeTruthy();
  });

  test('OMS-45: "ՀՎՀՀ" accepts exactly 8 digits', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'taxpayerIdentificationNumber', '1234567', MSG.tin);
    await expectError(page, 'taxpayerIdentificationNumber', 'abcdefgh', MSG.tin);
    await expectNoError(page, 'taxpayerIdentificationNumber', '12345678');
    await typeAndBlur(page, 'taxpayerIdentificationNumber', '123456789');
    await expect(field(page, 'taxpayerIdentificationNumber')).toHaveValue('12345678');
  });

  test('OMS-46: "ԱՁ-ի հաշվեհամար" accepts exactly 16 digits', async ({ page }) => {
    await openForm(page);
    const id = 'individualEntrepreneurBankAccount';

    await expectError(page, id, '123456789012345', MSG.bankAccount);
    await expectError(page, id, '12345678901234567', MSG.bankAccount);
    await expectError(page, id, 'abcd567890123456', MSG.bankAccount);
    await expectNoError(page, id, '1234567890123456');
    await expect(field(page, id)).toHaveValue('1234 5678 9012 3456');
  });

  test('OMS-47: "Իրավաբանական անձի էլ. հասցե" accepts only a valid email', async ({ page }) => {
    await openForm(page);

    await expectError(page, 'legalEmailAddress', 'legalmail', MSG.emailFormat);
    await expectNoError(page, 'legalEmailAddress', 'legal@mail.am');
  });

  test('OMS-48: "Հարկման ռեժիմ" dropdown shows options and sends the selection', async ({ page }) => {
    await openForm(page);

    await field(page, 'taxRegime').click();
    const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    await expect(options).toHaveText(['ԱԱՀ (1)', 'Առանց ԱԱՀ (2)', 'Շրջանառու (3)', 'Միկրո (7)']);
    await options.filter({ hasText: 'Միկրո (7)' }).click();
    await expect(formItem(page, 'taxRegime')).toContainText('Միկրո (7)');

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(payload.taxRegime).toBe('7');
  });

  test('OMS-49: "Ֆինանսական ծառայության սակագին" dropdown supports search and selection', async ({ page }) => {
    await openForm(page);
    await expect(page.getByText('Կորոշվի սակագին ընտրելուց հետո')).toBeVisible();

    await field(page, 'financeTariffId').click();
    const options = page.locator('.ant-select-dropdown:visible .ant-select-item-option');
    await expect(options.first()).toBeVisible();
    const tariff = (await options.first().innerText()).trim();
    const vehicle = tariff.split('·')[0].trim();
    await options.first().click();

    await expect(formItem(page, 'financeTariffId')).toContainText(tariff);
    await expect(page.getByText(`${vehicle} — սակագնից`)).toBeVisible();

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    expect(payload.financeTariffId).toBeTruthy();
  });

  test('OMS-50: "Դեբիտորական պարտքի սահմանաչափ" accepts only 0–100', async ({ page }) => {
    await openForm(page);
    const input = field(page, 'receivableLimit');

    await typeAndBlur(page, 'receivableLimit', '-1');
    await expect(input).toHaveValue('0.00');
    await typeAndBlur(page, 'receivableLimit', '101');
    await expect(input).toHaveValue('100.00');
    await typeAndBlur(page, 'receivableLimit', '50');
    await expect(input).toHaveValue('50.00');
    await expectError(page, 'receivableLimit', '12.345', MSG.tipShare);
    await typeAndBlur(page, 'receivableLimit', 'abc');
    await expect(input).toHaveValue('');
  });

  test('OMS-51: "Թեյավճարի մասնաբաժին" accepts 0–100 with max 2 decimals', async ({ page }) => {
    await openForm(page);
    const input = field(page, 'tipShare');

    await typeAndBlur(page, 'tipShare', '-1');
    await expect(input).toHaveValue('0.00');
    await typeAndBlur(page, 'tipShare', '101');
    await expect(input).toHaveValue('100.00');
    await expectError(page, 'tipShare', '12.345', MSG.tipShare);
    await expectNoError(page, 'tipShare', '12.34');
  });

  test('OMS-52: monthly accounting fee accepts only non-negative numbers', async ({ page }) => {
    await openForm(page);
    const input = field(page, 'taxPayerChargingAmount');

    await typeAndBlur(page, 'taxPayerChargingAmount', '-1');
    await expect(input).toHaveValue('0');
    await typeAndBlur(page, 'taxPayerChargingAmount', 'abc');
    await expect(input).toHaveValue('');
    await typeAndBlur(page, 'taxPayerChargingAmount', '5000');
    await expect(input).toHaveValue(/^5,?000$/);
  });

  test('OMS-53: "Գանձում" toggles in Debt / Salary / Savings blocks work', async ({ page }) => {
    await openForm(page);
    const toggles = ['fundDeposit', 'salaryFundDeposit', 'saveDeposit'];

    for (const id of toggles) {
      const toggle = field(page, id);
      await expect(toggle, id).toHaveAttribute('aria-checked', 'false');
      await toggle.press('Space');
      await expect(toggle, id).toHaveAttribute('aria-checked', 'true');
    }

    await fillRequired(page);
    const payload = await submitAndCapture(page, createCalls);
    for (const id of toggles) expect(payload[id], id).toBe('true');
  });

  test('OMS-54: terminal type switch shows the correct fields', async ({ page }) => {
    await openForm(page);
    const group = field(page, 'posTerminalType');
    const standard = group.getByRole('radio', { name: /Ստանդարտ/ });
    const soft = group.getByRole('radio', { name: /Soft/ });

    await expect(standard).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'softPosEmail')).toHaveCount(0);

    await soft.click();
    await expect(soft).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'softPosEmail')).toBeVisible();

    await fillRequired(page);
    await byId(page, 'distributor-form-submit').click();
    await expect(fieldErrors(page, 'softPosEmail')).toContainText(MSG.softPosEmail);
    expect(createCalls).toHaveLength(0);

    await standard.click();
    await expect(field(page, 'softPosEmail')).toHaveCount(0);
  });

  test('OMS-55: equipment issue dates can be selected', async ({ page }) => {
    await openForm(page);

    for (const id of ['posProvidedDate', 'bagProvidedDate', 'transportProvidedDate']) {
      await expect(dateValue(page, id), id).toHaveText('օր.ամիս.տարի');
      await pickDay(page, id, 10);
      await expect(dateValue(page, id), id).toHaveText(/^10\.\d{2}\.\d{4}$/);
    }
  });

  test('OMS-56: certificate password is enabled only after a .p12 file is selected', async ({ page }) => {
    await openForm(page);
    const certPassword = field(page, 'certPassword');

    await expect(byId(page, 'certificate-input')).toHaveAttribute('accept', '.p12');
    await expect(certPassword).toBeDisabled();

    await byId(page, 'certificate-input').setInputFiles(tempFile('autotest.p12', Buffer.from([0x30, 0x82, 0x01, 0x00])));
    await expect(certPassword).toBeEnabled();
    await expect(page.getByText('autotest.p12')).toBeVisible();
  });

  test('OMS-57: sanitary book pages and expiry date can be filled', async ({ page }) => {
    await openForm(page);

    await byId(page, 'sanitary-first-input').setInputFiles(tempFile('autotest-page1.png', PNG_1PX));
    await byId(page, 'sanitary-last-input').setInputFiles(tempFile('autotest-page2.png', PNG_1PX));
    await expect(page.getByText('autotest-page1.png')).toBeVisible();
    await expect(page.getByText('autotest-page2.png')).toBeVisible();

    await field(page, 'sanitaryBookActiveEndDate').click();
    const calendar = page.locator('[role="dialog"]:visible').last();
    const today = new Date().getDate();
    if (today > 1) {
      await expect(calendar.locator('[aria-disabled="true"]').getByText(String(today - 1), { exact: true }).last()).toBeVisible();
    }
    await calendar.locator('[aria-disabled="false"]').getByText(String(today), { exact: true }).first().click();
    await expect(dateValue(page, 'sanitaryBookActiveEndDate')).toHaveText(todayDdMmYyyy());
  });

  test('OMS-58: "Չեղարկել" discards changes and returns to the couriers list', async ({ page }) => {
    await openForm(page);
    await expect(page.getByText('Չպահպանված փոփոխությունները կկորչեն')).toBeVisible();
    await field(page, 'username').fill('autotest_cancel');

    await byId(page, 'distributor-form-cancel').click();
    await expect(page).toHaveURL(/\/distributors\/list/);
    expect(createCalls).toHaveLength(0);

    await page.goto(FORM_URL);
    await expect(field(page, 'username')).toHaveValue('');
  });
});

test.describe('Add courier: create with auto cleanup', () => {
  let createdUsernames;

  test.beforeEach(async ({ page }) => {
    createdUsernames = [];
    await login(page);
  });

  test.afterEach(async ({ request }) => {
    const token = await getApiToken(request);
    for (const username of createdUsernames.filter((u) => u.startsWith('autotest'))) {
      const courier = await findCourierByUsername(request, username);
      if (courier) {
        await request.delete(`${BASE_URL}/api/Distributors/${courier.id}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
      }
    }
  });

  async function submitForReal(page) {
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/Distributors') && r.request().method() === 'POST'),
      byId(page, 'distributor-form-submit').click(),
    ]);
    return response;
  }

  test('OMS-30: courier is created with only the required fields filled', async ({ page, request }) => {
    await openForm(page);
    const username = await fillRequired(page);
    createdUsernames.push(username);

    const response = await submitForReal(page);
    expect(response.status()).toBe(200);
    expect((await response.json()).success).toBe(true);

    const courier = await findCourierByUsername(request, username);
    expect(courier).toBeTruthy();
    expect(courier.name).toBe(VALID.name);
  });

  test('OMS-31: courier is created with all fields filled', async ({ page, request }) => {
    await openForm(page);
    const username = await fillRequired(page);
    createdUsernames.push(username);

    await field(page, 'address').fill('ք. Երևան, Հյուսիսային պող. 3');
    await field(page, 'individualEntrepreneurName').fill('Autotest Legal');
    await field(page, 'taxpayerIdentificationNumber').fill('12345678');
    await field(page, 'legalAddress').fill('ք. Երևան, Արշակունյաց պող. 41/2');
    await field(page, 'legalEmailAddress').fill('legal@example.com');
    await field(page, 'individualEntrepreneurBankAccount').fill('1234567890123456');
    await field(page, 'crn').fill('269.110.1078943');
    await field(page, 'sn').fill('ՍՊ 0472913');
    await field(page, 'cashierId').fill('1');
    await field(page, 'dep').fill('1');
    await field(page, 'receivableLimit').fill('50');
    await field(page, 'tipShare').fill('10');
    await field(page, 'taxPayerChargingAmount').fill('1000');
    await field(page, 'bag').fill('Autotest bag');
    await field(page, 'providedTransport').fill('Autotest transport');
    for (const id of ['taxRegime', 'financeTariffId']) {
      await field(page, id).click();
      await expect(page.locator('.ant-select-dropdown:visible .ant-select-item-option').first()).toBeVisible();
      await field(page, id).press('Enter');
      await expect(formItem(page, id).locator('.ant-select-selection-item, .ant-select-content')).not.toHaveText(/Ընտրված չէ|Որոնել սակագին…/);
    }

    const response = await submitForReal(page);
    expect(response.status(), await response.text()).toBe(200);

    const courier = await findCourierByUsername(request, username);
    expect(courier).toBeTruthy();
    expect(courier.receivableLimit).toBe(50);
  });

  test('OMS-34: courier cannot be created with an existing username', async ({ page }) => {
    await openForm(page);
    await fillRequired(page, EXISTING_COURIER);

    const response = await submitForReal(page);
    expect(response.ok()).toBe(false);
    await expect(page).toHaveURL(/\/distributors\/new/);
    await expect(page.getByText(/Ձևաթուղթը չի ուղարկվել/)).toBeVisible();
  });

  test('OMS-59: created courier is displayed in the list and counters are updated', async ({ page }) => {
    await page.goto(LIST_URL);
    const totalBefore = Number((await byId(page, 'distributors-qf-all').locator('span').innerText()).trim());

    await openForm(page);
    const username = await fillRequired(page);
    createdUsernames.push(username);
    const response = await submitForReal(page);
    expect(response.status()).toBe(200);

    await page.goto(LIST_URL);
    await expect(byId(page, 'distributors-qf-all').locator('span')).toHaveText(String(totalBefore + 1));
    await page.getByPlaceholder('Որոնել՝ օգտանուն, անուն…').fill(username);
    const row = page.locator('tbody tr.ant-table-row').filter({ hasText: username });
    await expect(row).toHaveCount(1);
    await expect(row).toContainText(VALID.name);
  });

  test('OMS-60: create courier API returns success for valid data', async ({ request }) => {
    const token = await getApiToken(request);
    const username = uniqueUsername();
    createdUsernames.push(username);

    const response = await request.post(`${BASE_URL}/api/Distributors`, {
      headers: { Authorization: `Bearer ${token}` },
      multipart: {
        role: '1',
        username,
        name: VALID.name,
        phone: VALID.phone,
        email: VALID.email,
        isHzorUser: 'false',
        distributorCooperationType: '1',
        contractDate: new Date().toISOString(),
        fundDeposit: 'false',
        salaryFundDeposit: 'false',
        saveDeposit: 'false',
        posTerminalType: '1',
        newFinanceUser: 'true',
        language: 'hy',
        password: VALID.password,
        confirmPassword: VALID.password,
      },
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).success).toBe(true);

    const courier = await findCourierByUsername(request, username);
    expect(courier).toBeTruthy();
  });
});
}

// ===================== couriers.details.edit.spec.js =====================
{
const { test, expect } = require('@playwright/test');
const fs = require('fs');
const os = require('os');
const path = require('path');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const API = `${BASE_URL}/api`;
const LIST_URL = `${BASE_URL}/distributors/list`;
const USERNAME = 'Super';
const PASSWORD = 'Artur.qa';

const MSG = {
  required: 'Պարտադիր դաշտ:',
  saved: 'Փոփոխությունները հաջողությամբ պահպանվեցին:',
  notFound: 'Առաքիչը չի գտնվել:',
  connectionError: 'Կապի խափանում, թարմացրե՛ք էջը։',
  usernameLocked: 'Կողպված է — օգտանունը չի փոխվում ստեղծումից հետո:',
  name: 'Անունը պետք է պարունակի առնվազն՝ 2 և առավելագույնը՝ 64 սիմվոլ',
  phone: 'Հեռախոսահամարը պետք է պարունակի առնվազն՝ 9 և առավելագույնը՝ 64 սիմվոլ',
  email: 'Սխալ էլ. հասցե:',
  tin: 'Ուղիղ 8 թվանշան',
  bankAccount: 'Հաշվեհամարը պետք է լինի ուղիղ 16 թվանշան',
  tipShare: 'Արժեքը պետք է լինի 0–100, առավելագույնը 2 տասնորդական:',
  weakPassword: 'Նվազագույնը 8 նիշ՝ 1 մեծատառ, 1 փոքրատառ, 1 թիվ, 1 խորհրդանիշ:',
  passwordMismatch: 'Գաղտնաբառերը չեն համընկնում',
  sanitaryApproved: 'Հաստատված',
};

const PNG_1PX = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082',
  'hex'
);

const uniqueUsername = () => `autotest${Date.now().toString().slice(-9)}`;
const ddmmyyyy = (d) => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;

let token;

async function auth(request) {
  if (!token) {
    const response = await request.post(`${API}/Auth/Managers`, { data: { username: USERNAME, password: PASSWORD } });
    expect(response.status()).toBe(200);
    token = (await response.json()).data.token;
  }
  return { Authorization: `Bearer ${token}` };
}

async function createCourier(request) {
  const username = uniqueUsername();
  const data = {
    role: '1',
    username,
    name: `Autotest${username.slice(-4)}`,
    phone: '+37494700804',
    email: 'autotest.details@example.com',
    isHzorUser: 'false',
    distributorCooperationType: '1',
    contractDate: new Date().toISOString(),
    fundDeposit: 'false',
    salaryFundDeposit: 'false',
    saveDeposit: 'false',
    posTerminalType: '1',
    newFinanceUser: 'true',
    language: 'hy',
    password: 'Valid123!',
    confirmPassword: 'Valid123!',
    receivableLimit: '50',
    tipShare: '10',
  };
  const response = await request.post(`${API}/Distributors`, { headers: await auth(request), multipart: data });
  expect(response.status(), await response.text()).toBe(200);
  return { ...data, id: (await response.json()).data };
}

async function getCourier(request, id) {
  const response = await request.get(`${API}/Distributors/${id}`, { headers: await auth(request) });
  expect(response.status()).toBe(200);
  return (await response.json()).data;
}

async function findInList(request, username) {
  const response = await request.get(`${API}/Distributors?PageNumber=1&PageSize=10&Username=${username}`, { headers: await auth(request) });
  return (await response.json()).data.data.find((c) => c.username === username);
}

async function login(page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(BASE_URL);
  await page.locator('input[placeholder="username@gmail.com"]').fill(USERNAME);
  await page.locator('input[placeholder="Գաղտնաբառ"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Մուտք' }).click();
  await page.waitForURL(/\/orders/);
}

function parseMultipart(body) {
  const result = {};
  const re = /name="([^"]+)"(?:; filename="[^"]*")?\r\n(?:Content-Type: [^\r\n]+\r\n)?\r\n([\s\S]*?)\r\n--/g;
  let m;
  while ((m = re.exec(body)) !== null) result[m[1]] = m[2];
  return result;
}

function trackPuts(page, id) {
  const calls = [];
  page.on('request', (r) => {
    if (r.method() === 'PUT' && r.url().endsWith(`/api/Distributors/${id}`)) {
      const buffer = r.postDataBuffer();
      calls.push(parseMultipart(buffer ? buffer.toString('utf8') : ''));
    }
  });
  return calls;
}

function tempFile(name, content) {
  const file = path.join(os.tmpdir(), name);
  fs.writeFileSync(file, content);
  return file;
}

const byId = (page, id) => page.locator(`[data-test-id="${id}"]`);
const field = (page, id) => page.locator(`#${id}`);
const formItem = (page, id) =>
  field(page, id).locator('xpath=ancestor::div[contains(concat(" ", @class, " "), " ant-form-item ")][1]');
const fieldError = (page, id) => formItem(page, id).locator('.ant-form-item-explain-error');
const toast = (page) => page.locator('.ant-message, .ant-notification');

async function retype(page, id, value) {
  const input = field(page, id);
  await input.click();
  await input.press('Control+A');
  await input.press('Delete');
  if (value) await input.pressSequentially(value);
  await input.blur();
}

async function expectError(page, id, value, message) {
  await retype(page, id, value);
  await expect(fieldError(page, id), `${id} = "${value}"`).toHaveText([message]);
}

async function expectNoError(page, id, value) {
  await retype(page, id, value);
  await expect(fieldError(page, id), `${id} = "${value}"`).toHaveCount(0);
}

async function openEdit(page, id) {
  await page.goto(`${BASE_URL}/distributors/${id}/edit`);
  await expect(field(page, 'name')).not.toHaveValue('');
}

async function save(page, id) {
  const [response] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${id}`) && r.request().method() === 'PUT'),
    byId(page, 'distributor-form-submit').click(),
  ]);
  expect(response.status(), await response.text()).toBe(200);
  await expect(toast(page)).toContainText(MSG.saved);
  await expect(page).toHaveURL(/\/distributors\/list/);
}

test.describe('Courier details (edit page)', () => {
  let courier;

  test.beforeEach(async ({ page, request }) => {
    courier = await createCourier(request);
    await login(page);
  });

  test.afterEach(async ({ request }) => {
    if (courier) await request.delete(`${API}/Distributors/${courier.id}`, { headers: await auth(request) });
  });

  test('OMS-89: clicking the username in the list opens the courier details page', async ({ page }) => {
    await page.goto(LIST_URL);
    await expect(page.locator('tbody tr.ant-table-row').first()).toBeVisible();
    await page.getByPlaceholder('Որոնել՝ օգտանուն, անուն…').fill(courier.username);
    const row = page.locator('tbody tr.ant-table-row').filter({ hasText: courier.username });
    await expect(row).toHaveCount(1);

    const [detailsResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${courier.id}`) && r.request().method() === 'GET'),
      row.locator('[data-test-id="row-open-details"]').first().click(),
    ]);
    expect(detailsResponse.status()).toBe(200);
    await expect(page).toHaveURL(new RegExp(`/distributors/${courier.id}/edit\\?from=%2Fdistributors%2Flist`));
    await expect(page.getByText(`Խմբագրել առաքիչը · ${courier.name}`)).toBeVisible();
    await expect(field(page, 'username')).toHaveValue(courier.username);

    await byId(page, 'distributor-form-cancel').click();
    await expect(page).toHaveURL(/\/distributors\/list/);
  });

  test('OMS-90: details page shows the saved courier data', async ({ page, request }) => {
    const saved = await getCourier(request, courier.id);
    await openEdit(page, courier.id);

    await expect(page.getByText(`ID ${courier.id} · ստեղծվել է ${ddmmyyyy(new Date())}`)).toBeVisible();
    await expect(field(page, 'username')).toHaveValue(saved.username);
    await expect(field(page, 'username')).toBeDisabled();
    await expect(page.getByText(MSG.usernameLocked)).toBeVisible();
    await expect(field(page, 'name')).toHaveValue(saved.name);
    await expect(field(page, 'phone')).toHaveValue(saved.phone);
    await expect(field(page, 'email')).toHaveValue(saved.email);
    await expect(field(page, 'receivableLimit')).toHaveValue(Number(saved.receivableLimit).toFixed(2));
    await expect(field(page, 'tipShare')).toHaveValue(saved.tipShare.toFixed(2));
    await expect(byId(page, `language-chip-${saved.language}`)).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'distributorCooperationType').getByRole('radio', { name: /Գործընկեր/ })).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'posTerminalType').getByRole('radio', { name: /Ստանդարտ/ })).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'password')).toHaveValue('');
    await expect(field(page, 'confirmPassword')).toHaveValue('');
    await expect(byId(page, 'sanitary-history')).toHaveCount(0);
  });

  test('OMS-91: required fields cannot be cleared on the details page', async ({ page }) => {
    const puts = trackPuts(page, courier.id);
    await openEdit(page, courier.id);

    for (const id of ['name', 'phone', 'email']) {
      await retype(page, id, '');
      await expect(fieldError(page, id), id).toHaveText([MSG.required]);
    }

    await byId(page, 'distributor-form-submit').click();
    await expect(page).toHaveURL(new RegExp(`/distributors/${courier.id}/edit`));
    await page.waitForTimeout(1000);
    expect(puts).toHaveLength(0);
  });

  test('OMS-92: field formats are validated on the details page', async ({ page }) => {
    const puts = trackPuts(page, courier.id);
    await openEdit(page, courier.id);

    await expectError(page, 'name', 'A', MSG.name);
    await expectNoError(page, 'name', courier.name);
    await expectError(page, 'phone', '1234', MSG.phone);
    await expectNoError(page, 'phone', courier.phone);
    await retype(page, 'email', 'bad');
    await expect(fieldError(page, 'email')).toContainText([MSG.email]);
    await expectNoError(page, 'email', courier.email);
    await expectError(page, 'taxpayerIdentificationNumber', '1234567', MSG.tin);
    await expectNoError(page, 'taxpayerIdentificationNumber', '12345678');
    await expectError(page, 'individualEntrepreneurBankAccount', '123', MSG.bankAccount);
    await expectNoError(page, 'individualEntrepreneurBankAccount', '1234567890123456');
    await expectError(page, 'legalEmailAddress', 'bad', MSG.email);
    await expectNoError(page, 'legalEmailAddress', 'legal@example.com');
    await expectError(page, 'tipShare', '12.345', MSG.tipShare);

    await byId(page, 'distributor-form-submit').click();
    await expect(page).toHaveURL(new RegExp(`/distributors/${courier.id}/edit`));
    await page.waitForTimeout(1000);
    expect(puts).toHaveLength(0);
  });

  test('OMS-93: phone with letters is rejected on the details page', async ({ page }) => {
    await openEdit(page, courier.id);
    await retype(page, 'phone', 'abcdefghij');
    await page.waitForTimeout(2500);
    await expect(fieldError(page, 'phone')).toHaveCount(1);
    await expect(fieldError(page, 'phone')).not.toHaveText(MSG.required);
  });

  test('OMS-94: saving without a new password keeps the password fields out of the request', async ({ page }) => {
    const puts = trackPuts(page, courier.id);
    await openEdit(page, courier.id);
    await field(page, 'name').fill(`${courier.name}X`);
    await save(page, courier.id);

    expect(puts).toHaveLength(1);
    expect(puts[0]).not.toHaveProperty('password');
    expect(puts[0]).not.toHaveProperty('confirmPassword');
  });

  test('OMS-95: invalid new password is rejected on the details page', async ({ page }) => {
    const puts = trackPuts(page, courier.id);
    await openEdit(page, courier.id);

    await expectError(page, 'password', 'short', MSG.weakPassword);
    await expectNoError(page, 'password', 'NewValid123!');
    await expectError(page, 'confirmPassword', 'Other123!', MSG.passwordMismatch);

    await retype(page, 'confirmPassword', '');
    await byId(page, 'distributor-form-submit').click();
    await expect(fieldError(page, 'confirmPassword')).toHaveText([MSG.passwordMismatch]);
    await page.waitForTimeout(1000);
    expect(puts).toHaveLength(0);
  });

  test('OMS-96: password is changed with a valid new password', async ({ page }) => {
    const puts = trackPuts(page, courier.id);
    await openEdit(page, courier.id);
    await field(page, 'password').fill('NewValid123!');
    await field(page, 'confirmPassword').fill('NewValid123!');
    await save(page, courier.id);

    expect(puts).toHaveLength(1);
    expect(puts[0].password).toBe('NewValid123!');
    expect(puts[0].confirmPassword).toBe('NewValid123!');
  });

  test('OMS-97: cooperation, legal, finance, equipment and language sections are saved', async ({ page, request }) => {
    await openEdit(page, courier.id);

    await field(page, 'distributorCooperationType').getByRole('radio', { name: /Աշխատակից/ }).click();
    await field(page, 'address').fill('AutotestAddress');
    await field(page, 'individualEntrepreneurName').fill('AutotestLegal');
    await field(page, 'taxpayerIdentificationNumber').fill('12345678');
    await field(page, 'individualEntrepreneurBankAccount').fill('1234567890123456');
    await field(page, 'receivableLimit').fill('75');
    await field(page, 'tipShare').fill('12.5');
    await field(page, 'taxPayerChargingAmount').fill('2000');
    await field(page, 'bag').fill('AutotestBag');
    await field(page, 'providedTransport').fill('AutotestTransport');
    await field(page, 'posTerminalType').getByRole('radio', { name: /Soft/ }).click();
    await field(page, 'softPosEmail').fill('soft@example.com');
    await byId(page, 'language-chip-en').click();
    await save(page, courier.id);

    const saved = await getCourier(request, courier.id);
    expect(saved).toEqual(expect.objectContaining({
      distributorCooperationType: 2,
      address: 'AutotestAddress',
      individualEntrepreneurName: 'AutotestLegal',
      taxpayerIdentificationNumber: '12345678',
      individualEntrepreneurBankAccount: '1234567890123456',
      receivableLimit: 75,
      tipShare: 12.5,
      taxPayerChargingAmount: 2000,
      bag: 'AutotestBag',
      providedTransport: 'AutotestTransport',
      posTerminalType: 2,
      softPosEmail: 'soft@example.com',
      language: 'en',
    }));

    await openEdit(page, courier.id);
    await expect(field(page, 'distributorCooperationType').getByRole('radio', { name: /Աշխատակից/ })).toHaveAttribute('aria-checked', 'true');
    await expect(field(page, 'receivableLimit')).toHaveValue('75.00');
    await expect(field(page, 'tipShare')).toHaveValue('12.50');
    await expect(field(page, 'bag')).toHaveValue('AutotestBag');
    await expect(field(page, 'softPosEmail')).toHaveValue('soft@example.com');
    await expect(byId(page, 'language-chip-en')).toHaveAttribute('aria-checked', 'true');
  });

  test('OMS-98: spaces are kept in address, legal name, bag and transport', async ({ page, request }) => {
    await openEdit(page, courier.id);
    await field(page, 'address').fill('Autotest address');
    await field(page, 'individualEntrepreneurName').fill('Autotest Legal');
    await field(page, 'bag').fill('Autotest bag');
    await field(page, 'providedTransport').fill('Autotest transport');
    await save(page, courier.id);

    const saved = await getCourier(request, courier.id);
    expect(saved.address).toBe('Autotest address');
    expect(saved.individualEntrepreneurName).toBe('Autotest Legal');
    expect(saved.bag).toBe('Autotest bag');
    expect(saved.providedTransport).toBe('Autotest transport');
  });

  test('OMS-99: sanitary book is uploaded from the details page', async ({ page, request }) => {
    const now = new Date();
    const endDate = new Date(now.getFullYear(), now.getMonth() + 1, 15);
    await openEdit(page, courier.id);

    await byId(page, 'sanitary-first-input').setInputFiles(tempFile('sanitary-first.png', PNG_1PX));
    await byId(page, 'sanitary-last-input').setInputFiles(tempFile('sanitary-last.png', PNG_1PX));
    await byId(page, 'sanitary-end-date').click();
    const calendar = page.locator('[role="dialog"]:visible').last();
    await calendar.getByTitle('Հաջորդ ամիս').click();
    await calendar.locator('[aria-disabled="false"]').getByText('15', { exact: true }).last().click();
    await expect(byId(page, 'sanitary-end-date').locator('.value')).toHaveText(ddmmyyyy(endDate));

    const [sanitaryResponse] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${courier.id}/sanitary-books`) && r.request().method() === 'POST'),
      byId(page, 'distributor-form-submit').click(),
    ]);
    expect(sanitaryResponse.status()).toBe(200);
    const book = (await sanitaryResponse.json()).data;
    expect(book.distributorId).toBe(courier.id);
    expect(ddmmyyyy(new Date(book.activeEndDate))).toBe(ddmmyyyy(endDate));
    await expect(page).toHaveURL(/\/distributors\/list/);

    const books = (await (await request.get(`${API}/Distributors/${courier.id}/sanitary-books`, { headers: await auth(request) })).json()).data;
    expect(books).toHaveLength(1);
    expect(books[0].files.map((f) => f.originalName).sort()).toEqual(['sanitary-first.png', 'sanitary-last.png']);
    expect(books[0].uploadedByManager).toBe(true);

    const listed = await findInList(request, courier.username);
    expect(listed.sanitaryBookStatus).toBe(2);
    expect(ddmmyyyy(new Date(listed.sanitaryBookEndDate))).toBe(ddmmyyyy(endDate));

    await openEdit(page, courier.id);
    const history = byId(page, 'sanitary-history');
    await expect(byId(page, 'sanitary-status-pill')).toHaveText(MSG.sanitaryApproved);
    await expect(history).toContainText(`Վավերական է մինչև ${ddmmyyyy(endDate)}`);
    await expect(history).toContainText('sanitary-first.png');
    await expect(history).toContainText('sanitary-last.png');
    await expect(byId(page, 'sanitary-add-new')).toBeVisible();
  });
});

test.describe('Courier details: non-existing courier', () => {
  test.beforeEach(async ({ page }) => {
    await login(page);
  });

  test('OMS-100: non-existing courier id redirects to the list with a message', async ({ page }) => {
    await page.goto(`${BASE_URL}/distributors/000000000000000000000000/edit`);
    await expect(page).toHaveURL(/\/distributors\/list/);
    await expect(page.getByText(MSG.notFound)).toBeVisible();
  });

  test.fail('OMS-101 (bug): no connection error toast is shown for a non-existing courier', async ({ page }) => {
    await page.goto(`${BASE_URL}/distributors/000000000000000000000000/edit`);
    await expect(page.getByText(MSG.notFound)).toBeVisible();
    await expect(page.getByText(MSG.connectionError)).toHaveCount(0);
  });
});
}

// ===================== couriers.edit.deactivate.delete.spec.js =====================
{
const { test, expect } = require('@playwright/test');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const LIST_URL = `${BASE_URL}/distributors/list`;
const USERNAME = 'Super';
const PASSWORD = 'Artur.qa';

const USER_STATUS = { active: 1, passive: 2 };

const MSG = {
  saved: 'Փոփոխությունները հաջողությամբ պահպանվեցին:',
  deactivated: 'Առաքիչն ապաակտիվացված է',
  deleted: 'Առաքիչը ջնջված է',
  deactivateTitle: 'Վստա՞հ եք, որ ցանկանում եք ապաակտիվացնել առաքչին',
  deleteTitle: 'Վստա՞հ եք, որ ցանկանում եք ջնջել առաքչին',
};

const uniqueUsername = () => `autotest${Date.now().toString().slice(-9)}`;

async function getApiToken(request) {
  const response = await request.post(`${BASE_URL}/api/Auth/Managers`, {
    data: { username: USERNAME, password: PASSWORD },
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data.token;
}

async function authHeaders(request) {
  return { Authorization: `Bearer ${await getApiToken(request)}` };
}

async function createCourier(request) {
  const username = uniqueUsername();
  const name = `Autotest${username.slice(-4)}`;
  const response = await request.post(`${BASE_URL}/api/Distributors`, {
    headers: await authHeaders(request),
    multipart: {
      role: '1',
      username,
      name,
      phone: '+37494700804',
      email: 'autotest.manage@example.com',
      isHzorUser: 'false',
      distributorCooperationType: '1',
      contractDate: new Date().toISOString(),
      fundDeposit: 'false',
      salaryFundDeposit: 'false',
      saveDeposit: 'false',
      posTerminalType: '1',
      newFinanceUser: 'true',
      language: 'hy',
      password: 'Valid123!',
      confirmPassword: 'Valid123!',
    },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.success).toBe(true);
  return { id: body.data, username, name };
}

async function findCourier(request, username) {
  const response = await request.get(`${BASE_URL}/api/Distributors?PageNumber=1&PageSize=100&Username=${username}`, {
    headers: await authHeaders(request),
  });
  expect(response.status()).toBe(200);
  return (await response.json()).data.data.find((c) => c.username === username);
}

async function deleteCourier(request, id) {
  await request.delete(`${BASE_URL}/api/Distributors/${id}`, { headers: await authHeaders(request) });
}

async function login(page) {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto(BASE_URL);
  await page.locator('input[placeholder="username@gmail.com"]').fill(USERNAME);
  await page.locator('input[placeholder="Գաղտնաբառ"]').fill(PASSWORD);
  await page.getByRole('button', { name: 'Մուտք' }).click();
  await page.waitForURL(/\/orders/);
}

const byId = (page, id) => page.locator(`[data-test-id="${id}"]`);
const toast = (page) => page.locator('.ant-message, .ant-notification');
const confirmDialog = (page) => page.locator('.ant-modal:visible, [role="dialog"]:visible').last();

async function openCourierRow(page, username) {
  await page.goto(LIST_URL);
  await expect(page.locator('tbody tr.ant-table-row').first()).toBeVisible();
  await page.getByPlaceholder('Որոնել՝ օգտանուն, անուն…').fill(username);
  const row = page.locator('tbody tr.ant-table-row').filter({ hasText: username });
  await expect(row).toHaveCount(1);
  return row;
}

async function openRowMenu(page, row) {
  await row.locator('[data-test-id="row-more"]').click();
  const menu = page.locator('.ant-dropdown:visible [role="menu"]');
  await expect(menu).toBeVisible();
  return menu;
}

test.describe('Manage courier: edit, deactivate, activate, delete', () => {
  let courier;

  test.beforeEach(async ({ page, request }) => {
    courier = await createCourier(request);
    await login(page);
  });

  test.afterEach(async ({ request }) => {
    if (courier) await deleteCourier(request, courier.id);
  });

  test('Edit: courier data is changed and saved', async ({ page, request }) => {
    const row = await openCourierRow(page, courier.username);
    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Խմբագրել/ }).click();

    await expect(page).toHaveURL(new RegExp(`/distributors/${courier.id}/edit`));
    await expect(page.getByText(`Խմբագրել առաքիչը · ${courier.name}`)).toBeVisible();
    await expect(page.getByText(`ID ${courier.id}`)).toBeVisible();
    await expect(page.locator('#username')).toHaveValue(courier.username);
    await expect(page.locator('#username')).toBeDisabled();
    await expect(page.locator('#name')).toHaveValue(courier.name);

    const newName = `${courier.name}Edited`;
    await page.locator('#name').fill(newName);
    await page.locator('#phone').fill('+37499111222');

    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${courier.id}`) && r.request().method() === 'PUT'),
      byId(page, 'distributor-form-submit').click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(toast(page)).toContainText(MSG.saved);
    await expect(page).toHaveURL(/\/distributors\/list/);

    const updated = await findCourier(request, courier.username);
    expect(updated.name).toBe(newName);

    const updatedRow = await openCourierRow(page, courier.username);
    await expect(updatedRow).toContainText(newName);
  });

  test('Edit: "Չեղարկել" discards changes', async ({ page, request }) => {
    const row = await openCourierRow(page, courier.username);
    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Խմբագրել/ }).click();
    await expect(page.locator('#name')).toHaveValue(courier.name);

    await page.locator('#name').fill(`${courier.name}Cancelled`);
    await byId(page, 'distributor-form-cancel').click();

    await expect(page).toHaveURL(/\/distributors\/list/);
    expect((await findCourier(request, courier.username)).name).toBe(courier.name);
  });

  test('Deactivate: confirmation dialog, cancel and confirm', async ({ page, request }) => {
    let row = await openCourierRow(page, courier.username);
    await expect(row).toContainText('Ակտիվ');

    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Ապաակտիվացնել/ }).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toContainText(MSG.deactivateTitle);
    await expect(dialog).toContainText(`${courier.name} · ${courier.username}`);
    await dialog.getByRole('button', { name: 'Չեղարկել' }).click();
    await expect(dialog).toBeHidden();
    expect((await findCourier(request, courier.username)).userStatus).toBe(USER_STATUS.active);

    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Ապաակտիվացնել/ }).click();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${courier.id}/deactivate`)),
      byId(page, 'distributor-deactivate-confirm').click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(toast(page)).toContainText(MSG.deactivated);

    expect((await findCourier(request, courier.username)).userStatus).toBe(USER_STATUS.passive);
    row = await openCourierRow(page, courier.username);
    await expect(row).toContainText('Պասիվ');
    const menu = await openRowMenu(page, row);
    await expect(menu.getByRole('menuitem', { name: /Ակտիվացնել/ })).toBeVisible();
    await expect(menu.getByRole('menuitem', { name: /Ապաակտիվացնել/ })).toHaveCount(0);
  });

  test('Activate: deactivated courier can be activated again', async ({ page, request }) => {
    const deactivate = await request.put(`${BASE_URL}/api/Distributors/${courier.id}/deactivate`, {
      headers: await authHeaders(request),
    });
    expect(deactivate.status()).toBe(200);

    let row = await openCourierRow(page, courier.username);
    await expect(row).toContainText('Պասիվ');
    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Ակտիվացնել/ }).click();

    const dialog = confirmDialog(page);
    if (await dialog.isVisible().catch(() => false)) {
      await dialog.getByRole('button', { name: /Ակտիվացնել/ }).click();
    }

    await expect.poll(async () => (await findCourier(request, courier.username)).userStatus).toBe(USER_STATUS.active);
    row = await openCourierRow(page, courier.username);
    await expect(row).toContainText('Ակտիվ');
  });

  test('Delete: confirmation dialog, cancel and confirm', async ({ page, request }) => {
    const row = await openCourierRow(page, courier.username);

    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Ջնջել/ }).click();
    const dialog = confirmDialog(page);
    await expect(dialog).toContainText(MSG.deleteTitle);
    await expect(dialog).toContainText(`${courier.name} · ${courier.username}`);
    await expect(dialog).toContainText('Գործողությունը հնարավոր չէ հետարկել։');
    await dialog.getByRole('button', { name: 'Չեղարկել' }).click();
    await expect(dialog).toBeHidden();
    expect(await findCourier(request, courier.username)).toBeTruthy();

    await (await openRowMenu(page, row)).getByRole('menuitem', { name: /Ջնջել/ }).click();
    const [response] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith(`/api/Distributors/${courier.id}`) && r.request().method() === 'DELETE'),
      byId(page, 'distributor-delete-confirm').click(),
    ]);
    expect(response.status()).toBe(200);
    await expect(toast(page)).toContainText(MSG.deleted);
    await expect(page.locator('tbody tr.ant-table-row').filter({ hasText: courier.username })).toHaveCount(0);

    expect(await findCourier(request, courier.username)).toBeUndefined();
    courier = null;
  });
});

test.describe('Manage courier API', () => {
  let courier;

  test.beforeEach(async ({ request }) => {
    courier = await createCourier(request);
  });

  test.afterEach(async ({ request }) => {
    if (courier) await deleteCourier(request, courier.id);
  });

  test('API: PUT /api/Distributors/{id}/deactivate makes the courier passive', async ({ request }) => {
    const response = await request.put(`${BASE_URL}/api/Distributors/${courier.id}/deactivate`, {
      headers: await authHeaders(request),
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).success).toBe(true);
    expect((await findCourier(request, courier.username)).userStatus).toBe(USER_STATUS.passive);
  });

  test('API: DELETE /api/Distributors/{id} removes the courier', async ({ request }) => {
    const response = await request.delete(`${BASE_URL}/api/Distributors/${courier.id}`, {
      headers: await authHeaders(request),
    });
    expect(response.status()).toBe(200);
    expect((await response.json()).success).toBe(true);
    expect(await findCourier(request, courier.username)).toBeUndefined();
    courier = null;
  });

  test('API: deactivate and delete return 401 without a token', async ({ request }) => {
    const deactivate = await request.put(`${BASE_URL}/api/Distributors/${courier.id}/deactivate`);
    expect(deactivate.status()).toBe(401);

    const remove = await request.delete(`${BASE_URL}/api/Distributors/${courier.id}`);
    expect(remove.status()).toBe(401);
    expect(await findCourier(request, courier.username)).toBeTruthy();
  });
});
}

// ===================== couriers.api.spec.js =====================
{
const { test, expect } = require('@playwright/test');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const API = `${BASE_URL}/api`;
const USERNAME = 'Super';
const PASSWORD = 'Artur.qa';

const SEARCH_VALUE = 'Carlos';
const NO_RESULTS = 'zzzz_no_courier';
const NO_VALID_SANITARY_STATUSES = [0, 3, 4];
const VALID_SANITARY_STATUS = 2;

let token;

async function getToken(request) {
  if (token) return token;
  const response = await request.post(`${API}/Auth/Managers`, { data: { username: USERNAME, password: PASSWORD } });
  expect(response.status()).toBe(200);
  token = (await response.json()).data.token;
  return token;
}

async function auth(request) {
  return { Authorization: `Bearer ${await getToken(request)}` };
}

async function getList(request, query = '') {
  const response = await request.get(`${API}/Distributors?PageNumber=1&PageSize=200${query}`, { headers: await auth(request) });
  expect(response.status(), await response.text()).toBe(200);
  const body = await response.json();
  expect(body.success).toBe(true);
  return body.data;
}

async function getStats(request, query = '') {
  const response = await request.get(`${API}/Distributors/stats${query}`, { headers: await auth(request) });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.success).toBe(true);
  return body.data;
}

function expectSorted(values, order) {
  const sorted = [...values].sort((a, b) => (order === 'asc' ? a - b : b - a));
  expect(values).toEqual(sorted);
}

const uniqueUsername = () => `autotest${Date.now().toString().slice(-9)}`;

const validCourier = () => ({
  role: '1',
  username: uniqueUsername(),
  name: 'AutotestApi',
  phone: '+37494700804',
  email: 'autotest.api@example.com',
  isHzorUser: 'false',
  distributorCooperationType: '1',
  contractDate: new Date().toISOString(),
  fundDeposit: 'false',
  salaryFundDeposit: 'false',
  saveDeposit: 'false',
  posTerminalType: '1',
  newFinanceUser: 'true',
  language: 'hy',
  password: 'Valid123!',
  confirmPassword: 'Valid123!',
});

const errorFields = (body) => (body.Message || []).map((m) => m.FieldName);
const errorFor = (body, field) => (body.Message || []).find((m) => m.FieldName === field)?.ErrorMessage;

test.describe('Couriers API: list, search, filters, sorting, stats', () => {
  test('OMS-61: GET /api/Distributors returns the paginated couriers list', async ({ request }) => {
    const response = await request.get(`${API}/Distributors?PageNumber=1&PageSize=10`, { headers: await auth(request) });
    expect(response.status()).toBe(200);
    const body = await response.json();

    expect(body.success).toBe(true);
    expect(body.warnings).toEqual([]);
    expect(body.data.pageNumber).toBe(1);
    expect(body.data.pageSize).toBe(10);
    expect(body.data.totalRecords).toBeGreaterThan(0);
    expect(body.data.totalPages).toBe(Math.ceil(body.data.totalRecords / 10));
    expect(body.data.data.length).toBeLessThanOrEqual(10);

    for (const courier of body.data.data) {
      expect(courier).toEqual(expect.objectContaining({
        id: expect.any(String),
        username: expect.any(String),
        name: expect.any(String),
        isOnline: expect.any(Boolean),
        payableAmount: expect.any(Number),
        sanitaryBookStatus: expect.any(Number),
        userStatus: expect.any(Number),
      }));
    }
  });

  test('OMS-62: pagination returns every courier exactly once', async ({ request }) => {
    const pageSize = 50;
    const ids = [];
    let totalRecords;
    let totalPages = 1;
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
      const response = await request.get(`${API}/Distributors?PageNumber=${pageNumber}&PageSize=${pageSize}`, { headers: await auth(request) });
      expect(response.status()).toBe(200);
      const { data } = await response.json();
      expect(data.pageNumber).toBe(pageNumber);
      totalRecords = data.totalRecords;
      totalPages = data.totalPages;
      if (pageNumber < totalPages) expect(data.data).toHaveLength(pageSize);
      ids.push(...data.data.map((c) => c.id));
    }

    expect(ids).toHaveLength(totalRecords);
    expect(new Set(ids).size).toBe(totalRecords);

    const beyond = await request.get(`${API}/Distributors?PageNumber=${totalPages + 1}&PageSize=${pageSize}`, { headers: await auth(request) });
    expect(beyond.status()).toBe(200);
    expect((await beyond.json()).data.data).toEqual([]);
  });

  test.fail('OMS-62 (bug): PageNumber=0 and PageSize=0 return 400, not 500', async ({ request }) => {
    const response = await request.get(`${API}/Distributors?PageNumber=0&PageSize=0`, { headers: await auth(request) });
    expect(response.status(), await response.text()).toBe(400);
  });

  test('OMS-63: search returns only matching couriers', async ({ request }) => {
    for (const value of [SEARCH_VALUE, SEARCH_VALUE.slice(0, 4).toLowerCase()]) {
      const data = await getList(request, `&Search=${encodeURIComponent(value)}`);
      expect(data.totalRecords, value).toBeGreaterThan(0);
      for (const courier of data.data) {
        expect(`${courier.username} ${courier.name}`.toLowerCase(), value).toContain(value.toLowerCase());
      }
    }

    const byUsername = await getList(request, `&Username=${SEARCH_VALUE}`);
    expect(byUsername.data.map((c) => c.username)).toContain(SEARCH_VALUE);
  });

  test('OMS-64: search for a non-existing value returns an empty list', async ({ request }) => {
    const data = await getList(request, `&Search=${NO_RESULTS}`);
    expect(data.data).toEqual([]);
    expect(data.totalRecords).toBe(0);
    expect(data.totalPages).toBe(0);
  });

  test('OMS-65: QuickFilters=1 returns only online couriers', async ({ request }) => {
    const stats = await getStats(request);
    const data = await getList(request, '&QuickFilters=1');
    expect(data.totalRecords).toBe(stats.quickFilters.online);
    data.data.forEach((c) => expect(c.isOnline, c.username).toBe(true));
  });

  test('OMS-66: QuickFilters=2 returns only offline couriers', async ({ request }) => {
    const stats = await getStats(request);
    const data = await getList(request, '&QuickFilters=2');
    expect(data.totalRecords).toBe(stats.quickFilters.offline);
    data.data.forEach((c) => expect(c.isOnline, c.username).toBe(false));
  });

  test('OMS-67: QuickFilters=3 returns only couriers with debt', async ({ request }) => {
    const stats = await getStats(request);
    const data = await getList(request, '&QuickFilters=3');
    expect(data.totalRecords).toBe(stats.quickFilters.withDebt);
    data.data.forEach((c) => expect(c.payableAmount, c.username).toBeGreaterThan(0));
  });

  test('OMS-68: QuickFilters=4 returns only couriers without a valid sanitary book', async ({ request }) => {
    const stats = await getStats(request);
    const data = await getList(request, '&QuickFilters=4');
    expect(data.totalRecords).toBe(stats.quickFilters.noValidSanitaryBook);
    data.data.forEach((c) => {
      expect(c.sanitaryBookStatus, c.username).not.toBe(VALID_SANITARY_STATUS);
      expect(NO_VALID_SANITARY_STATUSES, c.username).toContain(c.sanitaryBookStatus);
    });
  });

  test('OMS-69: combined QuickFilters return couriers matching all filters', async ({ request }) => {
    const all = (await getList(request)).data;
    const combos = [
      { query: '&QuickFilters=2&QuickFilters=3', match: (c) => !c.isOnline && c.payableAmount > 0 },
      { query: '&QuickFilters=3&QuickFilters=4', match: (c) => c.payableAmount > 0 && NO_VALID_SANITARY_STATUSES.includes(c.sanitaryBookStatus) },
      { query: '&QuickFilters=1&QuickFilters=2', match: () => true },
    ];

    for (const { query, match } of combos) {
      const data = await getList(request, query);
      expect(data.totalRecords, query).toBe(all.filter(match).length);
      data.data.forEach((c) => expect(match(c), `${query} ${c.username}`).toBe(true));
    }
  });

  test('OMS-70: list is sorted by payable amount and available debt asc/desc', async ({ request }) => {
    for (const field of ['payableAmount', 'availableDebt']) {
      for (const order of ['asc', 'desc']) {
        const data = await getList(request, `&SortBy=${field}&SortOrder=${order}`);
        expectSorted(data.data.map((c) => c[field] ?? 0), order);
      }
    }
  });

  test('OMS-70: unsupported SortBy returns 400 Invalid_Sort_By', async ({ request }) => {
    const response = await request.get(`${API}/Distributors?PageNumber=1&PageSize=10&SortBy=username&SortOrder=asc`, { headers: await auth(request) });
    expect(response.status()).toBe(400);
    expect(errorFor(await response.json(), 'SortBy')).toBe('Invalid_Sort_By');
  });

  test('OMS-71: /stats counters match the list, also with Search', async ({ request }) => {
    const stats = await getStats(request);
    const all = (await getList(request)).data;

    expect(stats.summary.total).toBe(all.length);
    expect(stats.quickFilters.all).toBe(all.length);
    expect(stats.summary.online + stats.summary.offline).toBe(stats.summary.total);
    expect(stats.summary.online).toBe(all.filter((c) => c.isOnline).length);
    expect(stats.quickFilters.withDebt).toBe(all.filter((c) => c.payableAmount > 0).length);
    expect(stats.summary.noValidSanitaryBook).toBe(all.filter((c) => NO_VALID_SANITARY_STATUSES.includes(c.sanitaryBookStatus)).length);

    const searchStats = await getStats(request, `?Search=${SEARCH_VALUE}`);
    const found = (await getList(request, `&Search=${SEARCH_VALUE}`)).data;
    expect(searchStats.summary).toEqual(stats.summary);
    expect(searchStats.quickFilters.all).toBe(found.length);
    expect(searchStats.quickFilters.online).toBe(found.filter((c) => c.isOnline).length);
    expect(searchStats.quickFilters.offline).toBe(found.filter((c) => !c.isOnline).length);
    expect(searchStats.quickFilters.withDebt).toBe(found.filter((c) => c.payableAmount > 0).length);
  });

  test('OMS-72: list and stats return 401 without a token', async ({ request }) => {
    expect((await request.get(`${API}/Distributors?PageNumber=1&PageSize=10`)).status()).toBe(401);
    expect((await request.get(`${API}/Distributors/stats`)).status()).toBe(401);
    const badToken = await request.get(`${API}/Distributors?PageNumber=1&PageSize=10`, { headers: { Authorization: 'Bearer invalid.token.value' } });
    expect(badToken.status()).toBe(401);
  });
});

test.describe('Couriers API: dictionaries', () => {
  test('OMS-73: GET /api/Areas returns the regions list', async ({ request }) => {
    const response = await request.get(`${API}/Areas`, { headers: await auth(request) });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.length).toBeGreaterThan(0);
    body.data.forEach((area) => expect(area).toEqual(expect.objectContaining({
      id: expect.any(String),
      name: expect.any(String),
      areaDescription: expect.any(String),
    })));
  });

  test('OMS-74: GET /api/DistributionPartners returns the partners list', async ({ request }) => {
    const response = await request.get(`${API}/DistributionPartners`, { headers: await auth(request) });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(Array.isArray(body.data)).toBe(true);
    body.data.forEach((partner) => expect(partner.id).toEqual(expect.any(String)));
  });

  test('OMS-75: GET /api/FinanceTariffs?includeInactive=false returns only active tariffs', async ({ request }) => {
    const active = await request.get(`${API}/FinanceTariffs?includeInactive=false`, { headers: await auth(request) });
    expect(active.status()).toBe(200);
    const activeBody = await active.json();
    expect(activeBody.success).toBe(true);
    expect(activeBody.data.length).toBeGreaterThan(0);
    activeBody.data.forEach((tariff) => {
      expect(tariff.isActive, `tariff ${tariff.tariffId}`).toBe(true);
      expect(tariff).toEqual(expect.objectContaining({ id: expect.any(String), tariffId: expect.any(Number) }));
    });

    const all = await (await request.get(`${API}/FinanceTariffs?includeInactive=true`, { headers: await auth(request) })).json();
    expect(all.data.length).toBeGreaterThanOrEqual(activeBody.data.length);
    expect(all.data.filter((t) => t.isActive).map((t) => t.id).sort()).toEqual(activeBody.data.map((t) => t.id).sort());
  });

  test('OMS-73 – OMS-75: dictionaries return 401 without a token', async ({ request }) => {
    for (const path of ['/Areas', '/DistributionPartners', '/FinanceTariffs?includeInactive=false']) {
      expect((await request.get(`${API}${path}`)).status(), path).toBe(401);
    }
  });
});

test.describe('Couriers API: create courier', () => {
  const createdIds = [];

  async function create(request, overrides = {}, { merge = true } = {}) {
    const response = await request.post(`${API}/Distributors`, {
      headers: await auth(request),
      multipart: merge ? { ...validCourier(), ...overrides } : overrides,
    });
    const body = await response.json();
    if (response.status() === 200 && body.data) createdIds.push(body.data);
    return { status: response.status(), body };
  }

  test.afterEach(async ({ request }) => {
    while (createdIds.length) {
      await request.delete(`${API}/Distributors/${createdIds.pop()}`, { headers: await auth(request) });
    }
  });

  test('OMS-76: courier is created with valid required data', async ({ request }) => {
    const data = validCourier();
    const { status, body } = await create(request, data);
    expect(status, JSON.stringify(body)).toBe(200);
    expect(body.success).toBe(true);
    expect(body.data).toEqual(expect.any(String));

    const found = (await getList(request, `&Username=${data.username}`)).data.find((c) => c.username === data.username);
    expect(found).toEqual(expect.objectContaining({ id: body.data, name: data.name, userStatus: 1 }));
  });

  test('OMS-77: empty body returns 400 with an error for every required field', async ({ request }) => {
    const response = await request.post(`${API}/Distributors`, { headers: await auth(request), multipart: {} });
    expect(response.status()).toBe(400);
    const body = await response.json();
    expect(errorFields(body)).toEqual(expect.arrayContaining([
      'Name', 'Username', 'Phone', 'Email', 'Password', 'Language', 'PosTerminalType', 'DistributorCooperationType',
    ]));
  });

  test('OMS-77: each missing required field returns its own error', async ({ request }) => {
    for (const field of ['username', 'name', 'phone', 'email', 'password']) {
      const data = validCourier();
      delete data[field];
      const { status, body } = await create(request, data, { merge: false });
      expect(status, field).toBe(400);
      expect(errorFields(body), field).toContain(field.charAt(0).toUpperCase() + field.slice(1));
    }
  });

  test('OMS-78: existing username is rejected', async ({ request }) => {
    const first = validCourier();
    expect((await create(request, first)).status).toBe(200);

    const { status, body } = await create(request, { username: first.username });
    expect(status).toBe(400);
    expect(errorFor(body, 'Username')).toBe('Username_Already_Exists');

    const existing = await create(request, { username: SEARCH_VALUE });
    expect(existing.status).toBe(400);
    expect(errorFor(existing.body, 'Username')).toBe('Username_Already_Exists');
  });

  test('OMS-79: invalid field values are rejected', async ({ request }) => {
    const cases = [
      { field: 'IndividualEntrepreneurBankAccount', data: { individualEntrepreneurBankAccount: '123456789012345' }, error: 'Bank_Account_Invalid' },
      { field: 'ReceivableLimit', data: { receivableLimit: '101' }, error: /between 0 and 100/ },
      { field: 'ReceivableLimit', data: { receivableLimit: '-1' }, error: /between 0 and 100/ },
      { field: 'TipShare', data: { tipShare: '101' }, error: /between 0 and 100/ },
      { field: 'TipShare', data: { tipShare: '12.345' }, error: 'Tip_Share_Precision' },
      { field: 'Email', data: { email: 'not-an-email' }, error: /not a valid email/ },
      { field: 'Username', data: { username: 'ab' }, error: /between 5 and 25/ },
      { field: 'Phone', data: { phone: '12345678' }, error: /between 9 and 64/ },
      { field: 'Password', data: { password: 'short', confirmPassword: 'short' }, error: /8 նիշ/ },
      { field: 'Password', data: { confirmPassword: 'Other123!' }, error: 'Գաղտնաբառի հաստատումը չի համընկնում' },
      { field: 'Language', data: { language: 'zz' }, error: /hy, ru, en/ },
    ];

    for (const { field, data, error } of cases) {
      const { status, body } = await create(request, data);
      const label = `${field} = ${JSON.stringify(data)}`;
      expect(status, label).toBe(400);
      expect(errorFields(body), label).toContain(field);
      if (error instanceof RegExp) expect(errorFor(body, field), label).toMatch(error);
      else expect(errorFor(body, field), label).toBe(error);
    }
  });

  test.fail('OMS-79 (bug): TIN with 7 digits or letters is rejected by the API', async ({ request }) => {
    const sevenDigits = await create(request, { taxpayerIdentificationNumber: '1234567' });
    const letters = await create(request, { taxpayerIdentificationNumber: 'abcdefgh' });
    expect(sevenDigits.status).toBe(400);
    expect(letters.status).toBe(400);
  });

  test.fail('OMS-79 (bug): username with Cyrillic letters is rejected by the API', async ({ request }) => {
    const { status } = await create(request, { username: `автотест${Date.now().toString().slice(-4)}` });
    expect(status).toBe(400);
  });

  test.fail('OMS-79 (bug): phone with letters is rejected by the API', async ({ request }) => {
    const { status } = await create(request, { phone: 'abcdefghij' });
    expect(status).toBe(400);
  });

  test.fail('OMS-79 (bug): language "fr" offered in the form is accepted by the API', async ({ request }) => {
    const { status, body } = await create(request, { language: 'fr' });
    expect(status, JSON.stringify(body)).toBe(200);
  });

  test('OMS-80: create returns 401 without a token', async ({ request }) => {
    const data = validCourier();
    const response = await request.post(`${API}/Distributors`, { multipart: data });
    expect(response.status()).toBe(401);
    expect((await getList(request, `&Username=${data.username}`)).data.find((c) => c.username === data.username)).toBeUndefined();
  });
});
}
