export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  // check if React attached: does the button toggle input click?
  const r = await page.evaluate(() => {
    const input = document.querySelector("input[type=file]");
    const btn = [...document.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Choose"),
    );
    let clicked = false;
    input?.addEventListener("click", () => {
      clicked = true;
    });
    btn?.click();
    return {
      clicked,
      hasInput: !!input,
      inputDisabled: input?.disabled,
      reactRoot: !!document.querySelector("[data-reactroot], #__next, main"),
      bodyChildren: document.body.children.length,
    };
  });
  return r;
}
