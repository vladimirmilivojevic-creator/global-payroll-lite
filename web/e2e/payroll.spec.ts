import { expect, test, type Page } from "@playwright/test";

const API_URL = "http://localhost:4000";

/** Every test starts from the same seeded demo data. */
test.beforeEach(async ({ request }) => {
  const login = await request.post(`${API_URL}/auth/login`, {
    data: { email: "maja.huber@alpine-robotics.example", password: "demo1234" },
  });
  const { token } = await login.json();
  const reset = await request.post(`${API_URL}/demo/reset`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(reset.status()).toBe(204);
});

async function loginAs(page: Page, role: "Payroll admin" | "Finance approver" | "Contractor") {
  await page.goto("/login");
  await page.getByRole("button", { name: `Log in as ${role}` }).click();
  // Wait until the token is stored: a page.goto() before that would land on the login page again.
  await expect(page.getByRole("button", { name: "Log out" })).toBeVisible();
}

async function logout(page: Page) {
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page.getByRole("heading", { name: "Try the demo" })).toBeVisible();
}

test("EUR payroll goes from invoice approval to payout with four-eyes approval", async ({ page }) => {
  await loginAs(page, "Payroll admin");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // 1. Approve the contractor's invoice so it is included in the run.
  await page.getByRole("navigation").getByRole("link", { name: "Invoices" }).click();
  const anaRow = page.getByRole("row", { name: /Ana Kowalska/ });
  await anaRow.getByRole("button", { name: "Approve" }).click();
  await expect(page.getByText("Nothing here.")).toBeVisible();

  // 2. Create this month's EUR run: every rule check passes.
  await page.getByRole("navigation").getByRole("link", { name: "Payroll runs" }).click();
  await page.getByRole("button", { name: "Create run" }).click();
  await expect(page).toHaveURL(/\/runs\/\d+$/);
  await expect(page.getByRole("heading", { name: /EUR payroll/ })).toBeVisible();
  await expect(page.getByText("All country rule checks passed")).toBeVisible();
  await expect(page.getByRole("row", { name: /Ana Kowalska/ })).toContainText("EUR 7,488.00");
  const runUrl = page.url();

  await page.getByRole("button", { name: "Submit for approval" }).click();
  await expect(page.getByText("Waiting for a finance approver")).toBeVisible();
  await logout(page);

  // 3. The finance approver approves.
  await loginAs(page, "Finance approver");
  await page.goto(runUrl);
  await page.getByRole("button", { name: "Approve run" }).click();
  await expect(page.getByText("Approved. The payroll admin can now pay it out.")).toBeVisible();
  await logout(page);

  // 4. The admin pays out; every line gets a payout reference.
  await loginAs(page, "Payroll admin");
  await page.goto(runUrl);
  await page.getByRole("button", { name: /Pay out EUR/ }).click();
  await expect(page.getByText("This run is paid.")).toBeVisible();
  await expect(page.getByText(/PAY-\d{4}-\d{2}-EUR-\d+/).first()).toBeVisible();

  // 5. The audit log tells the whole story.
  const history = page.locator("section", { has: page.getByRole("heading", { name: "History" }) });
  await expect(history).toContainText("Paid");
  await expect(history).toContainText("Daniel Weiss");
});

test("a missing document blocks the PLN run until it is received", async ({ page }) => {
  await loginAs(page, "Payroll admin");
  await page.getByRole("navigation").getByRole("link", { name: "Payroll runs" }).click();
  await page.getByLabel("Currency").selectOption("PLN");
  await page.getByRole("button", { name: "Create run" }).click();

  await expect(page.getByText("1 blocking issue")).toBeVisible();
  await expect(page.getByText("Missing document: PESEL number")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit for approval" })).toBeDisabled();
  const runUrl = page.url();

  await page.getByRole("link", { name: "Katarzyna Nowak" }).first().click();
  await page.getByRole("button", { name: "Mark as received" }).click();
  await expect(page.getByText("All country rule checks passed")).toBeVisible();

  await page.goto(runUrl);
  await expect(page.getByText("All country rule checks passed")).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit for approval" })).toBeEnabled();
});

test("a contractor submits an invoice and the amount comes from the contract", async ({ page }) => {
  await loginAs(page, "Contractor");
  await expect(page.getByRole("heading", { name: "Hi Ana" })).toBeVisible();

  const next = new Date();
  next.setUTCMonth(next.getUTCMonth() + 1, 1);
  await page.getByLabel("Month").fill(next.toISOString().slice(0, 7));
  await page.getByLabel("What did you work on?").fill("Checkout redesign");
  await page.getByLabel("Hours").fill("10");
  await page.getByRole("button", { name: "Submit invoice" }).click();
  await expect(page.getByText(/Invoice #\d+ sent: EUR\s480\.00/)).toBeVisible();
});

test("the notice period decides the earliest contract end date", async ({ page }) => {
  await loginAs(page, "Payroll admin");
  await page.getByRole("navigation").getByRole("link", { name: "Workers" }).click();
  await page.getByRole("link", { name: "Lena Gruber" }).click();
  await expect(page.getByText(/Required notice: 42 days/)).toBeVisible();

  await page.getByLabel("End date").fill(new Date().toISOString().slice(0, 10));
  await page.getByRole("button", { name: "End contract" }).click();
  await expect(page.getByRole("alert")).toContainText("The notice period is 42 days");
});
