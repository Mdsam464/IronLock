async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        print("Viewport set to 390x844")

        await page.wait_for_selector('[data-testid="welcome-get-started"]', timeout=15000)
        await page.click('[data-testid="welcome-get-started"]', force=True)
        await page.wait_for_timeout(300)
        print("Step1 -> Step2")

        await page.wait_for_selector('[data-testid="primary-goal-trading"]', timeout=10000)
        await page.click('[data-testid="primary-goal-trading"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(350)
        print("Primary goal set")

        await page.wait_for_selector('[data-testid="additional-goal-study"]', timeout=10000)
        checked = await page.get_attribute('[data-testid="additional-goal-study"]', 'aria-checked')
        if checked != 'true':
            await page.click('[data-testid="additional-goal-study"]', force=True)
            await page.wait_for_timeout(200)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(350)
        print("Additional goals complete")

        await page.wait_for_selector('[data-testid="trading-rules-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(350)
        print("Trading rules step passed")

        await page.wait_for_selector('[data-testid="focus-rules-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(350)
        print("Focus rules step passed")

        await page.wait_for_selector('[data-testid="protection-title"]', timeout=10000)
        if await page.is_visible('[data-testid="permissions-do-later"]'):
            await page.click('[data-testid="permissions-do-later"]', force=True)
        else:
            await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_timeout(400)
        print("Protection step passed")

        await page.wait_for_selector('[data-testid="review-title"]', timeout=10000)
        review_trading = await page.is_visible('[data-testid="review-trading"]')
        review_study = await page.is_visible('[data-testid="review-focus-study"]')
        print(f"Review has trading row: {review_trading}")
        print(f"Review has study row: {review_study}")

        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/premium_page1_390.jpeg', type="jpeg", quality=40, full_page=False)
        print("Entered premium page 1")

        await page.click('[data-testid="premium-back-to-review"]', force=True)
        await page.wait_for_selector('[data-testid="review-title"]', timeout=10000)
        print("Premium back to review works")

        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=10000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)

        for p in [1,2,3,4,5,6]:
            await page.wait_for_selector(f'[data-testid="premium-panel-{p}"]', timeout=12000)
            await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
            await page.screenshot(path=f"/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/premium_page{p}_390.jpeg", type="jpeg", quality=40, full_page=False)
            print(f"Captured premium page {p}")
            if p < 6:
                await page.click('[data-testid="premium-next"]', force=True)
                await page.wait_for_timeout(500)

        annual_price = await page.inner_text('[data-testid="premium-renewal-price"]')
        await page.click('[data-testid="premium-tab-monthly"]', force=True)
        await page.wait_for_timeout(450)
        monthly_price = await page.inner_text('[data-testid="premium-renewal-price"]')
        print(f"Annual text: {annual_price}")
        print(f"Monthly text: {monthly_price}")

        await page.reload()
        await page.wait_for_timeout(1200)
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)
        page_text = await page.inner_text('[data-testid="premium-onboarding-page"]')
        print(f"After reload, premium page indicator: {page_text}")

        await page.click('[data-testid="premium-purchase-or-restore"]', force=True)
        await page.wait_for_selector('[data-testid="paywall-tier-monthly"]', timeout=12000)
        print("Paywall detour opened from premium")
        await page.go_back()
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)

        await page.click('[data-testid="premium-privacy"]', force=True)
        await page.wait_for_timeout(800)
        print(f"Opened privacy route: {page.url}")
        await page.go_back()
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)

        await page.click('[data-testid="premium-terms"]', force=True)
        await page.wait_for_timeout(800)
        print(f"Opened terms route: {page.url}")
        await page.go_back()
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)

        await page.click('[data-testid="premium-next"]', force=True)
        await page.wait_for_timeout(500)
        await page.wait_for_selector('[data-testid="premium-panel-7"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/premium_page7_390.jpeg', type="jpeg", quality=40, full_page=False)

        await page.click('[data-testid="premium-next"]', force=True)
        await page.wait_for_timeout(500)
        await page.wait_for_selector('[data-testid="premium-panel-8"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/premium_page8_390.jpeg', type="jpeg", quality=40, full_page=False)

        await page.click('[data-testid="premium-next"]', force=True)
        await page.wait_for_timeout(600)
        await page.wait_for_selector('[data-testid="premium-panel-9"]', timeout=12000)
        await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=15000)
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/premium_page9_390.jpeg', type="jpeg", quality=40, full_page=False)
        print("Reached premium page 9")

        for i in range(6):
            await page.click(f'[data-testid="premium-faq-{i}"]', force=True)
            await page.wait_for_selector('[data-testid="premium-faq-answer"]', timeout=8000)
            await page.click('[data-testid="premium-faq-close"]', force=True)
            await page.wait_for_timeout(250)
        print("FAQ buttons verified")

        await page.reload()
        await page.wait_for_timeout(1200)
        await page.wait_for_selector('[data-testid="premium-onboarding"]', timeout=12000)
        page_text_9 = await page.inner_text('[data-testid="premium-onboarding-page"]')
        print(f"After reload at FAQ stage: {page_text_9}")

        await page.click('[data-testid="premium-next"]', force=True)
        await page.wait_for_timeout(1200)
        has_error = await page.is_visible('[data-testid="premium-error"]')
        still_page9 = await page.is_visible('[data-testid="premium-panel-9"]')
        has_success = await page.is_visible('[data-testid="premium-panel-10"]')
        print(f"Page9 CTA error visible: {has_error}")
        print(f"Stayed on page9: {still_page9}")
        print(f"Unexpected success panel10: {has_success}")

        await page.click('[data-testid="premium-continue-free"]', force=True)
        await page.wait_for_selector('[data-testid="commitment-title"]', timeout=12000)
        print("Continue free returned to commitment")

        checked_after_skip = await page.get_attribute('[data-testid="onboarding-commitment-checkbox"]', 'aria-checked')
        print(f"Commitment checkbox state before reload: {checked_after_skip}")

        await page.reload()
        await page.wait_for_timeout(1000)
        await page.wait_for_selector('[data-testid="commitment-title"]', timeout=12000)
        checked_after_reload = await page.get_attribute('[data-testid="onboarding-commitment-checkbox"]', 'aria-checked')
        print(f"Commitment checkbox state after reload: {checked_after_reload}")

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
        print(f"390 flow failed: {str(e)}")
        await page.screenshot(path='/app/test_reports/artifacts/iter34_premium_onboarding_390/automation_output/20261025_032716_e44193807df9/failure_390.jpeg', type="jpeg", quality=40, full_page=False)

