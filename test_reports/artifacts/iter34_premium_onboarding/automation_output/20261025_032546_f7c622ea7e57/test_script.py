async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        print("Set viewport to mobile 390x844")

        await page.wait_for_timeout(1500)
        await page.wait_for_load_state("domcontentloaded")
        await page.wait_for_timeout(2500)
        print(f"Loaded URL: {page.url}")

        # Get error messages using specific selectors
        error_text = await page.evaluate("""() => {
        const errorElements = Array.from(document.querySelectorAll('.error, [class*="error"], [id*="error"]'));
        return errorElements.map(el => el.textContent).join(", ");
        }""")
        if error_text:
            print(f"Found error message: {error_text}")
        else:
            print("No error messages found on the page")

        await page.screenshot(path="/app/test_reports/artifacts/iter34_premium_onboarding/automation_output/20261025_032546_f7c622ea7e57/initial_load_390.jpeg", type="jpeg", quality=40, full_page=False)
        print("Initial app load screenshot captured")
    except Exception as e:
        print(f"Initial load check failed: {str(e)}")
        await page.screenshot(path="/app/test_reports/artifacts/iter34_premium_onboarding/automation_output/20261025_032546_f7c622ea7e57/initial_load_error.jpeg", type="jpeg", quality=40, full_page=False)

