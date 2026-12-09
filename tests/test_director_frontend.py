import unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[1] / 'app'

class DirectorFrontendTests(unittest.TestCase):
    def test_dashboard_and_assets_exist(self):
        html=(ROOT/'director.html').read_text(encoding='utf-8')
        css=(ROOT/'director.css').read_text(encoding='utf-8')
        js=(ROOT/'director.js').read_text(encoding='utf-8')
        self.assertIn('href="director.css?', html)
        self.assertIn('src="director.js?', html)
        self.assertIn('id="project-select"', html)
        self.assertIn('id="departments"', html)
        self.assertIn('id="events"', html)
        self.assertIn('@media(max-width:650px)', css)
        self.assertIn("credentials:'same-origin'", js)
    def test_office_navigation_links_to_dashboard(self):
        html=(ROOT/'index.html').read_text(encoding='utf-8')
        self.assertIn('href="/director.html"', html)
        self.assertIn('>Director General</a>', html)
    def test_dashboard_uses_real_director_endpoints(self):
        js=(ROOT/'director.js').read_text(encoding='utf-8')
        self.assertIn("'/api/projects'", js)
        self.assertIn("'/api/director/projects/'", js)
        self.assertIn("'/events'", js)
        self.assertIn("'/approval'", js)
        self.assertIn("method:'POST'", js)
    def test_department_plan_is_explicitly_provisional(self):
        js=(ROOT/'director.js').read_text(encoding='utf-8')
        html=(ROOT/'director.html').read_text(encoding='utf-8')
        self.assertIn('POR CONFIGURAR', js)
        self.assertIn('no implica que los agentes estén conectados o activos', html)

if __name__ == '__main__':
    unittest.main()

    def test_dashboard_declares_android_viewport_and_owner_confirmation(self):
        html=(ROOT/'director.html').read_text(encoding='utf-8')
        js=(ROOT/'director.js').read_text(encoding='utf-8')
        self.assertIn('width=device-width, initial-scale=1, viewport-fit=cover', html)
        self.assertIn('window.confirm', js)
        self.assertIn('window.prompt', js)
