async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        print("Viewport set for setup-rules regression")

        await page.wait_for_selector('[data-testid="review-title"]', timeout=12000)
        step_text = await page.inner_text('[data-testid="onboarding-step-number"]')
        print(f"Edit-only starts on step: {step_text}")

        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(800)
        print(f"URL after save: {page.url}")

        on_settings = '/settings' in page.url
        on_paywall = '/paywall' in page.url
        print(f"Returned to settings: {on_settings}")
        print(f"Unexpected paywall redirect: {on_paywall}")

        # Get error messages using specific selectors
        error_text = await page.evaluate("""() => {
        const errorElements = Array.from(document.querySelectorAll('.error, [class*="error"], [id*="error"]'));
        return errorElements.map(el => el.textContent).join(", ");
        }""")
        if error_text:
            print(f"Found error message: {error_text}")
        else:
            print("No error messages found on the page")

    except Exception as e:
        print(f"Setup-rules regression failed: {str(e)}")
        await page.screenshot(path='/app/test_reports/artifacts/iter34_regression_settings/automation_output/20261025_032828_31a7f4ec7357/failure_setup_rules.jpeg', type="jpeg", quality=40, full_page=False)

