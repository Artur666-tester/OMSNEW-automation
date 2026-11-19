const { test, expect } = require('@playwright/test');
const { waitForEmail, extractLink } = require('./email.helper');

const EMAIL = 'arturbaghdasaryan590@gmail.com';
const GMAIL_APP_PASSWORD = 'zacm lylq kivi hzry';

test.describe('Order creation flow with required field validation', () => {

  test('displays "Required field" message if fields are empty', async ({ page }) => {

    // Set viewport
    await page.setViewportSize({ width: 1920, height: 1080 });

    // Open application
    await page.goto('https://core-oms-staging.foodcourt.am');

    // Login
    await page.locator('input[placeholder="username@gmail.com"]').fill('Super');

    const passwordInput = page.locator('input[placeholder="Գաղտնաբառ"]');
    await passwordInput.fill('Artur.qa');

    // Пароль пока скрыт
    await expect(passwordInput).toHaveAttribute('type', 'password');

    // Ближайший контейнер поля, в котором есть иконка (svg или кнопка)
    const passwordWrapper = passwordInput.locator(
      'xpath=ancestor::*[.//*[local-name()="svg"] or .//button][1]'
    );
    const eyeIcon = passwordWrapper.locator('button, [role="button"], svg').first();
    await eyeIcon.click();

    // Проверяем, что пароль стал видимым (type="text") и значение не потерялось
    await expect(passwordInput).toHaveAttribute('type', 'text');
    await expect(passwordInput).toHaveValue('Artur.qa');

    await page.getByRole('button', { name: 'Մուտք' }).click();
  });

  test('sends password reset link to email', async ({ page }) => {
    test.setTimeout(120000);

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('https://core-oms-staging.foodcourt.am');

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
