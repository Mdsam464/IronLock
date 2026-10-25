async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 320, "height": 740})
        await page.wait_for_timeout(1200)

        # Reach premium quickly
        await page.click('[data-testid="welcome-get-started"]', force=True)
        await page.wait_for_selector('[data-testid="primary-goal-title"]', timeout=10000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="protection-title"]', timeout=8000)
        await page.click('[data-testid="permissions-do-later"]', force=True)
        await page.wait_for_selector('[data-testid="review-title"]', timeout=8000)
        await page.click('[data-testid="onboarding-continue"]', force=True)
        await page.wait_for_selector('[data-testid="premium-panel-1"]', timeout=12000)
        print("PASS: entered premium at 320x740")

        overflow_pages = []
        overlap_findings = []
        small_targets = []

        for p in range(1, 10):
            await page.wait_for_selector(f'[data-testid="premium-panel-{p}"]', timeout=8000)

            overflow = await page.evaluate("""(panel) => {
                const el = document.querySelector(`[data-testid=\"premium-panel-${panel}\"]`);
                if (!el) return false;
                return el.scrollWidth > el.clientWidth + 1;
            }""", p)
            if overflow:
                overflow_pages.append(p)

            # Find overlapping text/control boxes in current panel
            overlaps = await page.evaluate("""(panel) => {
                const root = document.querySelector(`[data-testid=\"premium-panel-${panel}\"]`);
                if (!root) return [];
                const nodes = Array.from(root.querySelectorAll('[data-testid], button, a, [role="button"], [role="checkbox"]'));
                const boxes = nodes.map(n => {
                    const r = n.getBoundingClientRect();
                    return { id: n.getAttribute('data-testid') || n.tagName, x: r.x, y: r.y, w: r.width, h: r.height };
                }).filter(b => b.w > 0 && b.h > 0);
                const out = [];
                for (let i = 0; i < boxes.length; i++) {
                    for (let j = i + 1; j < boxes.length; j++) {
                        const a = boxes[i], b = boxes[j];
                        const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
                        const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
                        if (ix * iy > 500) out.push(`${a.id}<->${b.id}`);
                    }
                }
                return out.slice(0, 8);
            }""", p)
            if overlaps:
                overlap_findings.append({"page": p, "pairs": overlaps})

            small = await page.evaluate("""(panel) => {
                const root = document.querySelector(`[data-testid=\"premium-panel-${panel}\"]`);
                if (!root) return [];
                const targets = Array.from(root.querySelectorAll('[data-testid], button, a, [role="button"], [role="checkbox"]'));
                return targets.map(n => {
                    const r = n.getBoundingClientRect();
                    return { id: n.getAttribute('data-testid') || n.tagName, w: Math.round(r.width), h: Math.round(r.height) };
                }).filter(t => t.w > 0 && t.h > 0 && (t.w < 44 || t.h < 44)).slice(0, 10);
            }""", p)
            if small:
                small_targets.append({"page": p, "targets": small})

            if p < 9:
                await page.click('[data-testid="premium-next"]', force=True)
                await page.wait_for_timeout(300)

        print(f"INFO: 320 overflow pages => {overflow_pages}")
        print(f"INFO: 320 overlap findings => {overlap_findings}")
        print(f"INFO: 320 small targets sample => {small_targets}")

        await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043741_6f51c6753d81/premium_page9_320.jpeg', type="jpeg", quality=40, full_page=False)
        print("PASS: captured 320 premium screenshot")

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
        print(f"FAIL 320 flow: {str(e)}")
        await page.screenshot(path='/app/test_reports/artifacts_iter35/automation_output/20261025_043741_6f51c6753d81/fail_320.jpeg', type="jpeg", quality=40, full_page=False)

    print("320 flow test completed")
