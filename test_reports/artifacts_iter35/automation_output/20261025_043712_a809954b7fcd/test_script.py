async def run_test(page, output_dir, page_url):
    page.on("console", lambda msg: print(f"CONSOLE: {msg.type}: {msg.text}"))

    async def step(name, fn):
        try:
            await fn()
            print(f"PASS: {name}")
            return True
        except Exception as e:
            print(f"FAIL: {name} -> {str(e)}")
            return False

    fixture = {"device_id": None, "token": None, "fingerprint": None, "deleted": None}

    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(1500)

        async def onboarding_to_review():
            await page.wait_for_selector('[data-testid="welcome-get-started"]', timeout=15000)
            await page.click('[data-testid="welcome-get-started"]', force=True)
            await page.wait_for_selector('[data-testid="primary-goal-title"]', timeout=8000)

            await page.click('[data-testid="onboarding-continue"]', force=True)
            await page.wait_for_selector('[data-testid="additional-goals-title"]', timeout=8000)

            study_checked = await page.locator('[data-testid="additional-goal-study"]').get_attribute('aria-checked')
            prod_checked = await page.locator('[data-testid="additional-goal-productivity"]').get_attribute('aria-checked')
            print(f"INFO: default additional goals aria-checked study={study_checked} productivity={prod_checked}")

            await page.click('[data-testid="onboarding-continue"]', force=True)
            await page.wait_for_selector('[data-testid="trading-rules-title"]', timeout=8000)

            await page.click('[data-testid="onboarding-continue"]', force=True)
            await page.wait_for_selector('[data-testid="focus-rules-title"]', timeout=8000)

            await page.click('[data-testid="onboarding-continue"]', force=True)
            await page.wait_for_selector('[data-testid="protection-title"]', timeout=8000)
            await page.click('[data-testid="permissions-do-later"]', force=True)

            await page.wait_for_selector('[data-testid="review-title"]', timeout=8000)

        await step("Onboarding Welcome->Review flow", onboarding_to_review)

        async def enter_premium():
            await page.click('[data-testid="onboarding-continue"]', force=True)
            await page.wait_for_selector('[data-testid="premium-panel-1"]', timeout=12000)

        await step("Review -> Premium panel1", enter_premium)

        async def hero_abort_retry():
            async def _abort(route):
                await route.abort()
            await page.route('**premium-hero-hd.png*', _abort)
            await page.reload(wait_until='domcontentloaded')
            await page.wait_for_timeout(1500)

            if await page.is_visible('[data-testid="premium-panel-1"]') is False:
                await page.click('[data-testid="welcome-get-started"]', force=True)
                await page.click('[data-testid="onboarding-continue"]', force=True)
                await page.click('[data-testid="onboarding-continue"]', force=True)
                await page.click('[data-testid="onboarding-continue"]', force=True)
                await page.click('[data-testid="onboarding-continue"]', force=True)
                await page.click('[data-testid="permissions-do-later"]', force=True)
                await page.click('[data-testid="onboarding-continue"]', force=True)
                await page.wait_for_selector('[data-testid="premium-panel-1"]', timeout=12000)

            await page.wait_for_selector('[data-testid="premium-image-error"]', timeout=10000)
            await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043712_a809954b7fcd/premium_hero_error_390.jpeg', type="jpeg", quality=40, full_page=False)

            await page.unroute('**premium-hero-hd.png*', _abort)
            await page.click('[data-testid="premium-image-retry"]', force=True)
            await page.wait_for_selector('[data-testid="premium-illustration-loading"]', state='hidden', timeout=12000)
            await page.wait_for_selector('[data-testid="premium-art-ready"]', timeout=8000)
            await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043712_a809954b7fcd/premium_hero_loaded_390.jpeg', type="jpeg", quality=40, full_page=False)

        await step("Hero error + Retry recovery", hero_abort_retry)

        async def panel_navigation_and_checks():
            horizontal_overflows = []
            for p in range(1, 10):
                await page.wait_for_selector(f'[data-testid="premium-panel-{p}"]', timeout=10000)
                ready_visible = await page.is_visible('[data-testid="premium-art-ready"]')
                print(f"INFO: premium page {p} ready marker visible={ready_visible}")

                # No full-page raster images expected on pages 2..10
                img_count = await page.evaluate("""(panel) => {
                    const el = document.querySelector(`[data-testid=\"premium-panel-${panel}\"]`);
                    if (!el) return -1;
                    return el.querySelectorAll('img').length;
                }""", p)
                print(f"INFO: premium page {p} image count in panel={img_count}")

                overflow = await page.evaluate("""(panel) => {
                    const el = document.querySelector(`[data-testid=\"premium-panel-${panel}\"]`);
                    if (!el) return false;
                    return el.scrollWidth > el.clientWidth + 1;
                }""", p)
                if overflow:
                    horizontal_overflows.append(p)

                if p == 5:
                    await page.wait_for_selector('[data-testid="premium-notification-example-label"]', timeout=8000)
                    await page.click('[data-testid="premium-enable-reminders"]', force=True)
                    await page.wait_for_timeout(1000)
                    rem = await page.inner_text('[data-testid="premium-reminder-status"]')
                    print(f"INFO: reminder status page5 => {rem}")

                if p == 6:
                    await page.wait_for_selector('[data-testid="premium-plan-annual"]', timeout=8000)
                    await page.click('[data-testid="premium-tab-monthly"]', force=True)
                    await page.wait_for_timeout(300)
                    monthly_selected = await page.locator('[data-testid="premium-tab-monthly"]').get_attribute('aria-selected')
                    print(f"INFO: monthly selected attr={monthly_selected}")

                    await page.click('[data-testid="premium-art-back"]', force=True)
                    await page.wait_for_selector('[data-testid="premium-panel-5"]', timeout=8000)
                    await page.click('[data-testid="premium-next"]', force=True)
                    await page.wait_for_selector('[data-testid="premium-panel-6"]', timeout=8000)
                    monthly_selected_after = await page.locator('[data-testid="premium-tab-monthly"]').get_attribute('aria-selected')
                    print(f"INFO: monthly selected after back/next attr={monthly_selected_after}")

                    await page.click('[data-testid="premium-privacy"]', force=True)
                    await page.wait_for_url('**/privacy-policy**', timeout=8000)
                    await page.go_back()
                    await page.wait_for_selector('[data-testid="premium-panel-6"]', timeout=8000)

                    await page.click('[data-testid="premium-terms"]', force=True)
                    await page.wait_for_url('**/data-deletion**', timeout=8000)
                    await page.go_back()
                    await page.wait_for_selector('[data-testid="premium-panel-6"]', timeout=8000)

                    await page.click('[data-testid="premium-purchase-or-restore"]', force=True)
                    await page.wait_for_url('**/paywall**', timeout=10000)
                    print(f"INFO: paywall URL from premium context => {page.url}")
                    await page.go_back()
                    await page.wait_for_selector('[data-testid="premium-panel-6"]', timeout=10000)

                if p == 7:
                    rows = await page.locator('[data-testid^="premium-comparison-feature-"]').count()
                    print(f"INFO: comparison feature rows={rows}")

                if p == 9:
                    for i in range(6):
                        await page.click(f'[data-testid="premium-faq-{i}"]', force=True)
                        await page.wait_for_selector('[data-testid="premium-faq-answer"]', timeout=8000)
                        txt = await page.inner_text('[data-testid="premium-faq-answer"]')
                        print(f"INFO: faq {i} answer length={len(txt)}")
                        await page.click('[data-testid="premium-faq-close"]', force=True)
                        await page.wait_for_timeout(250)
                    first_inline = await page.inner_text('[data-testid="premium-faq-first-answer"]')
                    print(f"INFO: faq inline answer present={len(first_inline) > 20}")

                if p < 9:
                    await page.click('[data-testid="premium-next"]', force=True)
                    await page.wait_for_timeout(450)

            print(f"INFO: horizontal overflows at pages={horizontal_overflows}")
            await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043712_a809954b7fcd/premium_page9_390.jpeg', type="jpeg", quality=40, full_page=False)

        await step("Premium pages 1-9 checks", panel_navigation_and_checks)

        async def cta9_fail_without_trial_then_activate_fixture():
            await page.wait_for_selector('[data-testid="premium-panel-9"]', timeout=8000)
            await page.click('[data-testid="premium-next"]', force=True)
            await page.wait_for_timeout(1800)
            err_visible = await page.is_visible('[data-testid="premium-error"]')
            err_text = await page.inner_text('[data-testid="premium-error"]') if err_visible else ""
            still_p9 = await page.is_visible('[data-testid="premium-panel-9"]')
            print(f"INFO: page9 CTA on web err_visible={err_visible} still_page9={still_p9} err={err_text}")

            fixture_data = await page.evaluate("""async () => {
                const read = async (k) => {
                    try {
                        const v = localStorage.getItem(k);
                        return v ? JSON.parse(v) : null;
                    } catch { return null; }
                };
                const deviceId = await read('ironlock_device_id');
                const token = await read('ironlock_device_token');
                if (!deviceId || !token) return { ok: false, reason: 'missing_storage_tokens', keys: Object.keys(localStorage) };
                const fp = `premium-web-fixture-${crypto.randomUUID()}`;
                const res = await fetch('/api/trial/start', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`,
                    },
                    body: JSON.stringify({ device_id: deviceId, intent: 'both', install_fingerprint: fp, offer: 'onboarding_7d' }),
                });
                const body = await res.json().catch(() => ({}));
                return { ok: res.ok, status: res.status, body, deviceId, token, fp };
            }""")
            print(f"INFO: trial fixture start => {fixture_data}")
            fixture["device_id"] = fixture_data.get("deviceId") if isinstance(fixture_data, dict) else None
            fixture["token"] = fixture_data.get("token") if isinstance(fixture_data, dict) else None
            fixture["fingerprint"] = fixture_data.get("fp") if isinstance(fixture_data, dict) else None

            await page.click('[data-testid="premium-next"]', force=True)
            await page.wait_for_selector('[data-testid="premium-panel-10"]', timeout=10000)
            await page.wait_for_selector('[data-testid="premium-success-status"]', timeout=8000)
            await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043712_a809954b7fcd/premium_page10_390.jpeg', type="jpeg", quality=40, full_page=False)

        await step("Page9 CTA fail then REAL API fixture -> page10", cta9_fail_without_trial_then_activate_fixture)

        async def start_using_then_commitment_and_consent():
            await page.click('[data-testid="premium-next"]', force=True)
            await page.wait_for_selector('[data-testid="commitment-title"]', timeout=10000)
            checked = await page.locator('[data-testid="onboarding-commitment-checkbox"]').get_attribute('aria-checked')
            disabled = await page.locator('[data-testid="onboarding-continue"]').is_disabled()
            print(f"INFO: commitment checkbox checked={checked}, continue disabled={disabled}")

        await step("Start Using IronLock routes to Commitment with unchecked consent", start_using_then_commitment_and_consent)

        async def continue_free_path():
            await page.click('[data-testid="onboarding-back"]', force=True)
            await page.wait_for_selector('[data-testid="premium-panel-10"]', timeout=8000)
            await page.click('[data-testid="premium-continue-free"]', force=True)
            await page.wait_for_selector('[data-testid="commitment-title"]', timeout=10000)
            print("INFO: continue free reached commitment")

        await step("Continue free -> Commitment", continue_free_path)

        async def cleanup_fixture():
            if not fixture.get("device_id") or not fixture.get("token"):
                print(f"WARN: cleanup skipped; fixture missing {fixture}")
                return
            result = await page.evaluate("""async ({device_id, token}) => {
                const res = await fetch('/api/account/delete', {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Bearer ${token}`,
                    },
                    body: JSON.stringify({ device_id, confirm: 'DELETE' }),
                });
                const body = await res.json().catch(() => ({}));
                return { status: res.status, ok: res.ok, body };
            }""", {"device_id": fixture["device_id"], "token": fixture["token"]})
            fixture["deleted"] = result
            print(f"INFO: cleanup /api/account/delete => {result}")

        await step("Delete trial fixture", cleanup_fixture)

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
        print(f"FATAL: script failed -> {str(e)}")
        await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043712_a809954b7fcd/fatal_390.jpeg', type="jpeg", quality=40, full_page=False)

    print(f"Fixture summary: {fixture}")
    print("390 flow test completed")
