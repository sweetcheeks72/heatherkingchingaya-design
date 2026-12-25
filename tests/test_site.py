"""Static gate for the King Chingaya Design site — latest revision (Feedback 1.pdf, 3 October 2026).

Run with either:
    python3 tests/test_site.py
    python3 -m pytest tests/test_site.py
Requires Pillow.

Floor-plan preservation
-----------------------
The 8 November approved layout removes the entrance. The plan model, deterministic
standalone SVG, manifest and floor-plan.html remain checked as review artifacts.
The photo-cutout heading replaces the sage/vine band. Existing gallery, scene,
privacy, asset-integrity and accessibility checks remain in force.
"""
from __future__ import annotations

import colorsys
import hashlib
import importlib.util
import json
import math
import os
import re
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path

try:
    from PIL import Image, ImageStat
except ImportError:
    Image = ImageStat = None


ROOT = Path(__file__).resolve().parents[1]
HTML = (ROOT / "index.html").read_text(encoding="utf-8")
CSS = (ROOT / "styles.css").read_text(encoding="utf-8")
JS = (ROOT / "app.js").read_text(encoding="utf-8")
INQUIRY = (ROOT / "start-a-project.html").read_text()
INQUIRY_JS = (ROOT / "inquiry.js").read_text()
FILM = json.loads((ROOT / "assets/film/provenance.json").read_text())

PLAN_GENERATOR = ROOT / "scripts" / "build_floor_plan.py"
PLAN_MODEL = ROOT / "assets" / "brand" / "floor-plan-model.json"
PLAN_SVG = ROOT / "assets" / "brand" / "entry-floor-plan.svg"
STRICT_PLAN = os.environ.get("REQUIRE_PLAN_INTEGRATION") == "1"
PLAN_STAGES = ("plan-shell", "plan-fixtures", "plan-furniture")
MAX_REVEAL_SECONDS = 4.5

# Rooms the latest brief and the user's confirmed Dallas program require. Matched as words in the
# model's keys/strings only; no deeper schema is assumed until the model file exists.
REQUIRED_MODEL_ROOMS = {
    "courtyard": ("courtyard",),
    "kitchen": ("kitchen",),
    "pantry": ("pantry",),
    "dining room": ("dining",),
    "living room": ("living",),
    "entry": ("entry", "foyer"),
    "coat closet": ("coat",),
    "primary bedroom": ("primary bed",),
    "guest bedroom": ("guest bed",),
    "hallway / sitting area": ("hall", "sitting"),
}

# The pre-redesign snapshot taken before this task. Optional: if it is not next to the
# site (e.g. in a fresh checkout) the hardcoded hashes below are used instead.
BASELINE_MANIFEST = ROOT.parent / "baseline-manifest.json"

# Hashes copied from ../baseline-manifest.json (lower-case hex SHA256).
BASELINE_HASHES = {
    "assets/brand/jasmine-vines-v1.png": "f734c989778db6688070e29e97e7229296c471a01352c18da17bb54da81b3f63",
    "assets/brand/dallas-map.jpeg": "b333cd2003e3330f1d204f557bafad7764a687b9886a1a71bd7ceadad2c67ffc",
    "assets/brief/architectural-model.webp": "37347bcfc083275137887ade64dfb0375d15e3cb6de641cc7d3159ea41e5d957",
    "assets/brief/sunken-living-room.webp": "732783d3c2afde793a738cb70c3f77f07e2662002484923d32bc7a6b392381a3",
    "assets/brief/hospitality-elevation.webp": "8f8fdf1fb80d08ea09d3b2c47e28da72c8d6c4f96a586473d037a0352503c51b",
    "assets/brief/bedroom-terrace.webp": "1df6949e6ec3a388d0d33849187dd80825fdc7d9536decfb683b2a224c7d9dfc",
    "assets/brief/bedroom-artwork.webp": "96fceca283d5f7ed2d5a179a2ec9442f78aa0acacefeecab6784b2fd1ac4507f",
    "assets/brief/bathroom.webp": "124eced56cb2489232ad989f0c914e6ab515ee23b273d772d8129e5031cef571",
    "assets/fonts/fraunces-latin-full-italic.woff2": "04a14ea380db53a35a3ec651934b21061234685bb604d30aac82663b5d9e539b",
    "assets/fonts/fraunces-latin-full-normal.woff2": "7e744849028e2219e2aa1bc467dc4032980dc4487c9c3da3010081cd72d3b103",
    "assets/fonts/instrument-sans-latin-wght-normal.woff2": "2ee17598a98d8a59e4df8152d015bec9ab8e4d5672cc0ab42bef806b568e3971",
    "assets/fonts/instrument-sans-OFL.txt": "c27a3c53c3beed7f5c26853afa15991478ff7145d3754a36b0382f84e10c0d03",
    "assets/fonts/fraunces-OFL.txt": "cd3384cafac6f2bddc3955273958a2e029f97027c8037ac539ef5744a77b579e",
}
# Baseline files that this redesign is allowed to change.
BASELINE_MUTABLE_ASSETS = {"assets/brand/manifest.json"}

# Feedback 2 restaurant images: the baseline predates them, so their provenance record
# (assets/brief/feedback-2-manifest.json) is pinned here verbatim.
FEEDBACK_2_MANIFEST = {
    "source": {
        "library_file_id": "libfile_c995d2cdade88191b4ccdd1534fec23e",
        "file_id": "file_0000000073ac8230acaff44ec5c6f5fb",
        "filename": "Feedback 2.pdf",
        "version": 0,
        "sha256": "1e77c5cda44d416d86a21a5602856c9d59fe14cbccb6c0e6a20bd17a8577af8e",
    },
    "assets": {
        "restaurant-window.png": {
            "source_page": 2, "source_image": 2, "width": 1597, "height": 1291,
            "sha256": "27b8b8e7b58ec4e8e17c656020166b9583c03fe015d1bc1c1e04dca9d4317da5",
            "operation": "Original embedded PNG extracted from supplied PDF without resizing or retouching",
        },
        "restaurant-booths.png": {
            "source_page": 2, "source_image": 3, "width": 1721, "height": 1252,
            "sha256": "2c15b5863cb85b2c9dae2d1234bb18053c90646e6d176a8e9d66c3d52fdefe4c",
            "operation": "Original embedded PNG extracted from supplied PDF without resizing or retouching",
        },
        "restaurant-counter.png": {
            "source_page": 3, "source_image": 1, "width": 1000, "height": 727,
            "sha256": "69b2ffd35b1854720ed5a955ae7257bec7026a25942cb8fe34a791011963caf7",
            "operation": "Original embedded PNG extracted from supplied PDF without resizing or retouching",
        },
    },
}
RESTAURANT_SIZES = {
    "restaurant-window.png": (1597, 1291),
    "restaurant-booths.png": (1721, 1252),
    "restaurant-counter.png": (1000, 727),
}

LEGACY_GALLERY = [
    "assets/brief/architectural-model.webp",
    "assets/brief/sunken-living-room.webp",
    "assets/brief/hospitality-elevation.webp",
    "assets/brief/bedroom-terrace.webp",
    "assets/brief/bedroom-artwork.webp",
    "assets/brief/bathroom.webp",
    "assets/brief/restaurant-window.png",
    "assets/brief/restaurant-booths.png",
    "assets/brief/restaurant-counter.png",
]

# Explicit owner approval replaces the old ordering and interior overlays.
EXPECTED_GALLERY = ['assets/film/rose-dining.png', 'assets/film/restaurant-booths.png', 'assets/film/back-entry.png', 'assets/film/sunken-living-room.png', 'assets/film/restaurant-window.png', 'assets/film/bedroom-terrace-sunny.png', 'assets/film/bedroom-artwork.png', 'assets/film/bathroom-wide.png', 'assets/film/restaurant-counter.png', 'assets/film/noel-living-room-soft.png']
# The site shows lightweight copies (scripts/pack_web_images.py); the approved film masters stay unmodified.
DISPLAYED_GALLERY = [re.sub(r"^assets/film/(.+)\.png$", r"assets/web/film/\1.webp", path) for path in EXPECTED_GALLERY]
MASTER_OF = dict(zip(DISPLAYED_GALLERY, EXPECTED_GALLERY))
SOCIAL_LINKS = ("https://www.instagram.com/king_chingaya_design/", "https://substack.com/@heatherkingchingaya")  # links requested by the owner
PROJECT_MANIFEST = json.loads((ROOT / "assets/projects/manifest.json").read_text())


# User copy ruling, 8 November 2026: unnumbered headings, in page order.
SECTION_TITLES = [
    ("philosophy", "Design Philosophy"),
    ("about", "About Heather"),
    ("process", "Working Together"),
    ("services", "Services"),
]
# Copy the latest brief removed (philosophy taglines and the large poetic sub-headings).
REMOVED_COPY = (
    "grounded in people", "considered in every detail", "made to become your own",
    "a love of people", "a lifelong love of design",
)
# Feedback 3 element heights before the latest "more green" request (styles.css, Feedback 3).
F3_BAND_TOP_PADDING = (28, 7.0)        # padding-top: max(28px, 7vw)
F3_STRAND_ASPECT = 369 / 1933           # full-width strand box, height / width

# Colours that belonged to the provisional blue direction and must not return.
OLD_BLUE_TOKENS = ("#284d70", "#152a3a", "#0000ff", "#00f;", "#00f}")

RASTER_SUFFIXES = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif", ".bmp", ".tif", ".tiff"}

# Affirmative certification claims the plan and review artifacts must never make.
COMPLIANCE_CLAIM = re.compile(
    r"(?<!not )(?<!never )(?<!no )\b(code[- ]compliant|meets (?:the )?(?:building )?code|permit[- ]ready|"
    r"construction[- ]ready|approved for construction|guaranteed compliance)\b"
)

PENDING: list[str] = []


class SiteParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.ids: set[str] = set()
        self.id_list: list[str] = []
        self.links: list[str] = []
        self.images: list[dict[str, str]] = []
        self.headings: list[int] = []
        self.forms: list[dict[str, str]] = []
        self.labels_for: set[str] = set()
        self.controls: list[dict[str, str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        data = {key: value or "" for key, value in attrs}
        if data.get("id"):
            self.ids.add(data["id"])
            self.id_list.append(data["id"])
        if tag == "a":
            self.links.append(data.get("href", ""))
        if tag == "img":
            self.images.append(data)
        if re.fullmatch(r"h[1-6]", tag):
            self.headings.append(int(tag[1]))
        if tag == "form":
            self.forms.append(data)
        if tag == "label" and data.get("for"):
            self.labels_for.add(data["for"])
        if tag in {"input", "textarea", "select"}:
            self.controls.append(data)


VOID_TAGS = {"img", "input", "br", "hr", "meta", "link", "source", "area", "base", "col", "embed", "wbr"}


class Node:
    def __init__(self, tag: str, attrs: dict[str, str], parent: "Node | None") -> None:
        self.tag = tag
        self.attrs = attrs
        self.parent = parent
        self.children: list[Node | str] = []

    @property
    def classes(self) -> set[str]:
        return set(self.attrs.get("class", "").split())

    def text(self) -> str:
        return "".join(child if isinstance(child, str) else child.text() for child in self.children)

    def iter(self):
        for child in self.children:
            if isinstance(child, Node):
                yield child
                yield from child.iter()

    def find_all(self, tag: str | None = None, cls: str | None = None) -> list["Node"]:
        return [n for n in self.iter() if (tag is None or n.tag == tag) and (cls is None or cls in n.classes)]

    def find(self, tag: str | None = None, cls: str | None = None) -> "Node | None":
        found = self.find_all(tag, cls)
        return found[0] if found else None

    def ancestors(self):
        node = self.parent
        while node is not None:
            yield node
            node = node.parent


class TreeParser(HTMLParser):
    """Minimal DOM tree, sufficient for this hand-written, well-formed page."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("#document", {}, None)
        self.current = self.root

    def handle_starttag(self, tag, attrs):
        node = Node(tag, {k: v or "" for k, v in attrs}, self.current)
        self.current.children.append(node)
        if tag not in VOID_TAGS:
            self.current = node

    def handle_startendtag(self, tag, attrs):
        self.current.children.append(Node(tag, {k: v or "" for k, v in attrs}, self.current))

    def handle_endtag(self, tag):
        node = self.current
        while node is not None and node.tag != tag:
            node = node.parent
        if node is not None and node.parent is not None:
            self.current = node.parent

    def handle_data(self, data):
        self.current.children.append(data)


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest().upper()


def png_ihdr_size(path: Path) -> tuple[int, int]:
    head = path.read_bytes()[:24]
    if head[:8] != b"\x89PNG\r\n\x1a\n" or head[12:16] != b"IHDR":
        raise AssertionError(f"Not a PNG with a leading IHDR chunk: {path.name}")
    return struct.unpack(">II", head[16:24])


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    if len(value) == 3:
        value = "".join(ch * 2 for ch in value)
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def luminance(hex_color: str) -> float:
    values = [channel / 255 for channel in hex_rgb(hex_color)]
    linear = [value / 12.92 if value <= 0.04045 else ((value + 0.055) / 1.055) ** 2.4 for value in values]
    return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]


def contrast(a: str, b: str) -> float:
    la, lb = luminance(a), luminance(b)
    return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)


def is_green(hex_color: str) -> bool:
    r, g, b = hex_rgb(hex_color)
    return g > r and g > b


def is_blue(hex_color: str) -> bool:
    """True for a perceptibly saturated blue (hue 190-250 degrees). Purples and near-greys pass."""
    r, g, b = (channel / 255 for channel in hex_rgb(hex_color))
    hue, saturation, _ = colorsys.rgb_to_hsv(r, g, b)
    return 190 <= hue * 360 <= 250 and saturation >= 0.15


def css_rule(selector: str) -> str:
    """Return the declaration block of the first top-level rule that is exactly `selector`."""
    match = re.search(r"(?:^|[}\s])" + re.escape(selector) + r"\{([^}]*)\}", CSS)
    if not match:
        raise AssertionError(f"Missing CSS rule: {selector}")
    return match.group(1)


def css_blocks(css: str | None = None) -> list[tuple[str, str, str]]:
    """Every style rule as (context, selector list, declarations).

    `context` is the space-joined chain of enclosing at-rule preludes (normalised to
    "@media (...)"), or "" for a top-level rule. Comments are stripped first.
    """
    text = re.sub(r"/\*.*?\*/", "", CSS if css is None else css, flags=re.S)
    blocks: list[tuple[str, str, str]] = []
    stack: list[str] = []
    prelude = ""
    i = 0
    while i < len(text):
        ch = text[i]
        if ch == "{":
            head = " ".join(prelude.split()).replace("@media(", "@media (")
            prelude = ""
            if head.startswith(("@media", "@supports", "@keyframes")):
                stack.append(head)
                i += 1
                continue
            end = text.index("}", i)
            blocks.append((" ".join(stack), head, text[i + 1:end]))
            i = end + 1
            continue
        if ch == "}":
            if stack:
                stack.pop()
            prelude = ""
            i += 1
            continue
        prelude += ch
        i += 1
    return blocks


def css_rules_with(selector: str, context: str | None = "") -> list[str]:
    """Declarations of every rule whose selector list contains exactly `selector`.

    context="" means top level only; None means any context.
    """
    return [
        decls for ctx, head, decls in css_blocks()
        if (context is None or ctx == context) and selector in [part.strip() for part in head.split(",")]
    ]


def visible_text(node: "Node", skip=lambda n: False) -> str:
    """Text that is painted on screen: skips .sr-only and [hidden] subtrees (aria-hidden text is still visible)."""
    parts: list[str] = []
    for child in node.children:
        if isinstance(child, str):
            parts.append(child)
        elif "sr-only" not in child.classes and "hidden" not in child.attrs and not skip(child):
            parts.append(visible_text(child, skip))
    return "".join(parts)


def css_var(name: str) -> str:
    """The colour of a custom property, following var() references to the palette tokens."""
    match = re.search(rf"--{re.escape(name)}:\s*(#[0-9a-fA-F]{{6}}|var\(--([\w-]+)\))\s*[;}}]", CSS)
    check(match is not None, f"Missing CSS custom property --{name}")
    return css_var(match.group(2)) if match.group(2) else match.group(1)


def css_var_text(name: str) -> str:
    match = re.search(r"--" + re.escape(name) + r":([^;}]+)", CSS)
    if not match:
        raise AssertionError(f"Missing CSS custom property --{name}")
    return match.group(1)


def resolve_color(value: str) -> str:
    value = value.strip()
    var = re.fullmatch(r"var\(--([\w-]+)\)", value)
    if var:
        return css_var(var.group(1))
    if re.fullmatch(r"#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}", value):
        return value.lower()
    if value.lower() in {"#fff", "#ffffff", "white"}:
        return "#ffffff"
    raise AssertionError(f"Unresolvable colour value: {value}")


def decl_color(decls: str, prop: str) -> str:
    match = re.search(r"(?:^|;)" + prop + r":([^;}!]+)", decls)
    if not match:
        raise AssertionError(f"Missing {prop} in: {decls[:80]}")
    return resolve_color(match.group(1))


def check(condition: bool, message: str) -> None:
    if not condition:
        raise AssertionError(message)


def pending(message: str) -> None:
    """An integration-dependent check that cannot run yet. Fails only under REQUIRE_PLAN_INTEGRATION=1."""
    if STRICT_PLAN:
        raise AssertionError(f"Plan integration required (REQUIRE_PLAN_INTEGRATION=1): {message}")
    PENDING.append(message)


def baseline_hashes() -> dict[str, str]:
    hashes = dict(BASELINE_HASHES)
    if BASELINE_MANIFEST.is_file():
        files = json.loads(BASELINE_MANIFEST.read_text(encoding="utf-8"))["files"]
        for rel, expected in BASELINE_HASHES.items():
            check(files.get(rel, {}).get("sha256") == expected, f"Hardcoded baseline hash disagrees with baseline-manifest.json: {rel}")
        for rel, record in files.items():
            if rel.startswith("assets/") and rel not in BASELINE_MUTABLE_ASSETS:
                hashes[rel] = record["sha256"]
    return hashes


def local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def parse_viewbox(value: str | None) -> tuple[float, float, float, float]:
    parts = re.split(r"[\s,]+", (value or "").strip())
    check(len(parts) == 4, f"SVG viewBox must have four numbers: {value!r}")
    try:
        x, y, w, h = (float(p) for p in parts)
    except ValueError:
        raise AssertionError(f"SVG viewBox must be numeric: {value!r}")
    check(w > 0 and h > 0, f"SVG viewBox needs a positive size: {value!r}")
    return x, y, w, h


def svg_safety(svg_text: str, root, where: str) -> None:
    """Shared safety rules for the inline and external plan SVGs: vector only, no script, no external refs, no SMIL, no blue."""
    lower = svg_text.lower()
    names = {local(e.tag).lower() for e in root.iter()}
    for banned in ("script", "foreignobject", "image", "iframe", "a", "animate", "animatetransform", "animatemotion", "set"):
        check(banned not in names, f"{where}: <{banned}> is not allowed in the floor plan.")
    for e in root.iter():
        for key, value in e.attrib.items():
            name = local(key).lower()
            check(not name.startswith("on"), f"{where}: inline event handler {name} is not allowed.")
            if name == "href":
                check(value.startswith("#"), f"{where}: only internal fragment references are allowed: {value}")
    check("javascript:" not in lower and "@import" not in lower, f"{where}: no javascript: URLs or @import.")
    check(not re.search(r"url\(\s*['\"]?(?!#)", svg_text), f"{where}: url() may only reference internal fragments.")
    check(not re.search(r"https?://(?!www\.w3\.org/)", svg_text), f"{where}: no external URLs.")
    for token in OLD_BLUE_TOKENS + ("blue", "navy"):
        check(token not in lower, f"{where}: blue colour token {token}.")
    for colour in re.findall(r"#[0-9a-fA-F]{6}\b", svg_text):
        check(not is_blue(colour), f"{where}: blue colour {colour}.")


def main() -> int:
    parser = SiteParser()
    parser.feed(HTML)
    tree = TreeParser()
    tree.feed(HTML)
    doc = tree.root
    lower_html = HTML.lower()
    # Inline SVG roots legitimately carry the SVG namespace URI; that is not a network reference.
    html_no_ns = re.sub(r"\sxmlns(?::\w+)?=\"http://www\.w3\.org/[^\"]*\"", "", HTML)
    # The head describes the page to search engines: this site's own address, the two profiles and schema.org, nothing that loads.
    described = re.search(r'<script type="application/ld\+json">(.*?)</script>', HTML)
    graph = {n["@type"]: n for n in json.loads(described.group(1))["@graph"]}
    check(graph["Person"]["name"] == "Heather King Chingaya" and graph["ProfessionalService"]["address"]["addressLocality"] == "Dallas" and "Heather King Chingaya" in HTML.split("</title>")[0] and "Dallas" in HTML.split("</title>")[0], "Search engines read the owner's name, profession and city.")
    check(all(url.startswith(("https://kingchingaya.com/", "https://schema.org", "https://www.instagram.com/king_chingaya_design/", "https://substack.com/@heatherkingchingaya", "https://kingchingayadesign.substack.com/")) for url in re.findall(r'https?://[^"]+', described.group(1))), "The description names only the owner's own pages.")
    html_no_ns = html_no_ns.replace(described.group(0), "")
    html_no_ns = re.sub(r'<(?:link rel="canonical"|meta property="og:(?:url|image)")[^>]*https://kingchingaya\.com/[^>]*>', "", html_no_ns)
    for link in SOCIAL_LINKS:
        for page in (HTML, INQUIRY):
            check(page.count(f'<a href="{link}" target="_blank" rel="noopener">') == 1, f"The footer links to {link}.")
        html_no_ns = html_no_ns.replace(f'href="{link}"', "")

    # ---- Semantic structure and navigation ----
    for asset in ("app.js", "styles.css"):
        expected = asset + "?v=" + sha256(ROOT / asset).lower()[:12]
        check('"' + expected + '"' in HTML, f"Cache version must match current {asset}: {expected}")
    for asset in ("inquiry.js", "styles.css"):
        expected = asset + "?v=" + sha256(ROOT / asset).lower()[:12]
        check('"' + expected + '"' in INQUIRY, f"Inquiry page cache version must match current {asset}: {expected}")

    check('id="entrance"' not in HTML, "Approved 8 November layout opens directly, without the floor-plan entrance.")
    check(lower_html.count("<h1") == 1, "The page must have exactly one h1.")
    check(parser.headings and parser.headings[0] == 1, "The heading sequence must start at h1.")
    check(all(current - previous <= 1 for previous, current in zip(parser.headings, parser.headings[1:])), "Heading levels must not skip.")
    duplicates = sorted({i for i in parser.id_list if parser.id_list.count(i) > 1})
    check(not duplicates, f"Duplicate ids (including any inline SVG ids): {duplicates}")

    required_ids = {"main", "projects", "philosophy", "services", "about", "process", "inquiry", "site-footer", "kc-brand-title"}
    check(required_ids <= parser.ids, f"Missing required landmarks: {sorted(required_ids - parser.ids)}")
    for href in parser.links:
        check(bool(href), "Every link needs a destination.")
        check(href in SOCIAL_LINKS or not re.match(r"(?:https?:)?//", href), f"External destination is not cleared: {href}")
        if href.startswith("#"):
            check(href[1:] in parser.ids, f"Broken internal link: {href}")
        elif ":" not in href:
            check((ROOT / href.split("#", 1)[0]).is_file(), f"Relative link points to a missing file: {href}")
    for href in parser.links:
        if ":" in href:
            check(href == "mailto:heather@kingchingaya.com" or href in SOCIAL_LINKS, f"Only the supplied mailto and social pages may leave the page: {href}")

    nav = doc.find("nav")
    check(nav is not None and nav.attrs.get("aria-label") == "Primary navigation", "Primary navigation must remain labelled.")
    nav_links = nav.find_all("a")
    nav_hrefs = [a.attrs.get("href") for a in nav_links]
    check(nav_hrefs == ["#top", "#philosophy", "#projects", "#about", "#process", "#services", "start-a-project.html"], f"Primary navigation changed: {nav_hrefs}")
    nav_text = [" ".join(a.text().replace("↗", "").split()) for a in nav_links]
    check(nav_text == ["Home", "Philosophy", "Gallery", "About", "Working togetherProcess", "Services", "Get in touchContact"], f"Navigation labels changed (phones show Process and Contact): {nav_text}")
    check(re.search(r"<nav.*?</nav>", INQUIRY, re.S).group().replace("index.html#", "#") == re.search(r"<nav.*?</nav>", HTML, re.S).group(), "Both pages have the same menu.")
    check(all(re.search(r'<body [^>]*id="top"', page) or 'id="top"' not in page for page in (HTML, INQUIRY)), "Home goes to the page itself: the sticky header is never out of view, so a link to it goes nowhere.")
    about = re.search(r'<section class="about.*?</section>', HTML, re.S).group()
    check(about.count("<p>") == 2 and "My curiosity about people led me" in about and "our surroundings influence our wellbeing" in about, "About Heather is two paragraphs, with the owner's passage on curiosity and wellbeing.")

    sections = {n.attrs.get("id"): n for n in doc.find_all("section") if n.attrs.get("id")}
    service_titles = [s.text().strip() for s in sections["services"].find_all("span", "row-title")]
    check(service_titles == ["Room Refresh", "Renovations", "New Builds", "Commercial Interiors", "Decor + Styling", "Hourly Consultation"], f"Services changed: {service_titles}")
    process_titles = [s.text().strip() for s in sections["process"].find_all("span", "row-title")]
    check(process_titles == ["Listen", "Imagine", "Refine", "Create", "Live"], f"Process steps changed: {process_titles}")

    # ---- November copy: unnumbered plain-text headings; old taglines remain removed ----
    for section_id, expected in SECTION_TITLES:
        section = sections.get(section_id)
        check(section is not None, f"Missing section #{section_id}.")
        h2s = section.find_all("h2")
        check(len(h2s) == 1, f"#{section_id} must have exactly one heading (no extra poetic sub-heading): {len(h2s)}")
        h2 = h2s[0]
        check("section-title" in h2.classes, f"#{section_id} heading must use the large .section-title style.")
        check(all(isinstance(c, str) for c in h2.children), f"#{section_id} heading must be plain text, with no decorative span.")
        check(" ".join(h2.text().split()) == expected, f"#{section_id} heading must read {expected!r}: {h2.text()!r}")
        check(section.attrs.get("aria-labelledby") == h2.attrs.get("id"), f"#{section_id} must be labelled by its heading.")
        check(not section.find_all("h3") or section_id == "inquiry", f"#{section_id} must not carry sub-headings.")
        for node in section.iter():
            check(not any(re.search(r"(?:^|-)(?:number|index|count|numeral|kicker|tagline)(?:$|-)", c) for c in node.classes),
                  f"#{section_id}: separate numbering/tagline markup is removed: {sorted(node.classes)}")
            if node.children and all(isinstance(c, str) for c in node.children):
                check(not re.fullmatch(r"\s*[\(\[]?\d{1,2}[.)\]/]?\s*", node.text()), f"#{section_id}: number marker found: {node.text()!r}")
    check([sections[s].attrs.get("id") for s, _ in SECTION_TITLES] == [s for s, _ in SECTION_TITLES], "Section ids changed.")
    order = [HTML.index(f'id="{s}"') for s, _ in SECTION_TITLES]
    check(order == sorted(order), "Sections must stay in the order philosophy, gallery, about, process, services, inquiry.")
    for summary in doc.find_all("summary"):
        kids = [c for c in summary.children if isinstance(c, Node)]
        check([sorted(k.classes) for k in kids] == [["row-title"], ["plus"]], f"Accordion rows hold only the title and the plus icon (no number markers): {[sorted(k.classes) for k in kids]}")
        check(kids[0].text().strip() in process_titles + service_titles, f"Accordion title must match the approved copy: {kids[0].text()!r}")
    for phrase in REMOVED_COPY:
        check(phrase not in lower_html, f"Removed copy returned: {phrase!r}")
    title_rule = css_rule(".section-title")
    size = re.search(r"font-size:clamp\((\d+)px,([\d.]+)vw,(\d+)px\)", title_rule)
    h2_size = re.search(r"h2\{font-size:clamp\((\d+)px,([\d.]+)vw,(\d+)px\)", CSS)
    check(size is not None and h2_size is not None, "Section titles and h2 need clamp() font sizes.")
    check(int(size.group(1)) > int(h2_size.group(1)) and int(size.group(3)) > int(h2_size.group(3)),
          f"Section titles must be larger than the former h2 size: {size.group(0)} vs {h2_size.group(0)}")

    # ---- Images: alternatives and files ----
    for image in parser.images:
        if image.get("id") == "viewer-image":
            continue  # Populated from the selected accessible gallery image.
        check(bool(image.get("alt", "").strip()) or (image.get("aria-hidden") == "true" and "alt" in image), f"Missing image alternative text: {image.get('src')}")
        source = ROOT / image["src"]
        check(source.is_file(), f"Missing image asset: {source}")
    inquiry_images = SiteParser()
    inquiry_images.feed(INQUIRY)
    web_images = json.loads((ROOT / "assets/web/manifest.json").read_text(encoding="utf-8"))["images"]
    web_copies = {f["file"] for record in web_images.values() for f in record["files"]}
    for image in parser.images + inquiry_images.images:
        if image.get("id") == "viewer-image":
            continue
        check(image["src"] in web_copies or image["src"] == "assets/brief/architectural-model.webp", f"Pages show the lightweight copies, never a multi-megabyte master: {image['src']}")
        if Image is not None:
            with Image.open(ROOT / image["src"]) as opened:
                check((image.get("width"), image.get("height")) == tuple(str(v) for v in opened.size), f"Declared size {(image.get('width'), image.get('height'))} differs from file {opened.size}: {image['src']}")
    result = subprocess.run([sys.executable, str(ROOT / "scripts/pack_web_images.py"), "--check"], cwd=ROOT, capture_output=True, text=True, timeout=180)
    check(result.returncode == 0, f"pack_web_images.py --check failed (web copies stale or unfaithful?): {(result.stdout + result.stderr).strip()[-600:]}")
    web_bytes = sum((ROOT / name).stat().st_size for name in web_copies)
    check(web_bytes <= 4_000_000, f"All web images together stay below 4 MB: {web_bytes}")
    check(all((ROOT / "assets/fonts" / f"lato-{w}.woff2").is_file() for w in ("regular", "bold")) and "lato-regular.ttf" not in HTML + INQUIRY + CSS and "lato-bold.ttf" not in CSS, "Lato is served compressed (WOFF2).")

    # ---- Intro / Hero section: architectural-model.webp with Blender-rendered scanned walkers and simplified caption ----
    no_pref_ctx = "@media (prefers-reduced-motion: no-preference)"

    def attr(node: Node, name: str) -> str:
        # html.parser lower-cases every attribute name, SVG camelCase included (viewBox -> viewbox, preserveAspectRatio
        # -> preserveaspectratio). Browsers tokenise the same way and only restore the SVG casing afterwards, so the
        # lower-cased key is the correct one to read; a camelCase lookup can never match and would fail silently.
        return node.attrs.get(name.lower(), "")
    hero_fig = doc.find("figure", "hero-model")
    check(hero_fig is not None, "Hero model figure is present.")
    hero_img = hero_fig.find("img")
    check(hero_img is not None and hero_img.attrs.get("src") == "assets/brief/architectural-model.webp", "Hero uses architectural-model.webp.")
    hero_cap = hero_fig.find("figcaption")
    check(hero_cap is None, "Approved hero captions are removed.")
    check("Architecture in miniature" not in HTML and "Architectural model" not in HTML, "Removed model labels must stay absent.")
    check(len(sections["about"].find("div", "body-copy").find_all("p")) == 2, "About Heather must have two paragraphs.")
    check("Hourly Consultation" in HTML, "Hourly Consultation stays listed.")
    check(doc.find("header").find("span", "header-location") is None, "No location label in the top header.")
    check((hero_img.attrs.get("width"), hero_img.attrs.get("height")) == ("1800", "1092"), "Hero image declares the raster's 1800x1092 size.")
    stage = hero_fig.find("div", "hero-image-stage")
    check(stage is not None and hero_img in list(stage.iter()), "The hero image sits in .hero-image-stage.")
    for legacy in ("hero-walkers", "walker-active", "walker-group", "walker-frames", "walker-cross", "walker-stride"):
        check(legacy not in HTML and legacy not in CSS and legacy not in JS, f"The hand-written hero walker overlay is replaced by the generated scene overlays (all nine scenes + hero): {legacy}")

    # ---- Scene people (user request, 3 October 2026): animated real scanned people in EVERY scene ----
    # Shared contract (research-people/all-scenes-contract.txt): assets/people/scenes.json lists the nine studies with,
    # per actor, a Blender-rendered RGBA strip under assets/people/scenes/ plus its measured metadata. The render workflow
    # owns the manifest and the strips; scripts/build_scene_overlays.py (owned here) turns them into one static,
    # decorative inline <svg class="scene-overlay"> per gallery study and one for the hero (study-1), and this gate
    # verifies the manifest, every strip, the generated markup, the CSS/JS runtime wiring and the generator's --check.
    people_dir = ROOT / "assets/people"
    scenes_path = people_dir / "scenes.json"
    scene_generator = ROOT / "scripts" / "build_scene_overlays.py"
    render_hint = "render the scene strips first (render workflow), then run: python3 scripts/build_scene_overlays.py --write"
    check(scenes_path.is_file(), f"assets/people/scenes.json is missing; {render_hint}")
    scenes_manifest = json.loads(scenes_path.read_text(encoding="utf-8"))
    check(scenes_manifest.get("version") == 1 and scenes_manifest.get("duration") == 8.8, f"scenes.json must be contract version 1 with duration 8.8: {scenes_manifest.get('version')} / {scenes_manifest.get('duration')}")
    scene_seconds = float(scenes_manifest["duration"])
    scenes = scenes_manifest.get("scenes")
    check(isinstance(scenes, list) and [s.get("id") for s in scenes] == [f"study-{i}" for i in range(1, 10)], "scenes.json must list study-1 .. study-9 in order.")
    check([s.get("source") for s in scenes] == LEGACY_GALLERY, f"Scene sources must be the nine gallery originals in order: {[s.get('source') for s in scenes]}")
    base_hashes = baseline_hashes()
    for scene in scenes:
        name = Path(scene["source"]).name
        expected_sha = base_hashes.get(scene["source"]) or FEEDBACK_2_MANIFEST["assets"][name]["sha256"]
        check(str(scene.get("source_sha256")).lower() == expected_sha.lower() == sha256(ROOT / scene["source"]).lower(),
              f"{scene['id']}: source_sha256 must equal the unchanged original's hash ({name}); the photos are never edited, people are overlaid.")
        check(isinstance(scene.get("description"), str) and len(scene["description"].split()) >= 3, f"{scene['id']}: description must say what the people do.")
        check(isinstance(scene.get("actors"), list) and scene["actors"], f"{scene['id']}: every scene has at least one actor.")
    provenance_path = people_dir / "provenance.json"
    provenance = json.loads(provenance_path.read_text(encoding="utf-8")) if provenance_path.is_file() else {}
    for file, record in provenance.get("outputs", {}).items():  # legacy hero strips, if still recorded, must be real and current
        check((people_dir / file).is_file() and sha256(people_dir / file).lower() == str(record.get("sha256")).lower(), f"provenance.json records a strip that is missing or changed: {file}")
    check(all(p.suffix.lower() in {".png", ".json"} for p in people_dir.rglob("*") if p.is_file()), "Only rendered PNG sprites and JSON records may live in assets/people; raw model data stays in research-people.")

    def check_strip(actor: dict, scene_id: str) -> dict:
        """Every strip is a genuine Blender render of the named scan: measured per profile, never assumed from another strip."""
        rel = actor.get("strip", "")
        strip = ROOT / rel
        meta_path = strip.with_suffix(".json")
        check(rel.startswith("assets/people/scenes/") and rel.endswith(".png") and "/" not in rel[len("assets/people/scenes/"):] and actor.get("metadata") == rel[:-4] + ".json",
              f"{scene_id}/{actor.get('id')}: strip must be assets/people/scenes/<name>.png with metadata <name>.json: {rel} / {actor.get('metadata')}")
        check(strip.is_file() and meta_path.is_file(), f"{rel} or its metadata is missing; {render_hint}")
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        file = strip.name
        check(meta.get("file") == file and meta.get("person") == actor.get("person") in ("Nathan", "Carla"), f"{meta_path.name} must describe {file} for {actor.get('person')}: {meta.get('file')} / {meta.get('person')}")
        fw, fh, n = meta["frame_width"], meta["frame_height"], meta["frame_count"]
        expected_n = 160 if scene_id == "study-1" else 96
        check(n == expected_n, f"{file}: {scene_id} strips hold exactly {expected_n} frames (hero walk/sit 160, interior motion 96): {n}")
        check(fw >= 128 and fh >= 192 and meta["strip_width"] == fw * n and meta["strip_height"] == fh, f"{file}: metadata must describe one horizontal strip of {n} frames: {fw}x{fh}, {meta['strip_width']}x{meta['strip_height']}")
        check(png_ihdr_size(strip) == (fw * n, fh), f"{file}: strip PNG header must be {fw * n}x{fh}: {png_ihdr_size(strip)}")
        check(sha256(strip).lower() == str(meta.get("sha256")).lower(), f"{file}: the strip's SHA-256 must match its metadata (re-run the render/pack step after any change).")
        facts = json.dumps(meta).lower()
        check("blender" in facts and "renderpeople" in facts, f"{file}: metadata must record its provenance: the Blender render and the licensed Renderpeople scan.")
        body = meta["body"]
        check(2 <= body["top"] < body["bottom"] <= fh - 3 and 2 <= body["left"] < body["right"] <= fw - 3, f"{file}: the union body box must sit inside the frame with a margin (no clipped head or feet): {body}")
        check(meta["visible_body_height"] == body["bottom"] - body["top"] + 1 and abs(meta["foot_anchor"] - (body["bottom"] + 1)) <= 1, f"{file}: visible_body_height/foot_anchor must derive from the body box: {meta['visible_body_height']} {meta['foot_anchor']} {body}")
        check(0.5 * fh <= meta["visible_body_height"] <= 0.95 * fh, f"{file}: the figure should fill most of the frame height: {meta['visible_body_height']} of {fh}")
        check(len(meta["frames"]) == n and all(2 <= f["top"] < f["bottom"] <= fh - 3 and 2 <= f["left"] < f["right"] <= fw - 3 for f in meta["frames"]), f"{file}: every frame's body box must stay inside the frame with a margin.")
        check(all(f["bottom"] - f["top"] + 1 >= 0.6 * meta["visible_body_height"] for f in meta["frames"]), f"{file}: no frame collapses or cuts the body (first and last frames are both safe rest poses).")
        if "seat_anchor" in meta:
            check(isinstance(meta["seat_anchor"], list) and len(meta["seat_anchor"]) == 2 and 0 <= meta["seat_anchor"][0] <= fw and 0 <= meta["seat_anchor"][1] <= fh, f"{file}: seat_anchor must be [x,y] inside the frame: {meta['seat_anchor']}")
        if Image is not None:
            with Image.open(strip) as im:
                check(im.mode == "RGBA" and im.size == (fw * n, fh), f"{file}: the strip must be an RGBA PNG of {fw * n}x{fh}: {im.mode} {im.size}")
                check(im.getchannel("A").getextrema() == (0, 255), f"{file}: the strip needs a fully transparent background and fully opaque body pixels.")
                frames = [im.crop((i * fw, 0, (i + 1) * fw, fh)) for i in range(n)]
                boxes = [f.getchannel("A").point(lambda a: 255 if a > 25 else 0).getbbox() for f in frames]
                check(all(boxes), f"{file}: every frame of the strip must contain a figure.")
                for i, (box, rec) in enumerate(zip(boxes, meta["frames"])):
                    check(box[0] >= 2 and box[1] >= 2 and box[2] <= fw - 2 and box[3] <= fh - 2, f"{file} frame {i}: the figure touches the frame edge (clipped head, hand or foot): {box}")
                    check(max(abs(box[0] - rec["left"]), abs(box[1] - rec["top"]), abs(box[2] - 1 - rec["right"]), abs(box[3] - 1 - rec["bottom"])) <= 1, f"{file} frame {i}: metadata box {rec} differs from the actual alpha box {box}")
                distinct_count = len({f.tobytes() for f in frames})
                check(distinct_count >= min(80, math.ceil(0.8 * n)), f"{file}: at least 80 distinct frames (or 80% for shorter strips) required ({distinct_count}/{n}): real motion allowing natural stride cycles and neutral pauses, not a repeated still.")
                centres, feet, widths = [(b[0] + b[2]) / 2 for b in boxes], [b[3] for b in boxes], [b[2] - b[0] for b in boxes]
                check(max(centres) - min(centres) <= 0.25 * fw and max(feet) - min(feet) <= (0.18 if scene_id == "study-1" else 0.1) * fh, f"{file}: motion remains in place; hero permits projected foot advance when knees bend into the seat (travel is applied by the overlay path): centres {centres[:4]}.. feet {feet[:4]}..")
                if any(actor["travel"]):
                    check(max(widths) - min(widths) >= 0.08 * fw, f"{file}: a travelling actor's stride must open and close (limb spread varies): {widths}")
                saturation = [ImageStat.Stat(f.convert("RGB").convert("HSV").getchannel("S"), f.getchannel("A").point(lambda a: 255 if a > 128 else 0)).mean[0] for f in frames]
                check(max(saturation) <= 140, f"{file}: opaque pixels must be the textured, muted figure (a magenta missing-texture render would be fully saturated): {saturation[:4]}")
        return meta

    # Generated overlays: one per gallery study inside its link (meet, image at natural aspect) and one hero copy of
    # study-1 (slice, matching object-fit: cover). Every actor is placed from ITS OWN metadata (scale = body_height /
    # visible_body_height, feet or seat anchor), carries its own frame count and travel as custom properties, has a
    # shadow under its foot anchor and, optionally, a stationary evenodd clip (visible_path) OUTSIDE the moving group.
    gallery_links = [a for a in doc.find_all("a") if "data-lightbox" in a.attrs]
    check(len(gallery_links) == len(EXPECTED_GALLERY), f"Nine gallery links are expected before the scene checks: {len(gallery_links)}")
    scene_marker = lambda instance, sid, kind: f"<!-- SCENE:{instance}:{sid}:{kind} -->"
    strip_metas: dict[str, dict] = {}
    persons_seen: set[str] = set()
    actor_counts: dict[str, int] = {}
    css_num = lambda value: float(re.fullmatch(r"(-?[\d.]+)(?:px|s)?", value).group(1))

    def style_vars(node: Node) -> dict[str, str]:
        return dict(re.findall(r"--([\w-]+):([^;]+)", node.attrs.get("style", "")))

    def check_overlay(overlay: Node, scene: dict, instance: str) -> list[dict]:
        sid, W, H = scene["id"], scene["width"], scene["height"]
        where = f"{instance}/{sid}"
        check(overlay.attrs.get("data-scene") == sid and overlay.attrs.get("aria-hidden") == "true" and overlay.attrs.get("focusable") == "false",
              f"{where}: the overlay is decorative (aria-hidden, not focusable) and names its scene: {overlay.attrs}")
        check(attr(overlay, "viewBox").split() == ["0", "0", str(W), str(H)], f"{where}: the overlay viewBox is the source image's {W}x{H} pixel space: {attr(overlay, 'viewBox')}")
        check(attr(overlay, "preserveAspectRatio") == "xMidYMid slice",
              f"{where}: hero and equal-size gallery previews use xMidYMid slice (cover): {attr(overlay, 'preserveAspectRatio')}")
        actors = [g for g in overlay.find_all("g", "scene-actor")]
        check(len(actors) == len(scene["actors"]), f"{where}: the overlay must hold exactly the manifest's {len(scene['actors'])} actors: {len(actors)}")
        clip_ids = {c.attrs.get("id") for c in overlay.find_all("clippath")}
        check(all(cid and cid.startswith(f"{instance}-{sid}-") for cid in clip_ids), f"{where}: every clipPath id carries the instance/scene prefix so copies never collide: {sorted(clip_ids)}")
        placed = []
        for g, spec in zip(actors, scene["actors"]):
            aid = spec["id"]
            awhere = f"{where}/{aid}"
            meta = strip_metas.setdefault(spec["strip"], check_strip(spec, sid))
            fw, fh, n = meta["frame_width"], meta["frame_height"], meta["frame_count"]
            check(g.attrs.get("data-actor") == aid and g.attrs.get("data-person") == spec["person"] == meta["person"], f"{awhere}: actor group names its actor and person: {g.attrs}")
            v = style_vars(g)
            check(set(v) >= {"frames", "rest", "tx", "ty", "scene-seconds", "move-seconds"}, f"{awhere}: actor group must carry --frames/--rest/--tx/--ty/--scene-seconds/--move-seconds: {v}")
            check(int(v["frames"]) == n and css_num(v["rest"]) == -(n - 1) * fw, f"{awhere}: --frames/--rest must come from this strip's metadata ({n} frames of {fw}px): {v}")
            check(abs(css_num(v["tx"]) - spec["travel"][0]) <= 0.01 and abs(css_num(v["ty"]) - spec["travel"][1]) <= 0.01, f"{awhere}: --tx/--ty must equal the manifest travel {spec['travel']}: {v}")
            check(abs(css_num(v["scene-seconds"]) - spec["duration"]) <= 0.01 and abs(css_num(v["move-seconds"]) - spec["duration"] * spec["move_until"]) <= 0.01 and 0 < spec["move_until"] <= 1,
                  f"{awhere}: duration and travel follow the actor's activity timing: {v}")
            check(abs(css_num(v["scene-delay"])-spec["delay"]) <= .01 and css_num(v["scene-seconds"])+css_num(v["scene-delay"]) <= 8.801 and css_num(v["move-seconds"]) <= css_num(v["scene-seconds"]), f"{awhere}: delay plus take finishes within 8.8s: {v}")
            check(("filter:grayscale(1)" in g.attrs.get("style", "")) == (spec["filter"] == "grayscale(1)") and ("opacity" in g.attrs) == (spec["opacity"] != 1), f"{awhere}: filter/opacity follow the manifest: {g.attrs}")
            move = g.find("g", "actor-move")
            sprite = g.find("svg", "actor-sprite")
            frames = g.find("g", "actor-frames")
            images = g.find_all("image", "actor-strip")
            check(move is not None and sprite is not None and frames is not None and images and move in list(g.iter()) and sprite in list(move.iter()) and frames in list(sprite.iter()) and all(i in list(frames.iter()) for i in images),
                  f"{awhere}: actor = g.scene-actor > g.actor-move > svg.actor-sprite > g.actor-frames > image.actor-strip")
            check(attr(sprite, "viewBox").split() == ["0", "0", str(fw), str(fh)], f"{awhere}: the sprite viewport shows exactly one {fw}x{fh} frame: {sprite.attrs}")
            x, y, wd, ht = (float(attr(sprite, k)) for k in ("x", "y", "width", "height"))
            s = spec["body_height"] / meta["visible_body_height"]
            check(abs(wd - fw * s) <= 0.02 and abs(ht - fh * s) <= 0.02, f"{awhere}: viewport size = frame x (body_height / visible_body_height): {wd}x{ht} vs {fw * s:.2f}x{fh * s:.2f}")
            ax, ay = (fw / 2, meta["foot_anchor"]) if spec["anchor"] == "feet" else tuple(meta["seat_anchor"])
            check(abs(x - (spec["position"][0] - ax * s)) <= 0.02 and abs(y - (spec["position"][1] - ay * s)) <= 0.02,
                  f"{awhere}: the {spec['anchor']} anchor must sit at position {spec['position']}: viewport at ({x},{y}), expected ({spec['position'][0] - ax * s:.2f},{spec['position'][1] - ay * s:.2f})")
            check(frames.attrs.get("data-strip") == spec["strip"], f"{awhere}: the frames name the rendered strip they were cut from: {frames.attrs}")
            segments = web_images[spec["strip"]]["files"]
            check([(attr(i, "href") or attr(i, "data-segment"), attr(i, "x"), attr(i, "y"), attr(i, "width"), attr(i, "height")) for i in images]
                  == [(f["file"], str(f["x"]), "0", str(f["width"]), str(f["height"])) for f in segments], f"{awhere}: the images are the strip's own web segments in order")
            check([f["x"] for f in segments] == [sum(p["width"] for p in segments[:k]) for k in range(len(segments))] and sum(f["width"] for f in segments) == fw * n
                  and all(f["width"] % fw == 0 and f["width"] <= 4096 and f["height"] == fh for f in segments), f"{awhere}: whole-frame segments tile the {fw * n}px strip without gaps, none wider than 4096px")
            check(["href" in i.attrs for i in images] == [False] * (len(images) - 1) + [True], f"{awhere}: only the last segment (the rest pose) loads with the page; the others wait in data-segment")
            body = meta["body"]
            box = (x + body["left"] * s, y + body["top"] * s, x + (body["right"] + 1) * s, y + (body["bottom"] + 1) * s)
            end = (box[0] + spec["travel"][0], box[1] + spec["travel"][1], box[2] + spec["travel"][0], box[3] + spec["travel"][1])
            check(0 <= end[0] and end[2] <= W and 0 <= end[1] and end[3] <= H, f"{awhere}: the body must finish inside the {W}x{H} image: {tuple(round(c) for c in end)}")
            check(min(box[2], W) - max(box[0], 0) > 0 and min(box[3], H) - max(box[1], 0) > 0, f"{awhere}: the body must start on the image: {tuple(round(c) for c in box)}")
            check(0.04 * H <= spec["body_height"] <= 0.9 * H, f"{awhere}: body_height {spec['body_height']} is implausible for a {W}x{H} image")
            shadow = g.find("ellipse", "actor-shadow")
            if spec["shadow"] is None:
                check(shadow is None, f"{awhere}: no shadow was requested")
            else:
                check(shadow is not None and shadow in list(move.iter()), f"{awhere}: the shadow moves with the actor (inside .actor-move)")
                cx, cy = float(attr(shadow, "cx")), float(attr(shadow, "cy"))
                fill = re.fullmatch(r"rgba\(30,42,28,([\d.]+)\)", attr(shadow, "fill"))
                check(abs(cx - (x + meta.get("ground_anchor", [fw / 2, meta["foot_anchor"]])[0] * s)) <= 0.02 and abs(cy - (y + meta.get("ground_anchor", [fw / 2, meta["foot_anchor"]])[1] * s)) <= 0.02 and abs(float(attr(shadow, "rx")) - spec["shadow"]["rx"]) <= 0.01
                      and abs(float(attr(shadow, "ry")) - spec["shadow"]["ry"]) <= 0.01 and fill is not None and abs(float(fill.group(1)) - spec["shadow"]["opacity"]) <= 0.01
                      and (rot := re.match(r"rotate\((-?[\d.]+) ", attr(shadow, "transform"))) is not None and abs(float(rot.group(1)) - spec["shadow"]["rotate"]) <= 0.01,
                      f"{awhere}: the shadow ellipse sits under the foot anchor with the manifest's rx/ry/opacity/rotate: {shadow.attrs}")
            clip = g.attrs.get("clip-path", "")
            if spec["visible_path"] is None:
                check(not clip, f"{awhere}: no visible_path, so no clip")
            else:
                cid = f"{instance}-{sid}-{aid}-visible"
                clip_node = next((c for c in overlay.find_all("clippath") if c.attrs.get("id") == cid), None)
                path = clip_node.find("path") if clip_node is not None else None
                check(clip == f"url(#{cid})" and path is not None and path.attrs.get("clip-rule") == "evenodd" and " ".join(path.attrs.get("d", "").split()) == " ".join(spec["visible_path"].split())
                      and attr(clip_node, "clipPathUnits") == "userSpaceOnUse",
                      f"{awhere}: visible_path becomes an evenodd clipPath in source coordinates, referenced as {cid}: {clip} / {clip_node.attrs if clip_node else None}")
                check("clip-path" not in move.attrs and "clip-path" not in sprite.attrs, f"{awhere}: the clip stays outside the moving group so foreground occluders remain stationary")
            persons_seen.add(spec["person"])
            placed.append({"id": aid, "person": spec["person"], "strip": spec["strip"], "n": n, "box": box, "end": end, "attrs": {k: re.sub(r"^url\(#(?:hero|gallery)-", "url(#", val) for k, val in g.attrs.items()}})
        return placed

    check(all(not a.find_all("svg", "scene-overlay") for a in gallery_links), "All ten gallery interiors, including Noel, have no people overlays")
    hero_overlays = stage.find_all("svg", "scene-overlay")
    check(len(hero_overlays) == 1 and hero_overlays[0].attrs.get("data-scene") == "study-1", f"The hero shows the study-1 scene configuration: {[o.attrs.get('data-scene') for o in hero_overlays]}")
    check(HTML.count(scene_marker("hero", "study-1", "START")) == 1 and HTML.count(scene_marker("hero", "study-1", "END")) == 1, "Exactly one managed SCENE:hero block.")
    hero_actors = check_overlay(hero_overlays[0], scenes[0], "hero")
    actor_counts["hero"] = len(hero_actors)
    check(persons_seen == {"Nathan", "Carla"}, "The hero retains both scanned people")
    check("Renderpeople" in HTML and "Blender" in HTML and "Nathan" in HTML and "Carla" in HTML, "The generated markup states that the people are Blender renders of licensed Renderpeople scans (Nathan and Carla).")
    # Hero: walk INTO the backyard (travel during the first half, move_until 0.5), then stop, turn and chat for the rest.
    hero_specs = scenes[0]["actors"]
    check(len(hero_specs) == 2 and {a["person"] for a in hero_specs} == {"Nathan", "Carla"}, f"The hero scene shows Nathan and Carla together: {[a['person'] for a in hero_specs]}")
    for spec in hero_specs:
        check(math.hypot(*spec["travel"]) >= 40 and spec["move_until"] == 0.5, f"study-1/{spec['id']}: arrives by walking (travel >= 40 source px) during exactly the first half: {spec['travel']} / {spec['move_until']}")
        check(re.search(r"chat|talk|convers|turn", spec["motion_note"], re.I) is not None, f"study-1/{spec['id']}: motion_note must describe the stop/turn/chat: {spec['motion_note']!r}")
        meta = strip_metas[spec["strip"]]
        check(meta["frame_count"] == 160, f"study-1/{spec['id']}: 160-frame walk/turn/sit strip: {meta['frame_count']}")
        contact = meta.get("contact_validation", {})
        check(contact.get("max_planted_ankle_error_m", 1) < .003, f"{spec['id']}: planted ankle stays within 3mm of ground-contact target")
        check(contact.get("max_planted_foot_matrix_difference", 1) < .001, f"{spec['id']}: planted shoe orientation stays fixed")
        soles = {row["frame"]: row["soles"] for row in contact.get("sole_checks", [])}
        check(all(f in soles for f in range(80,107)), f"{spec['id']}: every turning frame has evaluated shoe-contact evidence")
        check(all(abs(min(soles[f].values())) < .005 for f in range(80,107) if f in soles), f"{spec['id']}: at least one shoe supports every turning frame within 5mm")
        check(all(f in soles and all(abs(z) < .005 for z in soles[f].values()) for f in [106,118,130,142,160]), f"{spec['id']}: both shoe soles remain grounded during lowering and seated hold")
        half = meta["frames"][80:]
        check(len({json.dumps(f) for f in half}) >= 2, f"study-1/{spec['id']}: the chat half still moves (frame boxes differ after the stop)")
    check(len({a["strip"] for a in hero_specs}) == 2 and len({strip_metas[a["strip"]]["sha256"] for a in hero_specs}) == 2, "The two hero people are two different renders, never one strip under two names.")
    for a, b in zip(hero_actors, hero_actors[1:]):
        check(a["end"][2] <= b["end"][0] or b["end"][2] <= a["end"][0] or abs(a["end"][3] - b["end"][3]) > 8, f"Hero people must not end up on top of each other: {a['end']} / {b['end']}")

    # Managed block safety (the same rules as the plan SVG, plus local strip hrefs only) and generator determinism.
    for instance, sid in [("hero", "study-1")]:
        a, b = HTML.index(scene_marker(instance, sid, "START")), HTML.index(scene_marker(instance, sid, "END"))
        block = HTML[a:b]
        svg_text = block[block.index("<svg"):]
        try:
            root_el = ET.fromstring(svg_text)
        except ET.ParseError as exc:
            raise AssertionError(f"{instance}/{sid}: the overlay must be well-formed generator output: {exc}")
        names = {local(e.tag).lower() for e in root_el.iter()}
        for banned in ("script", "foreignobject", "iframe", "a", "animate", "animatetransform", "animatemotion", "set", "style", "use"):
            check(banned not in names, f"{instance}/{sid}: <{banned}> is not allowed in a scene overlay.")
        for e in root_el.iter():
            for key, value in e.attrib.items():
                name = local(key).lower()
                check(not name.startswith("on"), f"{instance}/{sid}: inline event handler {name} is not allowed.")
                if name in ("href", "data-segment"):
                    check(value.startswith("assets/web/scenes/") and value.endswith(".webp") and (ROOT / value).is_file(), f"{instance}/{sid}: only local rendered strips may be referenced: {value}")
                if name == "clip-path":
                    ref = re.fullmatch(r"url\(#([\w-]+)\)", value)
                    check(ref is not None and any(x.get("id") == ref.group(1) for x in root_el.iter()), f"{instance}/{sid}: clip-path must reference a clipPath defined in the same overlay: {value}")
        check("javascript:" not in svg_text.lower() and not re.search(r"https?://(?!www\.w3\.org/)", svg_text) and "<a " not in block, f"{instance}/{sid}: no scripts, external URLs or links in the overlay.")
    check(scene_generator.is_file(), "Missing scripts/build_scene_overlays.py.")
    result = subprocess.run([sys.executable, str(scene_generator), "--check"], cwd=ROOT, capture_output=True, text=True, timeout=180)
    check(result.returncode == 0, f"build_scene_overlays.py --check failed (index.html stale or manifest/strips invalid?): {(result.stdout + result.stderr).strip()[-600:]}")
    spec_mod = importlib.util.spec_from_file_location("build_scene_overlays", scene_generator)
    gen = importlib.util.module_from_spec(spec_mod)
    spec_mod.loader.exec_module(gen)
    try:
        gen_manifest, gen_metas = gen.load_manifest()
    except gen.SceneError as exc:
        raise AssertionError(f"Generator rejects the manifest: {exc}")
    check(gen.render_blocks(gen_manifest, gen_metas) == gen.render_blocks(gen_manifest, gen_metas), "The generator is deterministic (two renders are byte-identical).")
    check(gen.apply_all(HTML, gen.render_blocks(gen_manifest, gen_metas)) == HTML, "Re-applying the generated blocks to index.html changes nothing (idempotent, byte-identical).")

    # Runtime wiring: finite single sequence inside the motion opt-in, gated on .motion-ready and the observer class; the
    # base (no JS / reduced motion) transforms rest on the last frame at the end position; nothing is ever hidden.
    blocks = css_blocks()
    scene_motion = [(ctx, head, d) for ctx, head, d in blocks if re.search(r"\.actor-(?:move|frames)\b", head) and re.search(r"(?:^|;)animation:", d)]
    check(scene_motion and all(ctx == no_pref_ctx and ".motion-ready" in head and ".scene-active" in head for ctx, head, _ in scene_motion),
          f"Scene animations live only in the motion opt-in and need .motion-ready and .scene-active: {[(c, h) for c, h, _ in scene_motion]}")
    frames_rule = next((d for _, head, d in scene_motion if ".actor-frames" in head), "")
    frames_anim = re.search(r"animation:scene-frames var\(--scene-seconds,([\d.]+)s\) steps\(var\(--frames,\d+\),jump-none\) both", frames_rule)
    check(frames_anim is not None and abs(float(frames_anim.group(1)) - scene_seconds) < 0.01, f"Frames advance once over the scene duration with steps(frames, jump-none), first to last frame, never a blank column: {frames_rule}")
    move_rule = next((d for _, head, d in scene_motion if ".actor-move" in head), "")
    move_anim = re.search(r"animation:scene-travel var\(--move-seconds,([\d.]+)s\) [^;]* both", move_rule)
    check(move_anim is not None and abs(float(move_anim.group(1)) - scene_seconds * 0.5) < 0.01, f"The travel runs once over move_until x duration and then holds (fill both): {move_rule}")
    kf = {head: d for ctx, head, d in blocks if ctx.endswith("@keyframes scene-travel")}
    check(kf.get("from") == "transform:translate(0,0)" and kf.get("to") == "transform:translate(var(--tx,0px),var(--ty,0px))", f"scene-travel moves from the start position to position + travel without fading: {kf}")
    kf = {head: d for ctx, head, d in blocks if ctx.endswith("@keyframes scene-frames")}
    check(kf.get("from") == "transform:translateX(0)" and kf.get("to") == "transform:translateX(var(--rest,0px))", f"scene-frames shifts the strip from frame 0 to the last frame: {kf}")
    check("transform:translate(var(--tx,0px),var(--ty,0px))" in css_rule(".actor-move") and "transform:translateX(var(--rest,0px))" in css_rule(".actor-frames"),
          "Without JS or with reduced motion the actors rest on their LAST frame at their END position (base transforms).")
    overlay_rule = css_rule(".scene-overlay")
    check("position:absolute" in overlay_rule and "inset:0" in overlay_rule and "pointer-events:none" in overlay_rule, f"The overlay covers its image box and never intercepts input: {overlay_rule}")
    check(any(ctx == no_pref_ctx and head == ".motion-ready .scene-loaded:not(.scene-active) .actor-move" and d == "transform:none" for ctx, head, d in blocks)
          and any(ctx == no_pref_ctx and head == ".motion-ready .scene-loaded:not(.scene-active) .actor-frames" and d == "transform:none" for ctx, head, d in blocks),
          "While motion is live but not yet triggered the actors wait on their first frame at the start position (no jump when the sequence begins).")
    check(not any(re.search(r"scene-|actor-", head) and re.search(r"opacity:0(?![.\d])|visibility:hidden|display:none", d) for _, head, d in blocks), "Scene people are never hidden by CSS.")
    zoom_heads = [head for _, head, d in blocks if re.search(r"\.study-image:hover (?:img|\.scene-overlay)\b", head) and "transform:scale" in d]
    check(all({".study-image:hover img", ".study-image:hover .scene-overlay"} <= {p.strip() for p in head.split(",")} for head in zoom_heads),
          f"The gallery hover zoom scales the photo and its people overlay together, never the photo alone: {zoom_heads}")
    check("position:relative" in css_rule(".viewer-stage"), "The lightbox stage positions the cloned overlay over #viewer-image.")
    check(any(head == ".document-hidden *" and "animation-play-state:paused!important" in d for _, head, d in blocks) and "visibilitychange" in JS and "'document-hidden'" in JS,
          "A hidden page pauses every running animation in place (app.js toggles .document-hidden on visibilitychange).")
    check("IntersectionObserver" in JS and "'.hero-image-stage .scene-overlay, .study-image .scene-overlay'" in JS and "classList.toggle('scene-paused', !isIntersecting)" in JS and "sceneObserver.unobserve" not in JS
          and JS.count("classList.add('scene-active')") == 1 and JS.count("startScene(") == 3 and "if (isIntersecting && inPlace(...target.querySelectorAll('.actor-sprite'))) startScene(target);" in JS and "startScene(copy);" in JS and "scene-active" not in HTML,
          "Every displayed overlay (hero and model study) starts and loops when app.js finds its people properly on screen (no entry-time or timer trigger); the lightbox clone is the only other start.")
    check("const canPlay = () => !reduced.matches && !navigator.connection?.saveData;" in JS and "if (canPlay()) loadScene(overlay)" in JS and "if (canPlay()) loadScene(overlay).catch" in JS and "if (isIntersecting) prepareScene(target);" in JS and "window.addEventListener('load', () => overlays.forEach(prepareScene)" in JS and "rootMargin: '100% 0px'" in JS,
          "Animation frames load only after the page or when the scene is near, and never under reduced motion or data saving.")
    check("if (!loaded && onScreen(overlay)) await fade(overlay, 1, 0);" in JS and JS.count("classList.add('scene-loaded')") == 1, "Seated people fade, never jump, to the start of their walk.")
    check("copy.classList.remove('scene-active', 'scene-paused')" in JS and "animation-delay:var(--scene-delay,0s)" in CSS,
          "Viewer clones clear offscreen pause state; both frame and travel animations use actor delay.")
    check("cloneNode(true)" in JS and "clearViewerScene()" in JS and "viewerStage.append(copy)" in JS and "`viewer-${" in JS and "dialog.addEventListener('close', () => { clearViewerScene();" in JS,
          "The lightbox clones the trusted generated overlay, re-prefixes its ids, replays it, and removes it on close.")
    check("innerHTML" not in JS + INQUIRY_JS, "Nothing is written as markup; scene overlays are DOM clones.")
    viewer_stage = next((n for n in doc.find_all("div", "viewer-stage")), None)
    check(viewer_stage is not None and any(n.attrs.get("id") == "viewer-image" for n in viewer_stage.iter()) and not viewer_stage.find_all("svg"),
          "#viewer-image sits in .viewer-stage, which holds no overlay until app.js clones one.")

    # Approved film direction removes gallery captions and arrow badges.
    check('class="image-open"' not in HTML, "No image arrow badges.")
    # ---- Gallery: nine studies, title-only captions, descriptions in alt text ----
    work = sections["projects"]
    lightbox_links = [a for a in doc.find_all("a") if "data-lightbox" in a.attrs]
    check(len(lightbox_links) == len(EXPECTED_GALLERY), f"The gallery must contain exactly nine lightbox images, found {len(lightbox_links)}.")
    check(HTML.count("data-lightbox") == len(EXPECTED_GALLERY), "Unexpected extra data-lightbox markers.")
    check(all(work in list(a.ancestors()) for a in lightbox_links), "All nine studies sit in the Gallery section.")
    gallery_sources = [a.attrs.get("href") for a in lightbox_links]
    check(gallery_sources == DISPLAYED_GALLERY, f"Gallery image order differs from the agreed ten: {gallery_sources}")
    selection = json.loads((ROOT / "assets/brand/manifest.json").read_text(encoding="utf-8"))["gallery_selection"]
    check(selection["review_image_numbers"] == [1, 2, 8, 11, 14, 18], "Keep the six image numbers supplied by Heather.")
    check([f"assets/brief/{name}" for name in selection["filenames"]] == LEGACY_GALLERY[:6], "The first six gallery images must remain the numbered selection.")
    check(LEGACY_GALLERY[6:] == [f"assets/brief/{name}" for name in FEEDBACK_2_MANIFEST["assets"]], "Feedback 2 images must follow the numbered selection in PDF order.")
    check("data-kind" not in HTML and "dataset.kind" not in JS, "Latest brief: gallery items carry a title only (no kind/description field).")

    brief_manifest = json.loads((ROOT / "assets/brief/manifest.json").read_text(encoding="utf-8"))
    invented_claims = ("award", "client", "completed", "delivered", "built for", "commissioned", "opened", "testimonial", "featured in", "case study")
    titles = []
    for index, link in enumerate(lightbox_links, start=1):
        figure = link.parent
        check(figure is not None and figure.tag == "figure" and "study" in figure.classes and any(re.fullmatch(r"study-(?:\d+|noel)", c) for c in figure.classes), f"Gallery item {index} must sit in figure.study.study-{index}.")
        check("study-image" in link.classes, f"Gallery link {index} must be a.study-image.")
        imgs = link.find_all("img")
        check(len(imgs) == 1, f"Gallery link {index} must wrap exactly one image.")
        img = imgs[0]
        href = link.attrs["href"]
        check(img.attrs.get("src") == href, f"Gallery thumbnail and enlarged image differ: {href}")
        check(img.attrs.get("width", "").isdigit() and img.attrs.get("height", "").isdigit(), f"Gallery image needs width and height: {href}")
        size = (int(img.attrs["width"]), int(img.attrs["height"]))
        if Image is not None:
            with Image.open(ROOT / href) as opened:
                check(opened.size == size, f"Declared size {size} differs from file {opened.size}: {href}")
        title = link.attrs.get("data-title", "").strip()
        check(title, f"Gallery link needs data-title: {href}")
        titles.append(title)
        alt = " ".join(img.attrs.get("alt", "").split())
        check(len(alt) >= 30 and alt.lower() != title.lower() and len(alt.split()) >= 6, f"Gallery alt text must carry the description (meaningful, not the title): {href}: {alt!r}")
        check(title in link.attrs.get("aria-label", ""), f"Gallery link accessible name must include its title: {href}")
        check(figure.find("figcaption") is None, f"Gallery must be image-only: {href}")
        words = " ".join([title, link.attrs.get("aria-label", ""), alt]).lower()
        for claim in invented_claims:
            check(claim not in words, f"Invented claim in gallery: {href}")
        if href in MASTER_OF:
            record = next(a for a in FILM["images"] if a["output"] == MASTER_OF[href])
            check(sha256(ROOT / record["output"]).lower() == record["outputSha256"], f"Film asset provenance: {href}")
            check(sha256(ROOT / record["source"]).lower() == record["sourceSha256"], f"Film source provenance: {href}")
        else:
            record = brief_manifest["assets"][Path(href).name]
            check(size == (record["width"], record["height"]), f"Original model dimensions: {href}")
    check(len(set(titles)) == len(EXPECTED_GALLERY), f"Gallery titles must be unique: {titles}")
    viewer = next((n for n in doc.find_all("dialog") if n.attrs.get("id") == "study-viewer"), None)
    check(viewer is not None and viewer.attrs.get("aria-labelledby") == "viewer-title", "Keep dialog#study-viewer labelled by #viewer-title.")
    viewer_ids = {n.attrs.get("id") for n in viewer.iter() if n.attrs.get("id")}
    check({"viewer-title", "viewer-image", "viewer-prev", "viewer-next", "viewer-count"} <= viewer_ids, f"Viewer controls missing: {viewer_ids}")
    check(not any(re.search(r"kind|desc|caption", i) for i in viewer_ids), f"The viewer shows the title only, with no kind/description element: {viewer_ids}")
    check("viewerTitle.textContent = link.dataset.title" in JS, "The viewer title must come from data-title only.")
    css_no_comments = re.sub(r"/\*.*?\*/", "", CSS, flags=re.S)
    check(not re.search(r"\.study-\d[^{]*\{[^}]*margin-left:-4%", css_no_comments), "The old uniform pairwise -4% overlap must not return (overlaps vary).")

    # ---- Latest brief: full-plan link and pause/resume control removed from the website ----
    js_no_comments = re.sub(r"/\*.*?\*/|^\s*//.*$", "", JS, flags=re.S | re.M)
    for token in ("motion-toggle", "floor-plan-link", "motion-paused", "floor-plan.html"):
        # Comments may mention floor-plan.html (the unlinked review page); rules and code may not.
        check(token not in HTML and token not in css_no_comments and token not in js_no_comments, f"Removed control remains: {token}")
    for phrase in ("full floor plan", "pause motion", "resume motion"):
        check(phrase not in lower_html, f"Removed control text/state remains in index.html: {phrase}")
    check("kc-motion-setting" not in HTML + CSS + JS and "!reduced.matches" in JS, "The owner removed the motion button; the visitor's own reduced-motion setting still stops everything.")

    # Separate inquiry page, sending through the site's own service, and truthful failure states.
    inquiry_parser = SiteParser(); inquiry_parser.feed(INQUIRY)
    check(not parser.forms and len(inquiry_parser.forms) == 1, "Inquiry is on its own page.")
    for control in inquiry_parser.controls:
        if control.get("id"):
            check(control["id"] in inquiry_parser.labels_for, f"Unlabelled inquiry control: {control['id']}")
    check('id="form-fields" disabled' in INQUIRY, "No-JS form must not leak data through GET.")
    check('name="name"' in INQUIRY and 'name="email"' in INQUIRY and 'name="phone"' in INQUIRY, "Name and contact information retained.")
    check('data-inquiry-endpoint=""' in INQUIRY and "endpoint === '/api/inquiry'" in INQUIRY_JS and "formspree" not in (INQUIRY + INQUIRY_JS).lower(), "Direct sending stays off in the repository; only the Vercel build switches it on.")
    service = (ROOT / "server/inquiry.mjs").read_text() + (ROOT / "server/services.mjs").read_text()
    check("RECIPIENT = 'heather@kingchingaya.com'" in service and "to: RECIPIENT" in service, "Inquiries can only go to the owner's address.")
    check("access: 'private'" in service and "access: 'public'" not in service and "ttlDays: 1" in service, "Visitors' photos are stored privately and briefly.")
    package = json.loads((ROOT / "package.json").read_text())
    check(set(package["dependencies"]) == {"nodemailer", "@vercel/blob", "@vercel/queue"} and all(re.fullmatch(r"\d+\.\d+\.\d+", v) for v in package["dependencies"].values()) and "devDependencies" not in package, "Three packages, exact versions.")
    check("if (response.ok && result.ok === true) return result;" in INQUIRY_JS, "Success requires confirmed service response.")
    check("Nothing was sent yet: please press send in your email." in INQUIRY_JS and "mailto:heather@kingchingaya.com?subject=" in INQUIRY_JS, "Until direct sending is connected, the visitor's own email carries the inquiry, and the page says so.")
    check("summary.replaceChildren()" in INQUIRY_JS and "dd.textContent = value" in INQUIRY_JS, "Input is rendered as text.")
    choices = re.search(r'<select id="timeline" name="timeline".*?</select>', INQUIRY, re.S)
    check(choices is not None and "<option>Not sure yet</option>" in choices.group() and "required" not in choices.group(), "The owner asked for an optional timeline question.")
    budget = re.search(r'<input id="budget" name="budget"[^>]*>', INQUIRY)
    check(budget is not None and 'maxlength="100"' in budget.group() and "required" not in budget.group() and "['budget', 'Budget', 100]" in service, "Budget is an optional fill in the blank, and the email keeps all of it.")
    check('class="kc-footer-logo"' in HTML and "assets/web/brand/king-chingaya-graphite-sage.webp" in HTML and "assets/web/brand/king-chingaya-graphite-sage.webp" in INQUIRY, "Logo in the approved palette.")
    check("heather@kingchingaya.com" in HTML and "heather@kingchingaya.com" in INQUIRY, "Supplied contact preserved.")
    check('class="price"' not in HTML and "$" not in re.sub(r"<script.*?</script>|<!--.*?-->", "", HTML, flags=re.S), "The owner had all prices removed on 24 December 2026.")
    check("Every space tells a different story. Great design begins with curiosity," in HTML, "Philosophy retained.")
    check("Together we'll explore ideas, materials, colors, and inspiration to create a vision that feels uniquely yours." in HTML, "Imagine copy retained.")
    check("Kind Words" not in HTML and "kc-kind" not in HTML + CSS, "Client stories are removed for now.")
    check(not re.search(r"&(?:amp;)?(?=\s)", re.sub(r"<script.*?</script>", "", HTML + INQUIRY, flags=re.S)), "The owner asked for + in place of every ampersand.")
    check('<h2 id="work-title" class="section-title">Gallery</h2>' in HTML, "The gallery has a visible title.")
    check("or designing a space from the ground up" in HTML and "commercial space from" not in HTML, "Services copy as worded by the owner.")
    offered = re.findall(r'name="services" value="([^"]+)"', INQUIRY)
    check(offered[:6] == service_titles, f"The form offers every service on the homepage: {offered}")
    check(re.findall(r'name="rooms" value="([^"]+)"', INQUIRY) == ["Commercial", "Full home", "Living room", "Kitchen", "Dining room", "Primary bedroom", "Bedroom", "Primary bathroom", "Bathroom", "Family/game room", "Patio/deck", "Other"], "Room types requested by the owner.")
    check('id="photos" type="file" accept="image/*" multiple' in INQUIRY, "Clients can attach photos.")
    for transport in ("localstorage", "sessionstorage", "sendbeacon", "websocket", "navigator.serviceworker"):
        check(transport not in (JS + INQUIRY_JS).lower(), f"No unnecessary persistence/transport: {transport}")
    for phrase in ("award-winning", "luxury interiors", "commissioned by", "photographed by"):
        check(phrase not in lower_html, f"Unsafe portfolio claim: {phrase}")

    # ---- Motion guard: opt-in, gated on .motion-ready, finite, reduced-motion safe ----
    lower_css = CSS.lower().replace("@media(", "@media (")
    no_pref = "@media (prefers-reduced-motion: no-preference)"
    reduce_q = "@media (prefers-reduced-motion: reduce)"
    check(reduce_q in lower_css, "The reduced-motion media query must remain.")
    check(no_pref in lower_css, "Motion must be opt-in behind prefers-reduced-motion: no-preference.")
    reduced = lower_css.split(reduce_q, 1)[-1]
    check("animation:none" in reduced and "transition:none" in reduced, "Reduced motion must disable animation and transition.")
    check("scroll-behavior:auto" in reduced, "Reduced motion must restore instant scrolling.")
    before_optin = lower_css.split(no_pref)[0]
    check(".reveal" not in before_optin, "Reveal states must live inside the motion opt-in so content stays visible without motion or JS.")
    check("animation:" not in before_optin and "@keyframes" not in before_optin, "Animations must live inside the motion opt-in.")
    check("motion-ready" in JS.lower(), "Reveal styling must be gated on a class the script adds, so content is never hidden when the script fails.")
    check("@import" not in lower_css, "External style imports are not allowed.")
    check("animation-iteration-count" not in lower_css, "Looping motion is declared only in the two controlled pool animations.")
    check('id="kc-water-toggle"' not in HTML and 'id="kc-gallery-toggle"' not in HTML, "No separate motion controls.")
    check("const run=!reduced.matches&&!document.hidden&&!dialog.open" in JS, "All motion respects the visitor's reduced-motion setting.")
    check("jasmine-sway" not in lower_css, "The continuous vine sway was removed; motion settles.")

    blocks = css_blocks()
    for name in ("scene-travel", "scene-frames"):
        frames = [ctx for ctx, _, _ in blocks if ctx.endswith(f"@keyframes {name}")]
        check(frames, f"Missing @keyframes {name}.")
        check(all(ctx.startswith(no_pref) for ctx in frames), f"@keyframes {name} must live inside the no-preference block.")
        users = [(ctx, head) for ctx, head, decls in blocks if re.search(r"animation(?:-name)?:[^;}]*\b" + name + r"\b", decls)]
        check(users, f"Keyframes {name} are defined but never used.")
        check(all(ctx == no_pref for ctx, _ in users), f"{name} may only be applied inside the no-preference block: {users}")
        check(all("motion-ready" in head for _, head in users), f"{name} must be gated on .motion-ready so nothing is hidden without JS: {users}")
    # Every literal animation shorthand ends within the reveal budget: duration x iteration count + delay.
    for ctx, head, decls in blocks:
        for shorthand in re.findall(r"(?:^|;)animation:([^;}]+)", decls):
            if shorthand.strip() == "none!important" or "calc(" in shorthand:
                continue
            if shorthand.startswith(("kc-ripples-a ", "kc-ripples-b ")):
                check("prefers-reduced-motion:no-preference" in ctx.replace(" ", "") and ".motion-ready .kc-pool.is-visible" in head, "Only visible pool water may loop with motion enabled.")
                check("infinite alternate" in shorthand and "ease-in-out" in shorthand, "Pool water uses gentle alternating motion.")
                check(".kc-pool.is-paused .kc-water-ripples" in CSS and "animation-play-state:paused!important" in CSS, "Pool loops must be pausable.")
                continue
            secs = [float(v) / (1000 if u == "ms" else 1) for v, u in re.findall(r"(\d*\.?\d+)(ms|s)\b", shorthand)]
            counts = [int(c) for c in re.findall(r"(?<![\w.%-])(\d+)(?![\w.%])", re.sub(r"\([^)]*\)", "", shorthand))]
            check("infinite" not in shorthand and len(counts) <= 1, f"Animation needs a single finite iteration count: {head} {{animation:{shorthand}}}")
            iterations = counts[0] if counts else 1
            check(secs and secs[0] * iterations + (secs[1] if len(secs) > 1 else 0) <= (8.8 if "scene-frames" in shorthand else MAX_REVEAL_SECONDS),
                  f"Animation must end within {MAX_REVEAL_SECONDS}s (duration x iterations + delay): {head} {{animation:{shorthand}}}")
    # ---- No external resources ----
    check(not re.search(r"https?://", html_no_ns), "HTML must not reference external URLs (only mailto and the two social pages).")
    check(not re.search(r"https?://", CSS), "CSS must not reference external URLs.")
    check(not re.search(r"url\(\s*['\"]?(?:https?:)?//", CSS), "CSS must not load protocol-relative resources.")
    for match in re.findall(r"url\(\s*['\"]?([^'\")]+)", CSS):
        check(not match.startswith("data:") or match.startswith("data:,"), f"No inline raster data in CSS: {match[:40]}")
        if not match.startswith("data:"):
            check((ROOT / match).is_file(), f"CSS references a missing local file: {match}")

    # ---- Palette and calculated contrast ----
    ink = css_var("ink")
    paper = css_var("paper")
    # Owner's palette of 23 December 2026: Dry Sage, Stone Brown, Ivory, Powder Blue, Graphite.
    palette = {"dry-sage":"#a9b18f", "stone-brown":"#5c574f", "ivory":"#fbfff1", "powder-blue":"#b4c5e4", "graphite":"#3c3744"}
    for token, value in palette.items():
        check(re.search(r"--" + token + r":" + value + r"\b", CSS) is not None, f"Approved palette token {token} must be {value}.")
    roles = {"ink":"graphite", "paper":"ivory", "sage":"dry-sage", "accent":"powder-blue", "stone":"stone-brown", "line":"stone-brown", "header-ink":"graphite"}
    for role, token in roles.items():
        check(resolve_color(f"var(--{role})") == palette[token], f"--{role} uses {token}.")
    # Outside the palette: form-error reds, mask black, translucent glass highlights and shadows, and the unlinked floor-plan page.
    allowed = set(palette.values()) | {"#902930", "#711e27", "#f9e2e1", "#ab5c62", "#000", "#f3efe0", "#fffc", "#fff6", "#ffffff3a", "#ffffff4a", "#49362014", "#161b0f22"}
    used = {c.lower() for c in re.findall(r"#[0-9a-fA-F]{3,8}\b", re.sub(r"/\*.*?\*/", "", CSS, flags=re.S))}
    check(used <= allowed, f"Colours outside the approved palette: {sorted(used - allowed)}")
    check('content="#fbfff1"' in HTML and 'content="#fbfff1"' in INQUIRY, "The browser bar uses ivory.")
    ratio = contrast(ink, paper)
    check(ratio >= 7, f"Core palette contrast fell below AAA: {ratio:.2f}:1")
    header_rule = css_rule(".site-header")
    header_bg = decl_color(header_rule, "background")
    header_ink = decl_color(header_rule, "color")
    check(header_bg == paper, "Approved white header continues the page background.")
    nav_ratio = contrast(header_ink, header_bg)
    check(nav_ratio >= 4.5, f"Header/nav text (normal size) needs 4.5:1 on white: {header_ink} on {header_bg} = {nav_ratio:.2f}:1")
    check(not re.search(r"(?:^|;)color:", css_rule(".site-nav a")), "Nav links inherit the dark header ink.")
    focus_rules = [d for ctx, head, d in blocks if ctx == "" and ".site-header :focus-visible" in [p.strip() for p in head.split(",")]]
    check(focus_rules and contrast(decl_color(focus_rules[0], "outline-color"), header_bg) >= 3, "Header focus outlines need 3:1 against the white header.")
    for text, ground in (("graphite","ivory"),("graphite","dry-sage"),("graphite","powder-blue"),("stone-brown","ivory"),("ivory","graphite"),("ivory","stone-brown")):
        check(contrast(palette[text], palette[ground]) >= 4.5, f"{text} on {ground} needs 4.5:1: {contrast(palette[text], palette[ground]):.2f}")
    check("background:var(--graphite);color:var(--ivory)" in css_rule(".kc-editorial-footer"), "Footer is graphite with ivory text.")
    check("var(--ink)" in css_rules_with(".solid-button")[-1], "Primary actions are graphite.")
    # Owner's requests of 23 December 2026.
    sections_html = {name: re.search(r'<section class="' + name + r'\b.*?</section>', HTML, re.S).group() for name in ("philosophy", "about", "process", "services")}
    check("kc-signature" not in HTML + CSS and "Heather King Chingaya" not in re.sub(r"<[^>]*>", "", sections_html["philosophy"]), "Design Philosophy no longer carries a name.")
    check("heather-king-chingaya.webp" in sections_html["about"] and "heather-king-chingaya.webp" not in sections_html["philosophy"] and "bedroom-artwork.webp" in sections_html["philosophy"], "Heather's portrait sits beside About Heather.")
    check("menu-button" not in HTML + INQUIRY + CSS + JS + INQUIRY_JS and "is-open" not in CSS + JS + INQUIRY_JS, "The menu is always displayed; there is no drop-down.")
    check(all("kc-scene" in sections_html[n] and "kc-glass" in sections_html[n] for n in ("process", "services")) and "kc-scene-mirror" in sections_html["services"], "Services mirrors Working Together.")
    veil = [float(v) for v in re.findall(r"251 255 241/([\d.]+)", re.search(r"\.kc-film \.kc-glass \{[^}]*?background:([^;]+);", CSS).group(1))]
    check(len(veil) == 3 and max(veil) <= 0.45, f"The panel stays clearly see-through; it was 0.67 to 0.86 opaque before: {veil}")
    check('class="kc-sweep"' in HTML and "border-radius:50% 50% 0 0 / 2.8vw 2.8vw 0 0" in CSS, "The café photo keeps its wave and so does the closing band.")

    # ---- Approved 8 November photo-cutout heading and direct entry ----
    main_el = doc.find("main")
    check(main_el is not None and "hidden" not in main_el.attrs, "Main content is immediately available.")
    first_child = next(c for c in main_el.children if isinstance(c, Node))
    photo_hero = doc.find("figure", "kc-photo-hero")
    check(photo_hero is not None and first_child is photo_hero and photo_hero is not hero_fig, "The café photo heading is the first content in main; the house model sits in Services.")
    check(sections["services"] in list(hero_fig.ancestors()), "The owner moved the house model and its people to Services.")
    drawing = sections["process"].find("figure", "kc-drawing").find("img")
    check(drawing.attrs.get("src") == "assets/web/brief/heron-mural-section.webp" and (ROOT / "assets/brief/heron-mural-section.jpg").is_file() and "section" in drawing.attrs.get("alt", ""), "Working Together shows the owner's drawing.")
    check(doc.find("h1").find("em") is None and doc.find("h1").text().split() == "Crafting thoughtful spaces that inspire wonder and foster connection.".split(), "The whole headline uses one font, wonder included.")
    steps = [d.text() for d in sections["process"].find_all("details")]
    check("I share the drawings and selections with you and your team, answer questions, and help keep the details true to the design." in steps[3] and "What to expect" not in steps[4], "Create and Live as worded by the owner.")
    check("studio-mark" not in HTML + INQUIRY + CSS and doc.find("header", "site-header").find("img") is None, "No logo in the menu.")
    check("I partner with people to design residential and commercial spaces that feel grounded, personal, and designed for the way people live, work, and gather." in HTML, "Introduction as worded by the owner.")
    process_text = sections["process"].text()
    check(all(word in process_text for word in ("floor plans", "sections", "elevations", "3D renderings", "furniture and finish selections")), "Working Together names what clients receive.")
    cafe = photo_hero.find("div", "kc-cafe-stage")
    cafe_images = photo_hero.find_all("img")
    check(cafe is not None and len(cafe_images) == 1 and cafe in list(cafe_images[0].ancestors()) and MASTER_OF.get(cafe_images[0].attrs.get("src")) == "assets/film/restaurant-window.png"
          and cafe_images[0].attrs.get("fetchpriority") == "high" and "loading" not in cafe_images[0].attrs, "The heading shows the café photograph, loaded first.")
    check(re.search(r"\.kc-cafe-stage\s*\{[^}]*position:relative", CSS) is not None, "The lettering and the café photograph share one stage.")
    check(photo_hero.attrs.get("aria-labelledby") == "kc-brand-title", "The photo heading has a live accessible name.")
    title = next(n for n in photo_hero.iter() if n.attrs.get("id") == "kc-brand-title")
    check(title.text() == "King Chingaya Design" and title.attrs.get("aria-hidden") != "true", "Preserve the full live brand name.")
    mask_svg = photo_hero.find("svg", "kc-photo-cutout")
    check(mask_svg is not None and mask_svg.attrs.get("aria-hidden") == "true", "The photo-cutout mask is decorative.")
    letters = mask_svg.find("g", "kc-letters")
    outlines = {n.attrs.get("id") for n in mask_svg.find_all("path")}
    check(letters is not None and len(letters.find_all("use")) == len(title.text().replace(" ", "")) == len(outlines) and {u.attrs["href"][1:] for u in letters.find_all("use")} == outlines and letters.attrs.get("fill") == "black", "The name cuts through the paper mask into the original photo.")
    paper_rect = next(n for n in mask_svg.find_all("rect") if n.attrs.get("mask"))
    check(paper_rect.attrs.get("fill") == "var(--paper)" and paper_rect.attrs.get("mask") == "url(#kc-letter-cutout)", "Negative space matches the page and uses the lettering mask.")
    check(float(paper_rect.attrs["height"]) < 164  # the baseline in scripts/build_cutout_letters.py
          , "Letter bottoms join the exposed photo below the mask.")
    check("position:absolute" in css_rule(".kc-photo-cutout") and "pointer-events:none" in css_rule(".kc-photo-cutout"), "Mask shares the photo stage and does not intercept interaction.")
    check("margin:0" in css_rule(".kc-photo-hero"), "Approved photograph spans the viewport with no side margin.")
    for retired in ("enter-plan", "enter-cursor", "entry-active", "brand-band", "vine-strand"):
        check(retired not in HTML and retired not in JS and retired not in CSS, f"Retired entrance/title-band machinery returned: {retired}")

    # ---- Standalone floor plan: same generator/model/SVG contract, no marketing-page embed ----
    check("FLOOR_PLAN_START" not in HTML and "FLOOR_PLAN_END" not in HTML, "The plan is no longer embedded in the website.")
    check(PLAN_SVG.is_file(), "Retain the standalone conceptual plan.")
    block = PLAN_SVG.read_text(encoding="utf-8")
    try:
        svg_root = ET.fromstring(block)
    except ET.ParseError as exc:
        raise AssertionError(f"Standalone plan SVG must be well-formed generator output: {exc}")
    check(local(svg_root.tag) == "svg", "Standalone plan root must be <svg>.")
    check("floor-plan" in (svg_root.get("class") or "").split(), "Standalone plan root needs class floor-plan.")
    check(svg_root.get("aria-hidden") == "true" and svg_root.get("focusable") == "false", "Standalone plan root must be aria-hidden=\"true\" focusable=\"false\".")
    _, _, vb_w, vb_h = parse_viewbox(svg_root.get("viewBox"))
    check((svg_root.get("preserveAspectRatio") or "").strip() != "none", "The plan must not be distorted (preserveAspectRatio none).")
    if svg_root.get("width") and svg_root.get("height"):
        w, h = float(svg_root.get("width")), float(svg_root.get("height"))
        check(abs(w / h - vb_w / vb_h) <= 0.01 * vb_w / vb_h, f"Standalone plan width/height must match its own viewBox ratio: {w}x{h} vs {vb_w}x{vb_h}")
    svg_safety(block, svg_root, "standalone plan")
    all_elements = list(svg_root.iter())
    position = {e: i for i, e in enumerate(all_elements)}
    parent_of = {child: node for node in svg_root.iter() for child in node}
    stages = {}
    for stage in PLAN_STAGES:
        found = [e for e in all_elements if stage in (e.get("class") or "").split()]
        check(len(found) == 1 and local(found[0].tag) == "g", f"Standalone plan needs exactly one <g class=\"{stage}\">: {len(found)}")
        check(len(list(found[0])) >= 1, f".{stage} must contain drawing elements.")
        g = found[0]
        style = (g.get("style") or "").replace(" ", "").lower()
        check(g.get("opacity") not in ("0", "0.0") and g.get("display") != "none" and g.get("visibility") != "hidden"
              and not re.search(r"opacity:0(?![.\d])|display:none|visibility:hidden", style),
              f".{stage} must be visible in markup; only the motion opt-in may stage it.")
        stages[stage] = g
    for a in PLAN_STAGES:
        node = stages[a]
        while node in parent_of:
            node = parent_of[node]
            check(node not in [stages[b] for b in PLAN_STAGES if b != a], f".{a} must not be nested inside another stage group.")
    check(position[stages["plan-shell"]] < position[stages["plan-fixtures"]] < position[stages["plan-furniture"]],
          "Stage groups are painted walls/trees, then fixtures/flooring, then furniture on top.")
    for style_el in [e for e in all_elements if local(e.tag) == "style"]:
        text = (style_el.text or "").lower()
        check(not re.search(r"animation|transition|@keyframes", text), "Standalone plan <style> must not add motion; staging lives in styles.css under the opt-in.")
    check("chingaya" not in "".join(svg_root.itertext()).lower(), "The plan drawing shows no company name on the opening screen.")
    colours = [c.lower() for c in re.findall(r"(?:stroke|fill)\s*[:=]\s*\"?(#[0-9a-fA-F]{6})\b", block)]
    check(any(is_green(c) for c in colours), "The plan keeps green linework/planting colours.")
    check(not COMPLIANCE_CLAIM.search(" ".join("".join(svg_root.itertext()).lower().split())), "The plan must not claim code compliance or construction readiness.")

    check(PLAN_GENERATOR.is_file(), f"Plan integration: missing generator {PLAN_GENERATOR.relative_to(ROOT)}.")
    result = subprocess.run([sys.executable, str(PLAN_GENERATOR), "--check"], cwd=ROOT, capture_output=True, text=True, timeout=180)
    check(result.returncode == 0, f"Plan generator --check failed (standalone SVG out of date with the model?): {(result.stdout + result.stderr).strip()[-600:]}")

    check(PLAN_MODEL.is_file(), f"Plan integration: missing model {PLAN_MODEL.relative_to(ROOT)}.")
    model = json.loads(PLAN_MODEL.read_text(encoding="utf-8"))
    check(isinstance(model, dict) and model, "The plan model must be a non-empty JSON object.")
    words: list[str] = []

    def collect(value) -> None:
        if isinstance(value, dict):
            for k, v in value.items():
                words.append(str(k))
                collect(v)
        elif isinstance(value, list):
            for v in value:
                collect(v)
        elif isinstance(value, str):
            words.append(value)

    collect(model)
    model_text = " " + " ".join(re.sub(r"[_\-/]+", " ", w.lower()) for w in words) + " "
    missing = [room for room, keys in REQUIRED_MODEL_ROOMS.items() if not any(k in model_text for k in keys)]
    check(not missing, f"The plan model must name the required spaces: missing {missing}")
    check(not COMPLIANCE_CLAIM.search(" ".join(model_text.split())), "The plan model must not claim code compliance or construction readiness.")

    # Independent floor plan geometry validation (areas, non-overlap, containment, openings, routes)
    # Note: Independent model geometry check. Does not certify CAD tolerances, swept door clearances, or full building code compliance.
    def rect(b):
        return (b["x"], b["y"], b["x"] + b["width"], b["y"] + b["height"])

    def overlap(a, b):
        return min(a[2], b[2]) - max(a[0], b[0]) > 0.001 and min(a[3], b[3]) - max(a[1], b[1]) > 0.001

    spaces = {x["id"]: x for x in model.get("spaces", [])}
    walls = {x["id"]: x for x in model.get("walls", [])}

    for i, a in enumerate(model.get("spaces", [])):
        b = a["bounds"]
        check(b["width"] > 0 and b["height"] > 0, f"Positive room dimensions: {a['id']}")
        check(abs(a["area_sqft"] - b["width"] * b["height"]) < 0.11, f"Room area calculation: {a['id']}")
        for c in model["spaces"][i + 1:]:
            check(not overlap(rect(b), rect(c["bounds"])), f"Rooms do not overlap: {a['id']} / {c['id']}")

    for group in ["fixtures", "furniture"]:
        for item in model.get(group, []):
            b = rect(item["bounds"])
            rb = rect(spaces[item["room_id"]]["bounds"])
            check(b[0] >= rb[0] - 0.01 and b[1] >= rb[1] - 0.01 and b[2] <= rb[2] + 0.01 and b[3] <= rb[3] + 0.01,
                  f"Item {item['id']} contained in room {item['room_id']}")

    for op in model.get("openings", []):
        w = walls[op["wall_id"]]
        length = ((w["end"][0] - w["start"][0]) ** 2 + (w["end"][1] - w["start"][1]) ** 2) ** 0.5
        check(op["offset_ft"] >= 0 and op["width_ft"] > 0 and op["offset_ft"] + op["width_ft"] <= length + 0.001,
              f"Opening inside wall: {op['id']}")

    # Route centerline must pass through an opening whenever it crosses a wall centerline.
    # Disclosed limitation: Does not certify swept-width clearance, door swing, or building code compliance.
    for route in model.get("circulation", []):
        for pt_a, pt_b in zip(route["points"], route["points"][1:]):
            for w in walls.values():
                s, e = w["start"], w["end"]
                vertical = abs(s[0] - e[0]) < 0.001
                axis = 0 if vertical else 1
                other = 1 - axis
                if abs(pt_b[axis] - pt_a[axis]) < 1e-8:
                    continue
                t = (s[axis] - pt_a[axis]) / (pt_b[axis] - pt_a[axis])
                if not -0.0001 <= t <= 1.0001:
                    continue
                cross = pt_a[other] + t * (pt_b[other] - pt_a[other])
                lo, hi = sorted([s[other], e[other]])
                if not lo + 0.001 < cross < hi - 0.001:
                    continue
                offset = abs(cross - s[other])
                openings = [op for op in model.get("openings", []) if op["wall_id"] == w["id"] and op["offset_ft"] - 0.001 <= offset <= op["offset_ft"] + op["width_ft"] + 0.001]
                check(bool(openings), f"Circulation route {route['id']} crosses opening in {w['id']}")

    # ---- External plan SVG (static review artifact) ----
    check(PLAN_SVG.is_file(), "Missing assets/brand/entry-floor-plan.svg.")
    ext_text = PLAN_SVG.read_text(encoding="utf-8")
    try:
        ext_root = ET.fromstring(ext_text)
    except ET.ParseError as exc:
        raise AssertionError(f"External plan SVG is not well-formed XML: {exc}")
    check(ext_root.tag == "{http://www.w3.org/2000/svg}svg", "External plan root must be a namespaced SVG element.")
    _, _, ext_w, ext_h = parse_viewbox(ext_root.get("viewBox"))
    svg_safety(ext_text, ext_root, "external plan SVG")
    check(not COMPLIANCE_CLAIM.search(" ".join(ext_text.lower().split())), "The external plan must not claim code compliance or construction readiness.")

    # ---- floor-plan.html: unlinked standalone review artifact ----
    plan_page_path = ROOT / "floor-plan.html"
    check(plan_page_path.is_file(), "Missing floor-plan.html (standalone review artifact).")
    check("floor-plan.html" not in HTML, "floor-plan.html is unlinked from the website.")
    plan_html = plan_page_path.read_text(encoding="utf-8")
    lower_plan = plan_html.lower()
    plan_parser = SiteParser()
    plan_parser.feed(plan_html)
    plan_tree = TreeParser()
    plan_tree.feed(plan_html)
    pdoc = plan_tree.root
    check('<html lang="en">' in plan_html and "<title>" in lower_plan and 'name="viewport"' in plan_html, "floor-plan.html needs lang, title and viewport.")
    check("<script" not in lower_plan and "javascript:" not in lower_plan and not re.search(r"\son[a-z]+\s*=", lower_plan), "floor-plan.html must contain no scripts or inline handlers.")
    plan_no_ns = re.sub(r"\sxmlns(?::\w+)?=\"http://www\.w3\.org/[^\"]*\"", "", plan_html)
    check(not re.search(r"https?://", plan_no_ns) and not re.search(r"(?:src|href)\s*=\s*[\"']//", plan_html), "floor-plan.html must not reference external URLs.")
    check('<link rel="stylesheet" href="styles.css">' in plan_html, "floor-plan.html must use the local stylesheet.")
    body = pdoc.find("body")
    check(body is not None and "plan-page" in body.classes, "floor-plan.html body needs class plan-page.")
    check(lower_plan.count("<h1") == 1, "floor-plan.html must have exactly one h1.")
    check(all(current - previous <= 1 for previous, current in zip(plan_parser.headings, plan_parser.headings[1:])), "floor-plan.html heading levels must not skip.")
    plan_main = pdoc.find("main")
    check(plan_main is not None and plan_main.attrs.get("id") == "plan", "floor-plan.html needs main#plan.")
    for href in plan_parser.links:
        check(bool(href) and ":" not in href, f"floor-plan.html links must be local: {href!r}")
        if href.startswith("#"):
            check(href[1:] in plan_parser.ids, f"floor-plan.html broken internal link: {href}")
        else:
            check((ROOT / href.split("#", 1)[0]).is_file(), f"floor-plan.html links to a missing file: {href}")
    plan_imgs = [n for n in plan_main.find_all("img") if n.attrs.get("src") == "assets/brand/entry-floor-plan.svg"]
    plan_svgs = plan_main.find_all("svg")
    check(len(plan_imgs) + len(plan_svgs) == 1, "floor-plan.html must show the plan exactly once inside main.")
    if plan_imgs:
        full_plan = plan_imgs[0]
        w, h = full_plan.attrs.get("width", ""), full_plan.attrs.get("height", "")
        check(w.isdigit() and h.isdigit() and abs(int(w) / int(h) - ext_w / ext_h) <= 0.01 * ext_w / ext_h,
              f"floor-plan.html must declare the plan's own aspect ratio (viewBox {ext_w:g}x{ext_h:g}): {w}x{h}")
        check(len(full_plan.attrs.get("alt", "").strip()) >= 20 and full_plan.attrs.get("aria-hidden") != "true", "The full plan is content here and needs descriptive alt text.")
        check("floor-plan" not in full_plan.classes and "style" not in full_plan.attrs, "The full plan must not use the rotated .floor-plan class or inline styles.")
    else:
        full_plan = plan_svgs[0]
        check("floor-plan" not in full_plan.classes, "The full plan must not use the rotated .floor-plan class.")
    check(not any(set(a.classes) & {"enter-plan", "floor-plan"} for a in full_plan.ancestors()), "The full plan must not sit in the rotated/cropped entry wrapper.")
    for ctx, head, decls in blocks:
        if any(token in head for token in (".plan-page", ".plan-main", ".plan-figure")):
            check("rotate" not in decls and "transform" not in decls and "scale(" not in decls, f"The full plan page must not rotate or transform the plan: {head}")
            check("overflow:hidden" not in decls, f"The full plan page must not crop the plan: {head}")
    return_links = [a for a in pdoc.find_all("a") if a.attrs.get("href") == "index.html#main"]
    check(any("plan-return" in a.classes and "Return to site" in a.text() for a in return_links), "floor-plan.html needs a.plan-return 'Return to site' to index.html#main.")
    for text in (lower_html, lower_plan):
        check(not COMPLIANCE_CLAIM.search(" ".join(text.split())), "Pages must not claim code compliance, permit or construction readiness.")

    # ---- Brand manifest provenance ----
    brand_manifest = json.loads((ROOT / "assets/brand/manifest.json").read_text(encoding="utf-8"))
    check(brand_manifest.get("jasmine-vines-v1.png", {}).get("sha256") == BASELINE_HASHES["assets/brand/jasmine-vines-v1.png"], "Brand manifest must keep the jasmine record.")
    check(brand_manifest.get("dallas-map.jpeg", {}).get("sha256") == BASELINE_HASHES["assets/brand/dallas-map.jpeg"], "Brand manifest must keep the (preserved, unused) Dallas map record.")
    check("gallery_selection" in brand_manifest, "Brand manifest must keep the gallery selection.")
    check("entry-floor-plan.svg" in brand_manifest, "Brand manifest must record the floor plan's provenance.")

    # ---- Asset integrity ----
    for rel, expected in baseline_hashes().items():
        path = ROOT / rel
        check(path.is_file(), f"Baseline asset missing: {rel}")
        check(sha256(path).lower() == expected.lower(), f"Asset drift from baseline: {rel}")

    f2_path = ROOT / "assets/brief/feedback-2-manifest.json"
    check(json.loads(f2_path.read_text(encoding="utf-8")) == FEEDBACK_2_MANIFEST, "Feedback 2 provenance manifest was altered.")
    for name, record in FEEDBACK_2_MANIFEST["assets"].items():
        path = ROOT / "assets/brief" / name
        check(path.is_file(), f"Missing Feedback 2 image: {name}")
        check(sha256(path).lower() == record["sha256"], f"Feedback 2 image drift: {name}")
        check(png_ihdr_size(path) == RESTAURANT_SIZES[name] == (record["width"], record["height"]), f"Feedback 2 image dimensions drift: {name}")

    manifest = json.loads((ROOT / "assets" / "manifest.json").read_text(encoding="utf-8"))
    for name, record in manifest["assets"].items():
        path = ROOT / "assets" / name
        check(path.is_file(), f"Manifest asset missing: {name}")
        check(sha256(path) == record["sha256"], f"Evidence asset drift: {name}")

    check(len(brief_manifest["assets"]) == 20, "The supplied portfolio has 20 design images.")
    for name, record in brief_manifest["assets"].items():
        asset = ROOT / "assets/brief" / name
        check(sha256(asset).lower() == record["sha256"], f"Brief image drift: {name}")
        if Image is not None:
            with Image.open(asset) as image:
                check(image.size == (record["width"], record["height"]), f"Image size drift: {name}")
    for name in ("fraunces-OFL.txt", "instrument-sans-OFL.txt"):
        check("SIL OPEN FONT LICENSE" in (ROOT / "assets/fonts" / name).read_text(), f"Missing font license: {name}")

    logo_manifest = json.loads((ROOT / "assets/brand/logo-manifest.json").read_text())
    for name, record in logo_manifest["assets"].items():
        check(hashlib.sha256((ROOT / "assets/brand" / name).read_bytes()).hexdigest() == record["sha256"], f"Logo provenance mismatch: {name}")
    check("SIL OPEN FONT LICENSE" in (ROOT / "assets/fonts/archivo-black-OFL.txt").read_text(), "Archivo Black license bundled")
    expected_rasters = (
        {f"assets/{name}" for name in manifest["assets"]}
        | {f"assets/brief/{name}" for name in brief_manifest["assets"]}
        | {f"assets/brief/{name}" for name in FEEDBACK_2_MANIFEST["assets"]}
        | {"assets/brand/jasmine-vines-v1.png", "assets/brand/dallas-map.jpeg"}
        | {f"assets/projects/{name}" for name in PROJECT_MANIFEST["assets"]}
        | {"assets/brand/king-chingaya-original.png", "assets/brand/king-chingaya-lavender-plum.png", "assets/projects/back-entry.png"}
        | {a["output"] for a in FILM["images"]}
        | {a["source"] for a in FILM["images"]}
        | {f"assets/people/{name}" for name in provenance.get("outputs", {})}  # legacy hero sprites, if still recorded in provenance.json
        | {a["strip"] for s in scenes for a in s["actors"]}  # Blender-rendered scene strips listed in assets/people/scenes.json
    )
    expected_rasters.add("assets/web/brand/share.jpg")  # picture shown when the site is shared: the opening, 1200 x 630
    expected_rasters.add("assets/web/brand/site-icon.png")  # browser tab icon: the approved logo on Ivory, 180 px
    expected_rasters |= web_copies | {"assets/brand/heather-king-chingaya.jpg", "assets/brand/king-chingaya-graphite-sage.png", "assets/brief/heron-mural-section.jpg", "assets/brief/heron-flight.webp", "assets/brief/heron-clear.webp"}  # heron frames by scripts/build_heron_flight.py; copies derived by scripts/pack_web_images.py; portrait supplied by the owner
    check({"assets/brand/heather-king-chingaya.jpg", "assets/brand/king-chingaya-graphite-sage.png", "assets/brief/heron-mural-section.jpg", *EXPECTED_GALLERY} | {a["strip"] for a in scenes[0]["actors"]} == set(web_images), "Exactly the displayed images have web copies.")
    actual_rasters = {p.relative_to(ROOT).as_posix() for p in (ROOT / "assets").rglob("*") if p.suffix.lower() in RASTER_SUFFIXES}
    check(actual_rasters == expected_rasters, f"Raster asset set changed: added {sorted(actual_rasters - expected_rasters)}, missing {sorted(expected_rasters - actual_rasters)}")

    if Image is not None:
        with Image.open(ROOT / "assets/brand/jasmine-vines-v1.png") as image:
            check(image.mode == "RGBA" and image.getextrema()[3][0] == 0, "The jasmine overlay must preserve transparency.")

    # ---- Footer: contact first, then the cropped ash/grape name ----
    footer = next(n for n in doc.find_all("footer") if n.attrs.get("id") == "site-footer")
    top_level = [c for c in footer.children if isinstance(c, Node)]
    check(len(top_level) == 2 and top_level[0].tag == "div" and "footer-inner" in top_level[0].classes
          and top_level[1].tag == "div" and "footer-mark" in top_level[1].classes,
          "Footer must be div.footer-inner followed by div.footer-mark.")
    inner, mark = top_level
    check("section-wrap" in inner.classes, "Footer content keeps the page gutter.")
    inner_hrefs = [a.attrs.get("href") for a in inner.find_all("a")]
    check("mailto:heather@kingchingaya.com" in inner_hrefs and "#top" in inner_hrefs, "Footer keeps email and back-to-top.")
    check(inner.find("div", "footer-bottom") is None and inner.find("button") is None, "The café layout keeps one compact footer row: monogram and contact.")
    check("@king_chingaya_design" in inner.text() and "@heatherkingchingaya" in inner.text(), "Footer keeps the supplied social handles.")
    mark_text = mark.find("p", "footer-mark-text")
    check(mark_text is not None, "Footer needs p.footer-mark-text.")
    mark_svg = mark_text.find("svg", "kc-footer-full-name")
    mark_label = mark_svg.find("text") if mark_svg else None
    check(mark_text.attrs.get("aria-label") == "King Chingaya Design" and mark_text.attrs.get("aria-hidden") != "true", "Footer brand has an accessible name")
    check(mark_label is not None and mark_label.text() == "KING CHINGAYA DESIGN" and mark_label.attrs.get("textlength") == "1760", "Footer brand stretches across its 1800-unit viewBox")
    check("overflow:visible" in css_rule(".kc-editorial-footer .footer-mark"), "The full footer wordmark must remain visible.")
    check("white-space:nowrap" in css_rule(".footer-mark-text"), "The footer name must stay on one line.")
    colour_a = resolve_color(re.search(r"color:([^;}]+)", css_rule(".kc-editorial-footer .footer-mark-a,.kc-editorial-footer .footer-mark-b")).group(1))
    colour_b = resolve_color(re.search(r"color:([^;}]+)", css_rule(".kc-editorial-footer .footer-mark-a,.kc-editorial-footer .footer-mark-b")).group(1))
    check(colour_a == paper and colour_b == paper, f"Footer name is white: {colour_a}, {colour_b}")

    summary = (f"structure, approved unnumbered section headings, image-only gallery, removed controls, white header {nav_ratio:.2f}:1, "
               f"photo-cutout heading, direct entry, finite scene motion, {sum(actor_counts.values())} Blender people in model + hero (generator --check), floor-plan.html, footer, "
               f"separate inquiry with gated direct sending, asset integrity, {ratio:.2f}:1 core contrast")
    if PENDING:
        print(f"PASS (current UI): {summary}")
        print("INTEGRATION PENDING (not verified, not failed):")
        for item in PENDING:
            print(f"  - {item}")
    else:
        print(f"PASS: {summary}; standalone SVG plan contract, generator --check and model rooms")
    return 0


def test_site() -> None:
    """pytest entry point."""
    assert main() == 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except AssertionError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        raise SystemExit(1)
