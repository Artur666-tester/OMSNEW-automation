const { test, expect } = require('@playwright/test');

const BASE_URL = 'https://core-oms-staging.foodcourt.am';
const LOGIN_API = `${BASE_URL}/api/Auth/Managers`;

test.describe('Login API', () => {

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
