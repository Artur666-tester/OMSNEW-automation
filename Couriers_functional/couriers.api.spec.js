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
