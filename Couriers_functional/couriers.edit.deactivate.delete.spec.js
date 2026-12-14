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
