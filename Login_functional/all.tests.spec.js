const { test, expect } = require('@playwright/test');
const { waitForEmail, extractLink } = require('./email.helper');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const EMAIL = 'arturbaghdasaryan590@gmail.com';
const GMAIL_APP_PASSWORD = 'zacm lylq kivi hzry';

test.describe('Login page', () => {

  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(BASE_URL);
  });

  test('shows error message when login or password is incorrect', async ({ page }) => {
    await page.locator('input[placeholder="username@gmail.com"]').fill('WrongUser');
    await page.locator('input[placeholder="Գաղտնաբառ"]').fill('WrongPassword123');

    const responsePromise = page.waitForResponse(response => response.status() === 401);
    await page.getByRole('button', { name: 'Մուտք' }).click();

    const response = await responsePromise;
    expect(response.status()).toBe(401);

    await expect(
      page.getByText('Էլ. փոստը/մուտքանունը կամ գաղտնաբառը սխալ է։ Փորձեք կրկին։', { exact: false })
    ).toBeVisible();
  });

  test('shows password after clicking eye icon and logs in', async ({ page }) => {
    await page.locator('input[placeholder="username@gmail.com"]').fill('Super');

    const passwordInput = page.locator('input[placeholder="Գաղտնաբառ"]');
    await passwordInput.fill('Artur.qa');
    await expect(passwordInput).toHaveAttribute('type', 'password');

    const passwordWrapper = passwordInput.locator(
      'xpath=ancestor::*[.//*[local-name()="svg"] or .//button][1]'
    );
    await passwordWrapper.locator('button, [role="button"], svg').first().click();

    await expect(passwordInput).toHaveAttribute('type', 'text');
    await expect(passwordInput).toHaveValue('Artur.qa');

    const loginResponsePromise = page.waitForResponse(
      response => response.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Մուտք' }).click();

    const loginResponse = await loginResponsePromise;
    expect(loginResponse.ok()).toBeTruthy();

    await expect(page.getByRole('button', { name: 'Մուտք' })).toBeHidden();
    await expect(passwordInput).toBeHidden();
    await expect(
      page.getByText('Էլ. փոստը/մուտքանունը կամ գաղտնաբառը սխալ է', { exact: false })
    ).toBeHidden();
  });

  test('sends password reset link to email', async ({ page }) => {
    test.setTimeout(120000);

    await page.getByText('Մոռացե՞լ եք գաղտնաբառը').click();

    const sendLinkButton = page.getByRole('button', { name: 'Ուղարկել հղումը' });
    await expect(sendLinkButton).toBeVisible();

    const emailInput = page.locator('input:visible').last();
    await emailInput.fill(EMAIL);
    await expect(emailInput).toHaveValue(EMAIL);

    const sentAt = new Date(Date.now() - 10000);
    await sendLinkButton.click();

    const email = await waitForEmail({
      user: EMAIL,
      pass: GMAIL_APP_PASSWORD,
      since: sentAt,
    });
    console.log(`Письмо получено (${email.folder}): "${email.subject}" от ${email.from}`);
    expect(email.from).toContain('noreply@buy.am');
    expect(email.subject).toContain('Գաղտնաբառի վերականգնում');

    const resetLink = extractLink(email);
    console.log(`Ссылка: ${resetLink}`);
    expect(resetLink, 'В письме нет ссылки').toBeTruthy();

    await page.goto(resetLink);
    await expect(page).toHaveURL(/^https:\/\/core-oms-staging\.foodcourt\.am\/reset-password#token=.+/);
  });

});

test.describe('Login API', () => {

  const LOGIN_API = `${BASE_URL}/api/Auth/Managers`;

  test('API: successful login returns 200', async ({ request }) => {
    const response = await request.post(LOGIN_API, {
      data: {
        username: 'Super',
        password: 'Artur.qa',
      },
    });

    expect(response.status()).toBe(200);

    const body = await response.json();
    expect(body.success).toBe(true);
    expect(body.data.token).toBeTruthy();
    expect(body.data.refreshToken).toBeTruthy();
    expect(body.data.userId).toBeTruthy();
    expect(Array.isArray(body.data.roles)).toBe(true);
  });

  test('API: wrong credentials return 401', async ({ request }) => {
    const response = await request.post(LOGIN_API, {
      data: {
        username: 'WrongUser',
        password: 'WrongPassword123',
      },
    });

    expect(response.status()).toBe(401);
  });

});
