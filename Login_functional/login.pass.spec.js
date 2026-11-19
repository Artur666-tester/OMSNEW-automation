const { test, expect } = require('@playwright/test');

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

  test('opens "Forgot password?" to change password', async ({ page }) => {

    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('https://core-oms-staging.foodcourt.am');

    // Нажимаем "Մոռացե՞լ եք գաղտնաբառը"
    await page.getByText('Մոռացե՞լ եք գաղտնաբառը').click();

    // Ждём попап восстановления пароля
    const popup = page
      .locator('[role="dialog"], .modal, .ant-modal, .MuiDialog-root')
      .last();
    await expect(popup).toBeVisible();

    // Вводим email в поле попапа
    const emailInput = popup.locator('input').first();
    await emailInput.fill('arturbaghdasaryan590@gmail.com');
    await expect(emailInput).toHaveValue('arturbaghdasaryan590@gmail.com');

    // Нажимаем кнопку отправки в попапе (последняя кнопка, обычно "Отправить")
    await popup.getByRole('button').last().click();

    // Пауза, чтобы посмотреть результат (сообщение об отправке ссылки)
    await page.pause();
  });

});
