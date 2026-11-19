// const { test, expect } = require('@playwright/test');

// test.describe('Order creation flow with required field validation', () => {

//   test('displays "Required field" message if fields are empty', async ({ page }) => {

//     // Set viewport
//     await page.setViewportSize({ width: 1920, height: 1080 });

//     // Open application
//     await page.goto('https://core-oms-staging.foodcourt.am');

//     // Login
//     await page.locator('input[placeholder="username@gmail.com"]').fill('Super');
//     await page.locator('input[placeholder="Գաղտնաբառ"]').fill('Artur.qa');
//     await page.getByRole('button', { name: 'Մուտք' }).click();


//         await page.pause();
//   })

// })


const { test, expect } = require('@playwright/test');

test('shows error message when login or password is incorrect', async ({ page }) => {

    await page.goto('https://core-oms-staging.foodcourt.am');

    // Ввод неправильного логина
    await page.locator('input[placeholder="username@gmail.com"]').fill('WrongUser');

    // Ввод неправильного пароля
    await page.locator('input[placeholder="Գաղտնաբառ"]').fill('WrongPassword123');

    // Ожидаем ответ сервера 401
    const responsePromise = page.waitForResponse(response =>
        response.status() === 401
    );

    // Нажимаем кнопку Login
    await page.getByRole('button', { name: 'Մուտք' }).click();

    const response = await responsePromise;

    // Проверяем HTTP статус
    expect(response.status()).toBe(401);

    // Проверяем сообщение об ошибке
    await expect(
        page.getByText('Էլ. փոստը/մուտքանունը կամ գաղտնաբառը սխալ է։ Փորձեք կրկին։', { exact: false })
    ).toBeVisible();


        await page.pause();
});