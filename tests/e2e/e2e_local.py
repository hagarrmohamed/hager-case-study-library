"""End-to-end test of the real app in Chrome (local mode, no backend).

    python -m pip install playwright      # once (uses your installed Chrome)
    python tests/e2e/e2e_local.py [output_dir]

Starts a static server, drives the UI like a user, and fails loudly on any
broken workflow or browser console error. Screenshots go to output_dir.
"""
import http.server, os, socketserver, struct, sys, threading, time, zlib, functools, re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "tests" / "e2e" / "out")
OUT.mkdir(parents=True, exist_ok=True)
PORT = 8765
BASE = f"http://127.0.0.1:{PORT}"
SECRET = "SECRET-INTERNAL-NOTE: client Smile Clinic overspent on the old broad audience."
LONG = SECRET + "\n\n" + "\n".join(f"Line {i}: CPL rose from $18 to $27 while CTR held at 1.1% and frequency climbed past 3.4." for i in range(1, 60))
results = []
errors = []
CUR = {}


def check(name, cond=True):
    results.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name, flush=True)
    if not cond:
        raise AssertionError(name)


def png(path, w, h, rgb):
    raw = b"".join(b"\x00" + bytes((rgb[0], (rgb[1] + y) % 256, rgb[2]) * w) for y in range(h))
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def serve():
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    handler = functools.partial(Quiet, directory=str(ROOT))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.ThreadingTCPServer(("127.0.0.1", PORT), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd


def main():
    shots = [OUT / f"shot{i}.png" for i in range(3)]
    png(shots[0], 640, 400, (40, 90, 200)); png(shots[1], 800, 500, (200, 60, 60)); png(shots[2], 900, 560, (30, 160, 90))
    httpd = serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", headless=True)
        ctx = browser.new_context(viewport={"width": 1440, "height": 950}, accept_downloads=True)
        page = ctx.new_page()
        CUR["page"] = page

        def watch(pg, label):
            pg.on("console", lambda m: errors.append(f"[{label}] {m.text}") if m.type == "error" else None)
            pg.on("pageerror", lambda e: errors.append(f"[{label}] pageerror {e}"))
        watch(page, "app")

        # --- local-mode login page -------------------------------------------------
        page.goto(f"{BASE}/login.html")
        expect(page.get_by_role("heading", name="Local mode")).to_be_visible()
        page.get_by_role("link", name="Open local workspace").click()
        expect(page.get_by_role("heading", name="Dashboard")).to_be_visible()
        check("dashboard loads with empty-state onboarding", page.get_by_text("Start your library").is_visible())
        check("dashboard numbers come from data (0 experiments)", page.locator(".stat", has_text="Total experiments").locator(".stat-value").inner_text() == "0")

        # --- industry ------------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/industries/new")
        page.locator('[data-key="name"] input').fill("Dental & Healthcare")
        page.locator('[data-key="market"] input').fill("Egypt & GCC")
        page.locator('[data-key="description"] textarea').fill("Clinics selling implants, aligners and whitening.\nHigh ticket, long consideration.")
        page.locator("form.form-card button[type=submit]").click()
        page.wait_for_url(re.compile(r"#/industries/[0-9a-f-]{36}$"))
        ind_id = page.url.split("/")[-1]
        expect(page.get_by_role("heading", name="Dental & Healthcare")).to_be_visible()
        check("industry created", True)
        # inline industry research notes
        page.goto(f"{BASE}/index.html#/industries/{ind_id}?tab=customers")
        page.locator('[data-key="customer_insights"] textarea').fill("Patients fear pain and hidden costs.")
        page.locator(".inline-save button", has_text="Save").click()
        expect(page.locator(".inline-save")).to_be_hidden()
        check("industry tab notes save inline", True)

        # --- project -------------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/projects/new?industry={ind_id}")
        page.locator('[data-key="name"] input').fill("Clinic A (alias)")
        page.locator('[data-key="website"] input').fill("https://smileclinic.example")
        page.locator("form.form-card button[type=submit]").click()
        page.wait_for_url(re.compile(r"#/projects/[0-9a-f-]{36}$"))
        proj_id = page.url.split("/")[-1]
        check("project created", True)

        # --- experiment editor -------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/experiments/new?project={proj_id}")
        page.locator('#sec-A [data-key="title"] input').fill("Price-anchored hook vs. pain hook for implant leads")
        page.locator('#sec-A [data-key="platform"] select').select_option("Meta Ads")
        page.locator('#sec-A [data-key="category"] select').select_option("Hook Testing")
        page.locator('[data-key="p_what"] textarea').fill(LONG)
        page.locator('[data-key="d_hypothesis"] textarea').fill("Showing the instalment price upfront filters tyre-kickers and lowers CPL.")
        page.locator('[data-key="g_what"] textarea').fill("Swapped the primary hook to a zebracorn price anchor in all 3 ads.")
        page.locator("#sec-F button", has_text="Choose metrics").click()
        page.locator(".modal label", has_text="Cost per lead").locator("input").check()
        page.locator(".modal label.check-pill", has_text=re.compile(r"^CTR$")).locator("input").check()
        page.locator(".modal button", has_text="Add selected").click()
        page.locator('#sec-F input[aria-label="Cost per lead / conversation before"]').fill("20")
        page.locator('#sec-F input[aria-label="CTR before"]').fill("1.2")
        page.wait_for_timeout(500)
        page.locator('#sec-I input[aria-label="Cost per lead / conversation after"]').fill("15")
        page.locator('#sec-I input[aria-label="CTR after"]').fill("1.8")
        page.keyboard.press("Control+s")
        expect(page.locator(".editor-bar .save-state")).to_contain_text("Saved")
        page.wait_for_url(re.compile(r"#/experiments/[0-9a-f-]{36}/edit$"))
        exp_id = page.url.split("/")[-2]
        check("experiment created and saved", True)
        sec_i = page.locator("#sec-I")
        check("CPL change −25% computed", "−25%" in sec_i.inner_text())
        check("CTR +50% computed, shown in pp", "+50%" in sec_i.inner_text() and "+0.6 pp" in sec_i.inner_text())
        check("verdict shown as Improved", sec_i.locator(".badge-good", has_text="Improved").count() >= 1)
        check("chart rendered", sec_i.locator("svg.chart").count() == 1)

        # --- screenshots ---------------------------------------------------------------
        with page.expect_file_chooser() as fc:
            page.locator("#sec-C .dropzone").click()
        fc.value.set_files([str(shots[0]), str(shots[1])])
        expect(page.locator("#sec-C .gallery-card img[src^='blob:']")).to_have_count(2)
        page.locator("#sec-C .gallery-card input[placeholder='What is this?']").first.fill("Ads Manager — before")
        expect(page.locator("#sec-C .save-hint", has_text="Saved").first).to_be_visible()
        with page.expect_file_chooser() as fc:
            page.locator("#sec-H .dropzone").click()
        fc.value.set_files([str(shots[2])])
        expect(page.locator("#sec-H .gallery-card img[src^='blob:']")).to_have_count(1)
        check("multiple screenshots uploaded before + after", True)
        page.locator("#sec-C .gallery-card .thumb").first.click()
        expect(page.locator(".lightbox .lb-img")).to_be_visible()
        check("lightbox opens full-size", page.locator(".lightbox .lb-img").get_attribute("src").startswith("blob:"))
        page.keyboard.press("Escape")
        expect(page.locator(".lightbox")).to_have_count(0)
        expect(page.locator("#sec-H .compare-grid")).to_be_visible()
        check("before/after comparison view shown", True)
        # replace a file
        with page.expect_file_chooser() as fc:
            page.locator("#sec-C .gallery-card").nth(1).get_by_role("button", name="Replace").click()
        fc.value.set_files([str(shots[2])])
        expect(page.locator("#sec-C .gallery-card .file-name", has_text="shot2.png")).to_have_count(1)
        check("screenshot replaced", True)

        # --- change log ------------------------------------------------------------------
        page.locator("#sec-G button", has_text="Add change log entry").click()
        page.locator('.entry-form [data-key="description"] textarea').fill("Paused pain-hook ads; launched price-anchor ads.")
        page.locator('.entry-form [data-key="result"] textarea').fill("CPL fell within 4 days.")
        page.locator(".entry-form button", has_text="Add entry").click()
        expect(page.locator(".timeline-item", has_text="Paused pain-hook ads")).to_be_visible()
        page.locator(".timeline-item").first.get_by_role("button", name="Edit").click()
        page.locator('.entry-form [data-key="description"] textarea').fill("Paused pain-hook ads; launched 3 price-anchor ads at same budget.")
        page.locator(".entry-form button", has_text="Save entry").click()
        expect(page.locator(".timeline-item", has_text="Edited 1×")).to_be_visible()
        check("change log entry added and edited with history kept", True)
        with page.expect_file_chooser() as fc:
            page.locator(".timeline-item .dropzone").first.click()
        fc.value.set_files([str(shots[0])])
        expect(page.locator(".timeline-item .gallery-card")).to_have_count(1)
        check("screenshot attached to change log entry", True)

        # --- persistence after reload -------------------------------------------------------
        page.reload()
        expect(page.locator('[data-key="p_what"] textarea')).to_have_value(LONG)
        check("long-form notes persisted exactly after reload", True)
        check("galleries persisted", page.locator("#sec-C .gallery-card").count() == 2 and page.locator("#sec-H .gallery-card").count() == 1)
        check("metrics persisted", page.locator('#sec-F input[aria-label="Cost per lead / conversation before"]').input_value() == "20")
        check("change log persisted", page.locator(".timeline-item", has_text="3 price-anchor ads").count() == 1)

        # edit preserves existing info
        page.locator('[data-key="a_learned"] textarea').fill("Price transparency pre-qualifies high-ticket leads.")
        page.locator(".editor-bar button", has_text="Save").click()
        expect(page.locator(".editor-bar .save-state")).to_contain_text("Saved")
        page.goto(f"{BASE}/index.html#/experiments/{exp_id}")
        body = page.locator("#view").inner_text()
        check("record view keeps earlier notes after edit", "SECRET-INTERNAL-NOTE" in body and "Price transparency" in body and "zebracorn" in body)

        # --- unsaved-changes guard ---------------------------------------------------------
        page.goto(f"{BASE}/index.html#/experiments/{exp_id}/edit")
        page.locator('[data-key="a_repeat"] textarea').fill("Unsaved thought")
        page.locator(".nav a", has_text="Dashboard").click()
        expect(page.get_by_role("heading", name="Leave without saving?")).to_be_visible()
        page.locator(".modal button", has_text="Cancel").click()
        check("unsaved-changes guard blocks navigation", "/edit" in page.url and page.locator('[data-key="a_repeat"] textarea').input_value() == "Unsaved thought")
        page.locator(".editor-bar button", has_text="Save").click()
        expect(page.locator(".editor-bar .save-state")).to_contain_text("Saved")

        # --- second experiment, search & filters ----------------------------------------------
        page.goto(f"{BASE}/index.html#/experiments/new?industry={ind_id}")
        page.locator('#sec-A [data-key="title"] input').fill("TikTok UGC opener test")
        page.locator('#sec-A [data-key="platform"] select').select_option("TikTok Ads")
        page.locator(".editor-bar button", has_text="Save").click()
        expect(page.locator(".editor-bar .save-state")).to_contain_text("Saved")
        exp2 = page.url.split("/")[-2]
        page.goto(f"{BASE}/index.html#/search?q=zebracorn")
        check("global search finds long-form note text", page.locator(".search-results li", has_text="Price-anchored hook").count() == 1)
        page.goto(f"{BASE}/index.html#/search?q=pain+hook+budget")
        check("search finds change log text", page.locator(".search-group", has_text="Change log entries").count() == 1)
        page.goto(f"{BASE}/index.html#/experiments?platform=TikTok%20Ads")
        check("platform filter", page.locator("tbody tr").count() == 1 and "TikTok UGC" in page.locator("tbody").inner_text())
        page.goto(f"{BASE}/index.html#/experiments")
        page.locator(".xtable input[type=search]").fill("implant leads")
        page.wait_for_timeout(400)
        check("text filter", page.locator("tbody tr").count() == 1)
        page.goto(f"{BASE}/index.html#/dashboard")
        check("dashboard counts real records", page.locator(".stat", has_text="Total experiments").locator(".stat-value").inner_text() == "2")
        check("dashboard missing-info count", int(page.locator(".stat", has_text="Missing information").locator(".stat-value").inner_text()) >= 1)
        page.screenshot(path=str(OUT / "desktop-dashboard.png"), full_page=True)

        # --- publishing --------------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/experiments/{exp_id}/edit")
        page.locator('.segmented button[data-v="public"]').click()
        page.locator(".vis-help button", has_text="Prepare public version").click()
        page.wait_for_url(re.compile(r"#/publish/[0-9a-f-]{36}$"))
        ver_id = page.url.split("/")[-1]
        page.locator('textarea[aria-label="Summary"]').fill("Contact dr@smileclinic.example for details")
        expect(page.locator(".findings", has_text="Email address")).to_be_visible()
        check("sensitive content warning raised for email", True)
        page.locator('textarea[aria-label="Summary"]').fill("A high-ticket dental advertiser cut cost per lead by changing one hook.")
        page.screenshot(path=str(OUT / "publish-review.png"), full_page=True)
        review_text = page.locator("#view").inner_text()
        check("no stray [object …] / null text in review UI", "[object" not in review_text and not re.search(r"^null$", review_text, re.M))
        page.locator(".pub-field", has_text="Hypothesis being tested").locator("input[type=checkbox]").check()
        page.locator("label", has_text="Include a results table").locator("input").check()
        page.locator('input[aria-label="Include Cost per lead / conversation"]').check()
        page.locator(".pub-shot", has_text="After").locator("input[type=checkbox]").check()
        page.locator(".publish-buttons button", has_text="Publish").click()
        publish_btn = page.locator(".modal-foot button", has_text="Publish")
        check("publish requires explicit confirmation", publish_btn.is_disabled())
        page.locator("#pub-confirm").check()
        publish_btn.click()
        expect(page.get_by_text("Published to the public library")).to_be_visible()

        pub = ctx.new_page(); watch(pub, "public")
        pub.goto(f"{BASE}/public-library.html")
        expect(pub.locator(".case-card")).to_have_count(1)
        pub.locator(".case-card").click()
        expect(pub.locator(".case h1")).to_be_visible()
        html = pub.content()
        check("public page shows approved hypothesis", "instalment price upfront" in html)
        check("public page shows approved metric only", "Cost per lead" in html and "CTR" not in pub.locator(".comparison").inner_text())
        check("public page hides unapproved internal notes", "SECRET-INTERNAL-NOTE" not in html and "zebracorn" not in html and "Smile Clinic" not in html)
        check("approved after-screenshot displayed", pub.locator(".cs-fig img").count() == 1)
        pub.screenshot(path=str(OUT / "public-case-study.png"), full_page=True)

        # internal edit must not leak into the published version
        page.goto(f"{BASE}/index.html#/experiments/{exp_id}/edit")
        page.locator('[data-key="d_hypothesis"] textarea').fill("CHANGED-INTERNALLY hypothesis")
        page.locator(".editor-bar button", has_text="Save").click()
        expect(page.locator(".editor-bar .save-state")).to_contain_text("Saved")
        pub.reload(); pub.wait_for_selector(".case h1")
        check("internal edits do not change the published copy", "CHANGED-INTERNALLY" not in pub.content() and "instalment price upfront" in pub.content())

        page.goto(f"{BASE}/index.html#/library")
        page.locator("tbody button", has_text="Unpublish").click()
        page.locator(".modal-foot button", has_text="Unpublish now").click()
        expect(page.get_by_text("Unpublished", exact=True).first).to_be_visible()
        pub.goto(f"{BASE}/public-library.html")
        expect(pub.get_by_text("No case studies published yet")).to_be_visible()
        check("unpublishing removes the public version", True)
        pub.goto(f"{BASE}/public-library.html#/c/anything")
        expect(pub.get_by_text("Case study not found")).to_be_visible()

        # --- export / import ---------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/settings")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download full backup").click()
        zip_path = OUT / "backup.zip"; dl.value.save_as(zip_path)
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download JSON").click()
        dl.value.save_as(OUT / "records.json")
        with page.expect_download() as dl:
            page.get_by_role("button", name="Download CSV").click()
        dl.value.save_as(OUT / "experiments.csv")
        check("exports downloaded", zip_path.stat().st_size > 1000 and "Price-anchored" in (OUT / "experiments.csv").read_text(encoding="utf-8-sig"))

        ctx2 = browser.new_context(viewport={"width": 1280, "height": 900})
        p2 = ctx2.new_page(); watch(p2, "import")
        p2.goto(f"{BASE}/index.html#/settings")
        p2.locator('input[aria-label="Backup file to import"]').set_input_files(str(zip_path))
        expect(p2.get_by_text("Import plan")).to_be_visible()
        p2.locator("button", has_text=re.compile(r"^Import \d+ new record")).click()
        p2.locator(".modal-foot button", has_text="Import").click()
        expect(p2.get_by_text(re.compile(r"Imported \d+ record"))).to_be_visible()
        p2.goto(f"{BASE}/index.html#/experiments/{exp_id}/edit")
        expect(p2.locator('[data-key="p_what"] textarea')).to_have_value(LONG)
        expect(p2.locator("#sec-C .gallery-card img[src^='blob:']")).to_have_count(2)
        check("import restores records and files into an empty workspace", p2.locator(".timeline-item").count() == 1)
        p2.goto(f"{BASE}/index.html#/settings")
        p2.locator('input[aria-label="Backup file to import"]').set_input_files(str(zip_path))
        expect(p2.get_by_text("Nothing new to import")).to_be_visible()
        check("re-import skips existing records (no overwrite)", True)
        ctx2.close()

        # --- deletion safeguards -------------------------------------------------------------
        page.goto(f"{BASE}/index.html#/industries/{ind_id}")
        page.locator(".page-actions .menu-wrap button").first.click()
        page.locator(".menu button", has_text="Delete").click()
        check("industry delete requires typing its name", page.locator(".modal-foot button", has_text="Delete permanently").is_disabled())
        check("delete dialog explains consequences", "experiment(s)" in page.locator(".modal").inner_text())
        page.locator(".modal-foot button", has_text="Cancel").click()
        page.goto(f"{BASE}/index.html#/experiments/{exp2}")
        page.locator(".page-actions .menu-wrap button").first.click()
        page.locator(".menu button", has_text="Delete").click()
        page.locator(".modal-foot button", has_text="Delete permanently").click()
        page.wait_for_url(re.compile(r"#/experiments$"))
        check("experiment deleted after confirmation", page.locator("tbody tr").count() == 1)

        # --- mobile layout ---------------------------------------------------------------------
        m = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, storage_state=ctx.storage_state())
        mp = m.new_page(); watch(mp, "mobile")
        # IndexedDB is per-context; import the backup so the mobile view has data
        mp.goto(f"{BASE}/index.html#/settings")
        mp.locator('input[aria-label="Backup file to import"]').set_input_files(str(zip_path))
        mp.locator("button", has_text=re.compile(r"^Import \d+ new record")).click()
        mp.locator(".modal-foot button", has_text="Import").click()
        expect(mp.get_by_text(re.compile(r"Imported \d+ record"))).to_be_visible()
        for route, name in [("#/dashboard", "mobile-dashboard"), (f"#/experiments/{exp_id}/edit", "mobile-editor"), ("#/experiments", "mobile-list"), (f"#/experiments/{exp_id}", "mobile-record")]:
            mp.goto(f"{BASE}/index.html{route}"); mp.wait_for_timeout(700)
            overflow = mp.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            mp.screenshot(path=str(OUT / f"{name}.png"), full_page=(name != "mobile-editor"))
            check(f"no horizontal overflow on {name} ({overflow}px)", overflow <= 1)
        mp.locator(".menu-btn").click()
        expect(mp.locator(".sidebar .nav a", has_text="All Experiments")).to_be_in_viewport()
        check("mobile navigation menu opens", True)
        m.close()

        page.goto(f"{BASE}/index.html#/experiments/{exp_id}/edit"); page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / "desktop-editor.png"))
        page.goto(f"{BASE}/index.html#/experiments/{exp_id}"); page.wait_for_timeout(600)
        page.screenshot(path=str(OUT / "desktop-record.png"), full_page=True)

        check(f"no browser console errors ({len(errors)})", not errors)
        browser.close()
    httpd.shutdown()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        try:
            CUR["page"].screenshot(path=str(OUT / "FAILURE.png"), full_page=True)
            print("URL at failure:", CUR["page"].url)
        except Exception:
            pass
        raise
    finally:
        passed = sum(1 for _, ok in results if ok)
        print(f"\n{passed}/{len(results)} checks passed")
