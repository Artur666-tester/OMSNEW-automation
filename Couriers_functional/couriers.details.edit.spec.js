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
