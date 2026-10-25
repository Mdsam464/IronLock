async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 320, "height": 740})
        print("Viewport set to 320x740")

        await page.wait_for_selector('[data-testid="welcome-get-started"]', timeout=15000)
        await page.click('[data-testid="welcome-get-started"]', force=True)
        await page.wait_for_selector('[data-testid="primary-goal-trading"]', timeout=10000)
        await page.click('[data-testid="primary-goal-trading"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="additional-goal-study"]', timeout=10000)
        checked = await page.get_attribute('[data-testid="additional-goal-study"]', 'aria-checked')
        if checked != 'true':
            await page.click('[data-testid="additional-goal-study"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="trading-rules-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="focus-rules-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="protection-title"]', timeout=10000)
        if await page.is_visible('[data-testid="permissions-do-later"]'):
            await page.click('[data-testid="permissions-do-later"]', force=True)
        else:
            await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="review-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)

        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_320/automation_output/20261025_032801_923f74a7bcbe/premium_page1_320.jpeg', type="jpeg", quality=40, full_page=False)

        overflow_1 = await page.evaluate("""() => ({
          bodyScroll: document.body.scrollWidth,
          htmlScroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
          overflow: document.body.scrollWidth > window.innerWidth || document.documentElement.scrollWidth > window.innerWidth
        })""")
        print(f"Overflow page1: {overflow_1}")

        for _ in range(5):
            await page.click('[data-testid="premium-next"]', force=True)
            await page.wait_for_timeout(450)
            await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)

        await page.wait_for_selector('[data-testid="premium-panel-6"]', timeout=12000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_320/automation_output/20261025_032801_923f74a7bcbe/premium_page6_320.jpeg', type="jpeg", quality=40, full_page=False)
        overflow_6 = await page.evaluate("""() => ({
          bodyScroll: document.body.scrollWidth,
          htmlScroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
          overflow: document.body.scrollWidth > window.innerWidth || document.documentElement.scrollWidth > window.innerWidth
        })""")
        print(f"Overflow page6: {overflow_6}")

        bb_next = await page.locator('[data-testid="premium-next"]').bounding_box()
        bb_skip = await page.locator('[data-testid="premium-continue-free"]').bounding_box()
        print(f"premium-next size: {bb_next}")
        print(f"premium-continue-free size: {bb_skip}")

        for _ in range(3):
            await page.click('[data-testid="premium-next"]', force=True)
            await page.wait_for_timeout(500)
            await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)

        await page.wait_for_selector('[data-testid="premium-panel-9"]', timeout=12000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_320/automation_output/20261025_032801_923f74a7bcbe/premium_page9_320.jpeg', type="jpeg", quality=40, full_page=False)
        overflow_9 = await page.evaluate("""() => ({
          bodyScroll: document.body.scrollWidth,
          htmlScroll: document.documentElement.scrollWidth,
          inner: window.innerWidth,
          overflow: document.body.scrollWidth > window.innerWidth || document.documentElement.scrollWidth > window.innerWidth
        })""")
        print(f"Overflow page9: {overflow_9}")

        faq0 = await page.locator('[data-testid="premium-faq-0"]').bounding_box()
        faq1 = await page.locator('[data-testid="premium-faq-1"]').bounding_box()
        print(f"FAQ0 size: {faq0}")
        print(f"FAQ1 size: {faq1}")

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
        print(f"320 flow failed: {str(e)}")
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_320/automation_output/20261025_032801_923f74a7bcbe/failure_320.jpeg', type="jpeg", quality=40, full_page=False)

