#!/usr/bin/env python3
"""Convert AO3 HTML downloads into EPUBs laid out like AO3's own EPUB downloads.

AO3 builds its EPUBs by running Calibre's ``ebook-convert`` over the same HTML
it offers for download. This script reproduces that result (OPF metadata, file
names, file splitting, CSS classes and table of contents) without needing
Calibre. It uses only the standard library and needs Python 3.10 or newer.

Usage::

    python ao3_html_to_epub.py fic.html
    python ao3_html_to_epub.py folder_of_html_files -o epubs
"""

import argparse
import glob
import hashlib
import re
import sys
import unicodedata
import uuid
import zipfile
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from xml.sax.saxutils import escape, quoteattr

# Calibre starts a new file when one grows past this many bytes.
MAX_FILE_BYTES = 260_000

VOID_TAGS = frozenset(
    "area base br col embed hr img input link meta param source track wbr".split()
)

# Characters that XML 1.0 does not allow, even escaped.
INVALID_XML = re.compile("[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\U00010000-\U0010ffff]")

# Every language on https://archiveofourown.org/languages (December 2026), with
# AO3's code shortened to two letters where one exists, as Calibre does.
LANGUAGE_NAMES = {
    "af Soomaali": "so",
    "Afrikaans": "af",
    "𒀝𒅗𒁺𒌑": "akk",
    "العربية": "ar",
    "American Sign Language": "ase",
    "𓂋𓏺𓈖 𓆎𓅓𓏏𓊖": "egy",
    "Ἑλληνικὴ φωνή": "grc",
    "Anishinaabemowin": "oj",
    "ܐܪܡܝܐ | ארמיא": "arc",
    "հայերեն": "hy",
    "asturianu": "ast",
    "Aynu itak | アイヌ イタㇰ": "ain",
    "Azərbaycan dili | آذربایجان دیلی": "azj",
    "Bahasa Indonesia": "id",
    "Bahasa Malaysia": "ms",
    "Български": "bg",
    "বাংলা": "bn",
    "Basa Jawa": "jv",
    "ᮘᮞ ᮞᮥᮔ᮪ᮓ | Basa Sunda": "su",
    "Башҡорт теле": "ba",
    "беларуская": "be",
    "Boarisch": "bar",
    "Bosanski": "bs",
    "Brezhoneg": "br",
    "British Sign Language": "bfi",
    "Буряад хэлэн | ᠪᠤᠷᠢᠶᠠᠳ ᠮᠣᠩᠭᠣᠯ ᠬᠡᠯᠡ": "bua",
    "Català": "ca",
    "Cebuano": "ceb",
    "Čeština": "cs",
    "Chinuk Wawa": "chn",
    "Чӑваш чӗлхи": "cv",
    "Creolese": "gyn",
    "Cymraeg": "cy",
    "Dansk": "da",
    "Deutsch": "de",
    "ދިވެހި,": "dv",
    "eesti keel": "et",
    "Ελληνικά": "el",
    "𒅴𒂠": "sux",
    "Eald Englisċ": "ang",
    "English": "en",
    "Español": "es",
    "Esperanto": "eo",
    "Euskara": "eu",
    "فارسی": "fa",
    "Filipino": "fil",
    "Finuʼ Chamorro": "ch",
    "Vlaams Nederlands": "nl",
    "Français": "fr",
    "Friisk": "frr",
    "Frysk": "fy",
    "Furlan": "fur",
    "Gaeilge": "ga",
    "Gàidhlig": "gd",
    "Galego": "gl",
    "𐌲𐌿𐍄𐌹𐍃𐌺𐌰": "got",
    "한국어": "ko",
    "Hausa | هَرْشَن هَوْسَ": "ha",
    "हिन्दी": "hi",
    "Hmoob dawb": "mww",
    "Hrvatski": "hr",
    "ʻŌlelo Hawaiʻi": "haw",
    "Interlingua": "ia",
    "isiZulu": "zu",
    "Íslenska": "is",
    "Italiano": "it",
    "עברית": "he",
    "Kalaallisut": "kl",
    "Хальмг Өөрдин келн": "xal",
    "Kanienʼkéha": "moh",
    "ಕನ್ನಡ": "kn",
    "ქართული": "ka",
    "Kernewek": "kw",
    "ភាសាខ្មែរ": "km",
    "Khuzdul": "qkz",
    "Kiswahili": "sw",
    "kreyòl ayisyen": "ht",
    "Kurdî | کوردی": "ku",
    "Кыргызча": "ky",
    "Ladino / לאדינו": "lad",
    "Langue des signes québécoise": "fcs",
    "Latviešu valoda": "lv",
    "Lëtzebuergesch": "lb",
    "Lietuvių kalba": "lt",
    "Lingua latina": "la",
    "Magyar": "hu",
    "македонски": "mk",
    "മലയാളം": "ml",
    "Malti": "mt",
    "ᠮᠠᠨᠵᡠ ᡤᡳᠰᡠᠨ": "mnc",
    "Mando'a": "qmd",
    "मराठी": "mr",
    "Mi'kmaq": "mic",
    "Middel Englisch": "enm",
    "Mikisúkî": "mik",
    "Moob leeg": "hnj",
    "ᠮᠣᠩᠭᠣᠯ ᠪᠢᠴᠢᠭ᠌ | Монгол Кирилл үсэг": "mn",
    "မြန်မာဘာသာ": "my",
    "Lìʼfya leNaʼvi": "qnv",
    "Nāhuatl": "nah",
    "Nawat": "ppl",
    "Nederlands": "nl",
    "日本語": "ja",
    "Norsk": "no",
    "Нохчийн мотт": "ce",
    "O’odham Ñiok": "ood",
    "لسان عثمانى": "ota",
    "پښتو": "ps",
    "Pennsilfaanisch Deitsch": "pdc",
    "Plattdüütsch": "nds",
    "Polski": "pl",
    "Português brasileiro": "pt",
    "Português europeu": "pt",
    "Pulaar": "fuc",
    "ਪੰਜਾਬੀ": "pa",
    "qazaqşa | қазақша": "kk",
    "Quenya": "qya",
    "Română": "ro",
    "RRomani Ćhib": "rom",
    "Русский": "ru",
    "Sámi": "smi",
    "саха тыла": "sah",
    "Scots": "sco",
    "Shqip": "sq",
    "Sindarin": "sjn",
    "සිංහල": "si",
    "Slovenčina": "sk",
    "Slovenščina": "sl",
    "Slověnьskъ Językъ": "sla",
    "Sprēkō Þiudiskō": "gem",
    "Српски": "sr",
    "suomi": "fi",
    "Svenska": "sv",
    "தமிழ்": "ta",
    "te reo Māori": "mi",
    "తెలుగు": "te",
    "ትግርኛ": "ti",
    "ไทย": "th",
    "Thermian": "tqx",
    "བོད་སྐད་": "bo",
    "Tiếng Việt": "vi",
    "ϯⲙⲉⲧⲣⲉⲙⲛ̀ⲭⲏⲙⲓ": "cop",
    "tlhIngan-Hol": "tlh",
    "Tok Pisin": "tpi",
    "toki pona": "tok",
    "Trinidadian Creole": "trf",
    "τσακώνικα": "tsd",
    "ᏣᎳᎩ ᎦᏬᏂᎯᏍᏗ": "chr",
    "Türkçe": "tr",
    "Українська": "uk",
    "Unangam Tunuu": "ale",
    "Uncategorized Constructed Languages": "qlq",
    "اُردُو": "ur",
    "ئۇيغۇر تىلى": "ug",
    "O'zbekcha": "uz",
    "Volapük": "vo",
    "Walon": "wa",
    "יידיש": "yi",
    "maayaʼ tʼàan": "yua",
    "къырымтатар тили | qırımtatar tili": "crh",
    "татар теле": "tt",
    "Эрзянь кель": "myv",
    "አማርኛ": "am",
    "中文-吴语": "wuu",
    "中文-客家话": "hak",
    "中文-广东话 粵語": "yue",
    "中文-普通话 國語": "zh",
    "中文-闽南话 臺語": "nan",
    # Other spellings, in case AO3 has used them.
    "български език": "bg",
    "eesti": "et",
    "қазақша": "kk",
    "中文-吴语 吳語": "wuu",
    "中文-客家话 客家話": "hak",
}


def language_key(name: str) -> str:
    """Normalize a language name so invisible characters and case don't matter."""
    name = unicodedata.normalize("NFKC", name).casefold()
    visible = (char for char in name if unicodedata.category(char) != "Cf")
    return " ".join("".join(visible).split())


LANGUAGES = {language_key(name): code for name, code in LANGUAGE_NAMES.items()}

# dc:subject order used by AO3's EPUBs. Labels are matched without a plural "s".
SUBJECT_ORDER = (
    "Rating", "Fandom", "Relationship", "Character", "Additional Tag",
    "Category", "Archive Warning",
)  # fmt: skip

STYLESHEET = """\
.byline { display: block; text-align: center; }
.calibre { display: block; font-size: 1em; padding-left: 0; padding-right: 0; margin: 0 5pt; }
.calibre1 { display: block; }
.calibre2 { font-weight: bold; }
.calibre3 { display: block; font-weight: bold; margin: 0; }
.calibre4 { display: block; margin: 0 0 1em 1em; }
.calibre5 { display: block; margin: 0 0 0 1em; }
.calibre6 { display: block; font-size: 1.41667em; font-weight: bold; line-height: 1.2; text-align: center; margin: 0.67em 0; }
.calibre7 { display: block; margin: 1em 0; }
.calibre8 { display: block; }
.calibre9 { font-style: italic; }
.calibre10 { color: gray; display: block; height: 2px; margin: 0.5em auto; border: currentColor inset 1px; }
.calibre11 { font-size: 0.75em; line-height: normal; vertical-align: super; }
.calibre12 { display: block; margin: 1em 0 0 1em; }
.endnote-link { display: block; font-size: 0.75em; }
.heading { display: block; font-size: 1.41667em; font-weight: bold; line-height: 1.2; text-align: center; margin: 0.83em 0; }
.message { display: block; text-align: center; margin: 1em 0; }
.tags { display: block; margin: 1em 0; padding: 0; border: currentColor none medium; }
.toc-heading { display: none; font-size: 1.41667em; font-weight: bold; line-height: 1.2; margin: 0.83em 0; }
.userstuff { display: block; font-family: serif; margin: 1em; padding: 0; }
.userstuff1 { display: block; font-family: serif; padding: 0; }
.userstuff2 { display: block; font-family: serif; margin: 1em 0; padding: 0; }
"""

PAGE_STYLES = """\
@page {
  margin-bottom: 5pt;
  margin-top: 5pt;
}
"""

CONTAINER = """\
<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
   <rootfiles>
      <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
   </rootfiles>
</container>
"""


class ConversionError(Exception):
    """Raised when a file cannot be read as an AO3 HTML download."""


# --------------------------------------------------------------------------
# A minimal HTML tree
# --------------------------------------------------------------------------


@dataclass(eq=False)
class Node:
    """An HTML element; ``children`` mixes child elements and text."""

    tag: str
    attrs: dict[str, str] = field(default_factory=dict)
    children: list["Node | str"] = field(default_factory=list)

    @property
    def classes(self) -> list[str]:
        """The element's CSS classes."""
        return self.attrs.get("class", "").split()

    def elements(self) -> list["Node"]:
        """Return direct child elements, without text."""
        return [child for child in self.children if isinstance(child, Node)]

    def walk(self) -> Iterator["Node"]:
        """Yield this element and all its descendants in document order."""
        stack = [self]
        while stack:
            node = stack.pop()
            yield node
            stack.extend(reversed(node.elements()))

    def find(
        self, tag: str, *, id: str | None = None, cls: str | None = None
    ) -> "Node | None":
        """Return the first matching descendant, or ``None``."""
        for node in self.walk():
            if node is self or node.tag != tag:
                continue
            if id is not None and node.attrs.get("id") != id:
                continue
            if cls is not None and cls not in node.classes:
                continue
            return node
        return None

    def text(self) -> str:
        """Return the text content with runs of whitespace collapsed."""
        parts: list[str] = []
        stack: list[Node | str] = [self]
        while stack:
            item = stack.pop()
            if isinstance(item, str):
                parts.append(item)
            else:
                stack.extend(reversed(item.children))
        return " ".join("".join(parts).split())

    def links(self) -> list[str]:
        """Return the text of every link inside this element."""
        return [node.text() for node in self.walk() if node.tag == "a"]


class TreeBuilder(HTMLParser):
    """Build a :class:`Node` tree. AO3 closes its tags, so recovery is minimal."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.root = Node("#root")
        self._open = [self.root]

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        node = Node(tag, {name: value or "" for name, value in attrs})
        self._open[-1].children.append(node)
        if tag not in VOID_TAGS:
            self._open.append(node)

    def handle_startendtag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        self.handle_starttag(tag, attrs)
        if tag not in VOID_TAGS:
            self._open.pop()

    def handle_endtag(self, tag: str) -> None:
        for depth in range(len(self._open) - 1, 0, -1):
            if self._open[depth].tag == tag:
                del self._open[depth:]
                return

    def handle_data(self, data: str) -> None:
        self._open[-1].children.append(data)


def parse_html(source: str) -> Node:
    """Parse HTML into a tree."""
    builder = TreeBuilder()
    builder.feed(source)
    builder.close()
    return builder.root


def to_xhtml(item: Node | str) -> str:
    """Serialize a node or text as well-formed XHTML."""
    if isinstance(item, str):
        return escape(INVALID_XML.sub("", item))
    attrs = "".join(
        f" {name}={quoteattr(INVALID_XML.sub('', value))}"
        for name, value in item.attrs.items()
        if re.fullmatch(r"[A-Za-z_][\w.-]*", name)
    )
    if item.tag in VOID_TAGS:
        return f"<{item.tag}{attrs}/>"
    inner = "".join(to_xhtml(child) for child in item.children)
    return f"<{item.tag}{attrs}>{inner}</{item.tag}>"


# --------------------------------------------------------------------------
# Metadata
# --------------------------------------------------------------------------


@dataclass
class Metadata:
    """The values AO3 passes to Calibre for a work."""

    title: str
    work_id: str
    author: str
    author_sort: str
    description: str
    language: str
    subjects: list[str]
    date: str | None
    series: str | None
    series_index: str | None
    warnings: list[str] = field(default_factory=list)

    @property
    def title_sort(self) -> str:
        """AO3's sort title: lowercase, with a leading article moved to the end."""
        title = re.sub(r"^[\"'./]", "", self.title.lower())
        title = re.sub(r"^(an?) (.*)", r"\2, \1", title)
        title = re.sub(r"^the (.*)", r"\1, the", title)
        return title.rjust(5, "0") if re.match(r"\d", title) else title

    @property
    def file_stem(self) -> str:
        """AO3's download file name: the title cut to 24 characters."""
        name = unicodedata.normalize("NFKD", self.title)
        name = name.encode("ascii", "ignore").decode("ascii")
        name = re.sub(r"[^\w -]+", "", name)
        name = re.sub(r" +", " ", name).strip()
        if len(name) > 24:
            cut = name.rfind(" ", 0, 25)
            name = name[: cut if cut > 0 else 24]
        name = re.sub(r"\s", "_", name)
        if len(name) < 3:
            name = "_".join(filter(None, [name, f"Work_{self.work_id}"]))
        return name


def read_tag_list(preface: Node) -> dict[str, Node]:
    """Map each label in the preface's tag list to its value element."""
    tag_list = preface.find("dl", cls="tags")
    if tag_list is None:
        raise ConversionError("the preface has no tag list")
    fields: dict[str, Node] = {}
    label = ""
    for node in tag_list.elements():
        if node.tag == "dt":
            label = node.text().rstrip(":")
            # "Fandoms" -> "Fandom", "Categories" -> "Category"
            if label not in ("Series", "Stats"):
                label = re.sub(r"ies$", "y", label)
                label = re.sub(r"s$", "", label)
        elif node.tag == "dd":
            fields[label] = node
    return fields


def read_author(preface: Node) -> tuple[str, str]:
    """Return the author string and its sort form.

    AO3 joins co-authors with ", ", which Calibre then treats as one author.
    """
    byline = preface.find("div", cls="byline")
    if byline is None:
        return "Anonymous", "Anonymous"
    names: list[str] = []
    sort_names: list[str] = []
    for node in byline.walk():
        if node.tag != "a" or node.attrs.get("rel") != "author":
            continue
        name = node.text()
        names.append(name)
        # A pseud shows as "pseud (username)"; AO3 sorts by the pseud alone.
        user = re.search(r"/users/([^/]+)", node.attrs.get("href", ""))
        suffix = f" ({user[1]})" if user else ""
        sort_names.append(name.removesuffix(suffix))
    if not names:
        author = re.sub(r"^by\s+", "", byline.text()) or "Anonymous"
        # AO3 keeps the capital in its sort name for anonymous works.
        return author, author if author == "Anonymous" else author.lower()
    author_sort = ", ".join(sorted(sort_names, key=str.lower)).lower()
    return ", ".join(names), re.sub(r"^[+\-=_?!'\"./]", "", author_sort)


def read_summary(preface: Node) -> str:
    """Return the summary as HTML, or an empty string if there is none."""
    meta = preface.find("div", cls="meta")
    elements = meta.elements() if meta else []
    for label, block in zip(elements, elements[1:]):
        if label.tag == "p" and label.text() == "Summary" and block.tag == "blockquote":
            return "".join(to_xhtml(child) for child in block.children).strip()
    return ""


def read_metadata(preface: Node) -> Metadata:
    """Extract everything AO3 would put in the OPF from the preface."""
    fields = read_tag_list(preface)
    warnings: list[str] = []

    heading = preface.find("h1")
    if heading is None:
        raise ConversionError("the preface has no title")

    work_id = "unknown"
    message = preface.find("p", cls="message")
    for node in message.walk() if message else ():
        if match := re.search(r"/works/(\d+)", node.attrs.get("href", "")):
            work_id = match[1]
            break

    subjects = ["Fanworks"]
    for label in SUBJECT_ORDER:
        if label in fields:
            subjects.extend(fields[label].links())

    language_name = fields["Language"].text() if "Language" in fields else ""
    language = LANGUAGES.get(language_key(language_name))
    if language is None:
        language = "und"
        warnings.append(f"unknown language {language_name!r}; wrote 'und'")

    # AO3 uses the date of the last update, falling back to publication.
    stats = fields["Stats"].text() if "Stats" in fields else ""
    dates = dict(re.findall(r"(\w+): (\d{4}-\d\d-\d\d)", stats))
    date = dates.get("Updated") or dates.get("Completed") or dates.get("Published")
    if date is None:
        warnings.append("no publication date found")

    series = series_index = None
    if "Series" in fields:
        # A work can be in several series; AO3 records the first.
        names = fields["Series"].links()
        position = re.search(r"Part (\d+) of", fields["Series"].text())
        if names and position:
            series, series_index = names[0], position[1]

    author, author_sort = read_author(preface)
    return Metadata(
        title=heading.text(),
        work_id=work_id,
        author=author,
        author_sort=author_sort,
        description=read_summary(preface),
        language=language,
        subjects=list(dict.fromkeys(subjects)),
        date=date,
        series=series,
        series_index=series_index,
        warnings=warnings,
    )


# --------------------------------------------------------------------------
# Content
# --------------------------------------------------------------------------

SIMPLE_CLASSES = {
    "p": "calibre7", "em": "calibre9", "i": "calibre9", "b": "calibre2",
    "strong": "calibre2", "br": "calibre1", "hr": "calibre10",
    "sup": "calibre11", "div": "calibre1", "h1": "calibre6",
}  # fmt: skip

AO3_CLASSES = frozenset(
    "byline endnote-link heading message tags toc-heading userstuff".split()
)


def apply_calibre_classes(section: Node) -> None:
    """Rewrite classes the way Calibre does when it flattens AO3's CSS."""
    kind = section.attrs.get("id")
    section.attrs["class"] = "userstuff1" if kind == "chapters" else "calibre1"
    content = [
        node
        for node in section.elements()
        if kind == "chapters" and node.tag == "div" and node.classes == ["userstuff"]
    ]
    tag_list = section.find("dl", cls="tags") if kind == "preface" else None
    values = [n for n in tag_list.elements() if n.tag == "dd"] if tag_list else []

    # Work out classes for the tag list first; the loop below skips them.
    done = {id(section)}
    for node in content:
        node.attrs["class"] = "userstuff2"
        done.add(id(node))
    for node in tag_list.elements() if tag_list else ():
        if node.tag == "dt":
            node.attrs["class"] = "calibre3"
        else:
            node.attrs["class"] = "calibre5" if node is values[-1] else "calibre4"
        done.add(id(node))

    list_classes = {"dl": "calibre7", "dt": "calibre1", "dd": "calibre12"}
    for node in section.walk():
        if id(node) in done:
            continue
        known = [name for name in node.classes if name in AO3_CLASSES]
        if known:
            node.attrs["class"] = known[0]
        elif new_class := SIMPLE_CLASSES.get(node.tag) or list_classes.get(node.tag):
            node.attrs["class"] = new_class


def with_children(node: Node, children: list[Node | str]) -> Node:
    """Return a copy of ``node`` holding different children."""
    return Node(node.tag, dict(node.attrs), children)


def split_preface(preface: Node) -> list[Node]:
    """Split the preface in two just before the title, as AO3's EPUBs do."""
    meta = next(node for node in preface.elements() if "calibre1" in node.classes)
    outer = preface.children.index(meta)
    inner = next(
        index
        for index, child in enumerate(meta.children)
        if isinstance(child, Node) and child.tag == "h1"
    )
    first = with_children(
        preface,
        preface.children[:outer] + [with_children(meta, meta.children[:inner]), "\n"],
    )
    second = with_children(
        preface,
        ["\n", with_children(meta, meta.children[inner:])]
        + preface.children[outer + 1 :],
    )
    return [first, second]


def is_chapter_start(node: Node | str) -> bool:
    """Tell whether a child of ``#chapters`` begins a chapter."""
    if isinstance(node, str):
        return False
    if node.tag == "h2":
        return "toc-heading" in node.classes
    return node.tag == "div" and any(
        child.tag == "h2" and "heading" in child.classes for child in node.elements()
    )


def split_chapters(chapters: Node) -> list[Node]:
    """Return one copy of ``#chapters`` for each chapter inside it."""
    starts = [i for i, child in enumerate(chapters.children) if is_chapter_start(child)]
    if not starts:
        raise ConversionError("no chapters found")
    ends = starts[1:] + [len(chapters.children)]
    return [
        with_children(chapters, ["\n", *chapters.children[start:end]])
        for start, end in zip(starts, ends)
    ]


def split_oversized(chapter: Node) -> list[Node]:
    """Break a very long chapter between paragraphs, so readers stay responsive."""
    total = len(to_xhtml(chapter).encode())
    content = next((n for n in chapter.elements() if n.classes == ["userstuff2"]), None)
    if total <= MAX_FILE_BYTES or content is None:
        return [chapter]

    target = total / (total // MAX_FILE_BYTES + 1)
    groups: list[list[Node | str]] = [[]]
    size = 0
    for child in content.children:
        child_size = len(to_xhtml(child).encode())
        if groups[-1] and size + child_size > target:
            groups.append([])
            size = 0
        groups[-1].append(child)
        size += child_size
    if len(groups) == 1:
        return [chapter]

    index = chapter.children.index(content)
    parts = [
        with_children(chapter, ["\n", with_children(content, group), "\n"])
        for group in groups
    ]
    parts[0].children[:1] = chapter.children[:index]
    parts[-1].children[-1:] = chapter.children[index + 1 :]
    return parts


# --------------------------------------------------------------------------
# EPUB assembly
# --------------------------------------------------------------------------


@dataclass
class Page:
    """One XHTML file. ``toc_label`` is set if the contents list links to it."""

    sections: list[Node]
    toc_label: str | None = None


def add_break_marker(page: Page, target: Node, number: int, *, nested: bool) -> None:
    """Add the empty marker Calibre leaves where the next page was split off."""
    marker = Node("div", {"class": "calibre8", "id": f"calibre_pb_{number}"})
    child = Node("div", {"class": "calibre1"}, [marker]) if nested else marker
    if page.sections[-1].attrs.get("id") == target.attrs.get("id"):
        page.sections[-1].children.extend([child, "\n"])
    else:
        page.sections.append(with_children(target, ["\n", child, "\n"]))


def build_pages(preface: Node, chapters: Node, afterword: Node | None) -> list[Page]:
    """Split the work into the same files AO3's EPUB would have."""
    sections = [node for node in (preface, chapters, afterword) if node is not None]
    for section in sections:
        apply_calibre_classes(section)

    first, second = split_preface(preface)
    second.find("h1").attrs["id"] = "calibre_pb_1"
    pages = [Page([first], "Preface"), Page([second])]
    entries = [first]

    break_number = 2
    for chapter in split_chapters(chapters):
        heading = chapter.find("h2")
        nested = "heading" in heading.classes
        add_break_marker(pages[-1], chapters, break_number, nested=nested)
        break_number += 2
        entries.append(chapter)
        parts = split_oversized(chapter)
        pages.append(Page([parts[0]], heading.text()))
        pages.extend(Page([part]) for part in parts[1:])

    if afterword is not None:
        add_break_marker(pages[-1], afterword, break_number, nested=False)
        entries.append(afterword)
        pages.append(Page([afterword], "Afterword"))

    for number, entry in enumerate(entries, start=2):
        if (heading := entry.find("h2")) is not None:
            heading.attrs["id"] = f"calibre_toc_{number}"
    return pages


def fix_internal_links(pages: list[Page], names: list[str]) -> None:
    """Point links such as ``#endnotes`` at the file that now holds the target."""
    nodes = [
        (name, node)
        for name, page in zip(names, pages)
        for section in page.sections
        for node in section.walk()
    ]
    locations: dict[str, str] = {}
    for name, node in nodes:
        if "id" in node.attrs:
            locations.setdefault(node.attrs["id"], name)
    for name, node in nodes:
        href = node.attrs.get("href", "")
        if href.startswith("#"):
            target = locations.get(href[1:], name)
            if target != name:
                node.attrs["href"] = target + href


def render_page(page: Page, page_title: str, language: str) -> str:
    """Render one XHTML file."""
    body = "\n\n".join(to_xhtml(section) for section in page.sections)
    lang = quoteattr(language)
    return f"""<?xml version='1.0' encoding='utf-8'?>
<html xmlns="http://www.w3.org/1999/xhtml" lang={lang} xml:lang={lang}>
  <head>
    <meta content="ie=edge" http-equiv="x-ua-compatible"/>
    <title>{to_xhtml(page_title)}</title>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <link rel="stylesheet" type="text/css" href="stylesheet.css"/>
<link rel="stylesheet" type="text/css" href="page_styles.css"/>
</head>
  <body class="calibre">
{body}

</body></html>
"""


def render_opf(meta: Metadata, book_id: str, names: list[str]) -> str:
    """Render ``content.opf`` in the layout Calibre 6 writes."""

    def attr(value: str) -> str:
        return quoteattr(INVALID_XML.sub("", value))

    now = datetime.now(timezone.utc).isoformat(timespec="microseconds")
    lines = [
        f"<dc:title>{to_xhtml(meta.title)}</dc:title>",
        f'<meta name="calibre:timestamp" content="{now}"/>',
        f"<dc:language>{meta.language}</dc:language>",
        f'<dc:creator opf:file-as={attr(meta.author_sort)} opf:role="aut">'
        f"{to_xhtml(meta.author)}</dc:creator>",
        f'<dc:identifier id="uuid_id" opf:scheme="uuid">{book_id}</dc:identifier>',
        f'<meta name="calibre:title_sort" content={attr(meta.title_sort)}/>',
    ]
    if meta.description:
        lines.append(f"<dc:description>{to_xhtml(meta.description)}</dc:description>")
    lines.append("<dc:publisher>Archive of Our Own</dc:publisher>")
    if meta.series is not None:
        lines += [
            f'<meta name="calibre:series" content={attr(meta.series)}/>',
            f'<meta name="calibre:series_index" content="{meta.series_index}"/>',
        ]
    lines += [f"<dc:subject>{to_xhtml(tag)}</dc:subject>" for tag in meta.subjects]
    if meta.date is not None:
        lines.append(f"<dc:date>{meta.date}T00:00:00+00:00</dc:date>")
    metadata = "\n".join(f"    {line}" for line in lines)

    # Calibre numbers its page ids backwards.
    ids = [f"html{number}" for number in range(len(names), 0, -1)]
    manifest = "\n".join(
        f'    <item id="{item}" href="{name}" media-type="application/xhtml+xml"/>'
        for item, name in zip(ids, names)
    )
    spine = "\n".join(f'    <itemref idref="{item}"/>' for item in ids)
    return f"""<?xml version='1.0' encoding='utf-8'?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uuid_id">
  <metadata xmlns:opf="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:calibre="http://calibre.kovidgoyal.net/2009/metadata">
{metadata}
  </metadata>
  <manifest>
{manifest}
    <item id="page_css" href="page_styles.css" media-type="text/css"/>
    <item id="css" href="stylesheet.css" media-type="text/css"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  </manifest>
  <spine toc="ncx">
{spine}
  </spine>
</package>
"""


def render_ncx(meta: Metadata, book_id: str, entries: list[tuple[str, str]]) -> str:
    """Render ``toc.ncx`` from (label, file name) pairs."""
    points = "\n".join(
        f"""    <navPoint id="toc{order}" playOrder="{order}">
      <navLabel>
        <text>{to_xhtml(label)}</text>
      </navLabel>
      <content src="{name}"/>
    </navPoint>"""
        for order, (label, name) in enumerate(entries, start=1)
    )
    return f"""<?xml version='1.0' encoding='utf-8'?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang={quoteattr(meta.language)}>
  <head>
    <meta name="dtb:uid" content="{book_id}"/>
    <meta name="dtb:depth" content="2"/>
    <meta name="dtb:generator" content="ao3_html_to_epub"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle>
    <text>{to_xhtml(meta.title)}</text>
  </docTitle>
  <navMap>
{points}
  </navMap>
</ncx>
"""


def convert(source: Path, target: Path) -> Metadata:
    """Convert one AO3 HTML download to an EPUB.

    :param source: The HTML file downloaded from AO3.
    :param target: Where to write the EPUB. An existing file is replaced.
    :returns: The metadata that was written.
    :raises ConversionError: If the file is not an AO3 HTML download.
    """
    raw = source.read_bytes()
    try:
        source_text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise ConversionError("the file is not UTF-8 text") from error
    root = parse_html(source_text.replace("\r\n", "\n").replace("\r", "\n"))

    preface = root.find("div", id="preface")
    chapters = root.find("div", id="chapters")
    if preface is None or chapters is None:
        raise ConversionError("this does not look like an AO3 HTML download")

    # Read the metadata before build_pages rewrites the classes.
    meta = read_metadata(preface)
    page_title = root.find("title")
    pages = build_pages(preface, chapters, root.find("div", id="afterword"))
    names = [f"{meta.file_stem}_split_{i:03}.xhtml" for i in range(len(pages))]
    fix_internal_links(pages, names)

    # The same download always gets the same id; an updated fic gets a new one.
    book_id = str(uuid.uuid5(uuid.NAMESPACE_URL, hashlib.sha256(raw).hexdigest()))
    toc = [(page.toc_label, name) for page, name in zip(pages, names) if page.toc_label]
    title_text = page_title.text() if page_title else meta.title
    files = {
        "META-INF/container.xml": CONTAINER,
        "content.opf": render_opf(meta, book_id, names),
        "toc.ncx": render_ncx(meta, book_id, toc),
        "stylesheet.css": STYLESHEET,
        "page_styles.css": PAGE_STYLES,
    }
    for page, name in zip(pages, names):
        files[name] = render_page(page, title_text, meta.language)

    # Write to a temporary name so a failure never leaves a broken EPUB behind.
    temporary = target.with_name(target.name + ".part")
    try:
        with zipfile.ZipFile(temporary, "w", zipfile.ZIP_DEFLATED) as archive:
            # The EPUB format requires this entry first and uncompressed.
            archive.writestr("mimetype", "application/epub+zip", zipfile.ZIP_STORED)
            for name, content in files.items():
                archive.writestr(name, content)
        temporary.replace(target)
    finally:
        temporary.unlink(missing_ok=True)
    return meta


# --------------------------------------------------------------------------
# Command line
# --------------------------------------------------------------------------


def find_sources(arguments: list[str]) -> list[Path]:
    """Expand folders and wildcards (which Windows shells leave alone)."""
    sources: list[Path] = []
    for argument in arguments:
        path = Path(argument)
        if path.is_dir():
            sources += sorted(
                p for p in path.iterdir() if p.suffix.lower() in (".html", ".htm")
            )
        elif path.exists():
            sources.append(path)
        else:
            sources += [Path(match) for match in sorted(glob.glob(argument))] or [path]
    return list(dict.fromkeys(sources))


def main() -> int:
    """Run the command line tool and return its exit code."""
    parser = argparse.ArgumentParser(
        description="Convert AO3 HTML downloads to EPUBs that match AO3's own."
    )
    parser.add_argument("paths", nargs="+", help="HTML files, or folders of them")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        help="output folder (default: beside each HTML file)",
    )
    parser.add_argument(
        "--overwrite", action="store_true", help="replace EPUBs that already exist"
    )
    options = parser.parse_args()
    # Titles can hold characters that an older Windows console cannot print.
    sys.stdout.reconfigure(errors="replace")
    sys.stderr.reconfigure(errors="replace")

    if options.output:
        options.output.mkdir(parents=True, exist_ok=True)

    failures = 0
    for source in find_sources(options.paths):
        target = (options.output or source.parent) / f"{source.stem}.epub"
        if target.exists() and not options.overwrite:
            print(f"SKIPPED  {source.name}: {target.name} exists (use --overwrite)")
            continue
        try:
            meta = convert(source, target)
        except (ConversionError, OSError) as error:
            failures += 1
            print(f"FAILED   {source.name}: {error}", file=sys.stderr)
            continue
        print(f"OK       {target.name}: {meta.title} by {meta.author}")
        for warning in meta.warnings:
            print(f"         warning: {warning}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
