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
