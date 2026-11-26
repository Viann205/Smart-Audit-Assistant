import { writeFileSync } from "fs";

export default async function run(page, ui) {
  const out = { steps: [] };
  // Sign in
  await page.goto("http://localhost:3000/login");
  await page
    .getByRole("textbox", { name: "Email / Username" })
    .fill("viann205");
  await page.locator('input[type="password"]').fill("wrong-password-attempt");
  // capture the password from the user? we cannot. Try sign-in and report.
  await page.getByRole("button", { name: "Sign In" }).click();
  await page.waitForTimeout(2000);
  out.afterLogin = page.url();
  out.body = await page.evaluate(() => document.body.innerText.slice(0, 500));
  return out;
}
