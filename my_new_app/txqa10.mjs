export default async function run(page, ui) {
  await page.goto("http://localhost:3000/transactions");
  await page.waitForTimeout(2000);
  // check how many upload cards exist on the page and whether an HMR mutation broke them
  const r = await page.evaluate(() => {
    const inputs = [...document.querySelectorAll("input[type=file]")];
    const inputsInfo = inputs.map((i) => ({
      inDoc: document.contains(i),
      cls: i.className,
      parent: i.parentElement?.className?.slice(0, 40),
    }));
    const cards = [...document.querySelectorAll("div")].filter((d) =>
      [...d.querySelectorAll("button")].some((b) =>
        b.textContent?.includes("Choose"),
      ),
    ).length;
    // how many "Choose files" buttons
    const chooseBtns = [...document.querySelectorAll("button")].filter((b) =>
      b.textContent?.includes("Choose"),
    ).length;
    return { inputs: inputsInfo, cards, chooseBtns };
  });
  return r;
}
