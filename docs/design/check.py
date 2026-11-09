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
feature = files['docs/design/late-refinements.html']
for q in rulings['questions']:
    if q['status'] != 'OPEN':
        assert f'data-chosen="{q["selected"]}"' in files["docs/design/" + q["askedIn"]], 'CONTRADICTS ruling'
        assert q['appliedAt'], 'UNAPPLIED ruling'
def carry(text):
    return text.replace('../../assets/', 'assets/').replace('late-refinements.html', 'index.html').replace('late-refinements-inquiry.html', 'start-a-project.html')
css = (root / 'styles.css').read_text().strip()
for design, app in [('late-refinements.html','index.html'),('late-refinements-inquiry.html','start-a-project.html')]:
    drawing = files['docs/design/'+design]
    assert carry(re.search(r'<style>(.*?)</style>',drawing,re.S).group(1)).strip() == css, 'Carried CSS differs: '+design
    site = (root / app).read_text()
    for tag in ['header','main','footer']:
        pattern = rf'<{tag}\b.*?</{tag}>'
        assert carry(re.search(pattern,drawing,re.S).group()) == re.search(pattern,site,re.S).group(), 'Carried markup differs: '+app+' '+tag
home=(root/'index.html').read_text(); inquiry=(root/'start-a-project.html').read_text()
for target in ['philosophy','projects','about','process','services']:
    assert f'href="#{target}"' in home and f'id="{target}"' in home, 'Lost navigation: '+target
assert 'href="start-a-project.html"' in home and 'id="inquiry-form"' not in home
for target in ['inquiry-form','review-panel','confirmation-panel','edit-inquiry','confirm-inquiry','start-over']:
    assert f'id="{target}"' in inquiry, 'Lost inquiry flow: '+target
assert 'id="study-viewer"' in home
print('PASS: current declarations, tokens, applied rulings, exact two-page CSS/markup and retained flows')
