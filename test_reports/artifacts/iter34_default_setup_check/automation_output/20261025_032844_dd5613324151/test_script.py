async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_selector('[data-testid="welcome-get-started"]', timeout=15000)
        await page.click('[data-testid="welcome-get-started"]', force=True)
        await page.wait_for_selector('[data-testid="primary-goal-trading"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="additional-goals-title"]', timeout=10000)
        val = await page.inner_text('[data-testid="additional-goals-subtitle"]')
        print(f"Additional goals subtitle: {val}")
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
        review_additional = await page.inner_text('[data-testid="review-additional-value"]')
        has_study_row = await page.is_visible('[data-testid="review-focus-study"]')
        print(f"Review additional value: {review_additional}")
        print(f"Review focus study row visible: {has_study_row}")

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
        print(f"Default setup check failed: {str(e)}")

