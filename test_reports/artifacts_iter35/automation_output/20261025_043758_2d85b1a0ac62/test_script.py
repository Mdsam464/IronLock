async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(800)
        dpr = await page.evaluate("window.devicePixelRatio")
        print(f"INFO: devicePixelRatio={dpr}")

        await page.click('[data-testid="welcome-get-started"]', force=True)
        await page.wait_for_selector('[data-testid="primary-goal-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="permissions-do-later"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="premium-panel-1"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-illustration-loading"]', state='hidden', timeout=12000)
        await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043758_2d85b1a0ac62/premium_390_dpr_check.jpeg', type="jpeg", quality=40, full_page=False)
        print("PASS: DPR diagnostic screenshot captured")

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
        print(f"FAIL DPR check: {str(e)}")

