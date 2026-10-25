async def run_test(page, output_dir, page_url):
    try:
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.wait_for_timeout(3000)
        print(f"Loaded URL: {page.url}")
        await page.screenshot(path="/app/test_reports/artifacts_iter35/automation_output/20261025_043553_2d618deed763/quick_load_390x844.jpeg", type="jpeg", quality=40, full_page=False)
        print("Quick load screenshot captured")
    except Exception as e:
        print(f"Quick load failed: {str(e)}")
