const { test, expect } = require('@playwright/test');
const { waitForEmail, extractLink } = require('./email.helper');

const EMAIL = 'arturbaghdasaryan590@gmail.com';
const GMAIL_APP_PASSWORD = 'zacm lylq kivi hzry';

test.describe('Forgot password flow', () => {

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
