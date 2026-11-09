"""Check the declared design files, shared tokens, rulings and carried photo heading."""
import json
import re
import subprocess
from pathlib import Path

root = Path(__file__).resolve().parents[2]
common = Path(subprocess.check_output(['git', 'rev-parse', '--git-common-dir'], cwd=root, text=True).strip())
if not common.is_absolute():
    common = root / common
current = json.loads((common / 'design-current.json').read_text())['files']
files = {name: (root / name).read_text() for name in current}
for name, text in files.items():
    assert Path(current[name]).resolve() == (root / name).resolve(), f'SUPERSEDED: {name}'
    assert 'data-question=' in text or 'data-questions="none"' in text, f'UNMARKED: {name}'
    if 'data-option=' in text:
        assert 'data-question=' in text, f'UNMARKED options: {name}'
for theme in [':root', ':root[data-theme="dark"]']:
    blocks = [re.search(re.escape(theme) + r'\{([^}]+)\}', text).group(1) for text in files.values()]
    assert len(set(blocks)) == 1, f'CONTRADICTS shared tokens: {theme}'
rulings = json.loads((root / 'docs/design/rulings.json').read_text())
feature = files['docs/design/editorial-layout.html']
for q in rulings['questions']:
    if q['status'] != 'OPEN':
        assert f'data-chosen="{q["selected"]}"' in files["docs/design/" + q["askedIn"]], 'CONTRADICTS ruling'
        assert q['appliedAt'], 'UNAPPLIED ruling'
css = (root / 'styles.css').read_text()
carried = re.search(r'<style>(.*?)</style>', feature, re.S).group(1).split('/* REVIEW ONLY */')[0].strip().replace('../../assets/', 'assets/')
assert carried == css.strip(), 'Product CSS differs from the approved shared component drawing'
for selector in ['.kc-photo-hero', '.kc-photo-hero .hero-image-stage>img', '.kc-photo-cutout', '.kc-photo-hero figcaption']:
    pattern = re.escape(selector) + r'\{[^}]+\}'
    assert re.findall(pattern, feature) == re.findall(pattern, css), f'Carried CSS differs: {selector}'
site = (root / 'index.html').read_text()
photo = r'<figure class="intro-image hero-model kc-photo-hero".*?</figure>'
assert re.search(photo, feature, re.S).group().replace('../../assets/', 'assets/') == re.search(photo, site, re.S).group(), 'Photo markup differs from approved drawing'
assert 'id="entrance"' not in site
for target in ['philosophy', 'projects', 'about', 'process', 'services', 'inquiry']:
    assert f'href="#{target}"' in site and f'id="{target}"' in site, f'Lost navigation flow: {target}'
for target in ['study-viewer', 'inquiry-form', 'review-panel', 'confirmation-panel', 'edit-inquiry', 'confirm-inquiry', 'start-over']:
    assert f'id="{target}"' in site, f'Lost retained flow: {target}'
for tag in ['header', 'main', 'footer']:
    pattern = rf'<{tag}\b.*?</{tag}>'
    assert re.search(pattern, feature, re.S).group().replace('../../assets/', 'assets/') == re.search(pattern, site, re.S).group(), f'Carried {tag} differs'
print('PASS: current declarations, shared tokens, applied ruling, carried photo markup/CSS and flow inventory')
