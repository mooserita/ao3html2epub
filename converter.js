/*
 * Convert AO3 HTML downloads into EPUBs laid out like AO3's own EPUB downloads.
 *
 * This is a port of ao3_html_to_epub.py for the browser. The two are meant to
 * produce the same EPUB contents, so change them together. There are no
 * dependencies, and nothing here touches the network.
 *
 * Usage: const { blob, meta } = await Ao3ToEpub.convert(arrayBuffer);
 */
"use strict";

const Ao3ToEpub = (() => {
  // Calibre starts a new file when one grows past this many bytes.
  const MAX_FILE_BYTES = 260_000;

  const VOID_TAGS = new Set(
    "area base br col embed hr img input link meta param source track wbr".split(" "),
  );

  // Characters that XML 1.0 does not allow, even escaped.
  const INVALID_XML = /[^\t\n\r\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu;

  // Every language on https://archiveofourown.org/languages (December 2026), with
  // AO3's code shortened to two letters where one exists, as Calibre does.
  const LANGUAGE_NAMES = {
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
    "български език": "bg",
    "eesti": "et",
    "қазақша": "kk",
    "中文-吴语 吳語": "wuu",
    "中文-客家话 客家話": "hak",
  };

  // dc:subject order used by AO3's EPUBs. Labels are matched without a plural "s".
  const SUBJECT_ORDER = [
    "Rating", "Fandom", "Relationship", "Character", "Additional Tag",
    "Category", "Archive Warning",
  ];

  const STYLESHEET = `.byline { display: block; text-align: center; }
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
`;

  const PAGE_STYLES = `@page {
  margin-bottom: 5pt;
  margin-top: 5pt;
}
`;

  const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
   <rootfiles>
      <rootfile full-path="content.opf" media-type="application/oebps-package+xml"/>
   </rootfiles>
</container>
`;

  class ConversionError extends Error {}

  const encoder = new TextEncoder();
  const byteLength = (text) => encoder.encode(text).length;
  const collapse = (text) => text.replace(/\s+/g, " ").trim();

  /** Normalize a language name so invisible characters and case don't matter. */
  function languageKey(name) {
    return collapse(name.normalize("NFKC").toLowerCase().replace(/\p{Cf}/gu, ""));
  }

  const LANGUAGES = new Map(
    Object.entries(LANGUAGE_NAMES).map(([name, code]) => [languageKey(name), code]),
  );

  // ------------------------------------------------------------------------
  // A minimal HTML tree
  // ------------------------------------------------------------------------

  /** An HTML element; `children` mixes child elements and strings. */
  class Node {
    constructor(tag, attrs = {}, children = []) {
      this.tag = tag;
      this.attrs = attrs;
      this.children = children;
    }

    get classes() {
      return (this.attrs.class ?? "").split(/\s+/).filter(Boolean);
    }

    elements() {
      return this.children.filter((child) => child instanceof Node);
    }

    /** Yield this element and all its descendants in document order. */
    *walk() {
      const stack = [this];
      while (stack.length) {
        const node = stack.pop();
        yield node;
        stack.push(...node.elements().reverse());
      }
    }

    /** Return the first matching descendant, or null. */
    find(tag, { id, cls } = {}) {
      for (const node of this.walk()) {
        if (node === this || node.tag !== tag) continue;
        if (id !== undefined && node.attrs.id !== id) continue;
        if (cls !== undefined && !node.classes.includes(cls)) continue;
        return node;
      }
      return null;
    }

    /** Return the text content with runs of whitespace collapsed. */
    text() {
      const raw = (item) =>
        typeof item === "string" ? item : item.children.map(raw).join("");
      return collapse(raw(this));
    }

    links() {
      return [...this.walk()].filter((node) => node.tag === "a").map((node) => node.text());
    }

    /** Return a copy of this element holding different children. */
    withChildren(children) {
      return new Node(this.tag, { ...this.attrs }, children);
    }
  }

  /** Copy a DOM element into a Node, dropping comments. */
  function fromDom(element) {
    const attrs = {};
    for (const { name, value } of element.attributes) attrs[name] = value;
    const children = [];
    for (const child of element.childNodes) {
      if (child.nodeType === 1) children.push(fromDom(child));
      else if (child.nodeType === 3) children.push(child.data);
    }
    return new Node(element.localName, attrs, children);
  }

  const clean = (text) => text.replace(INVALID_XML, "");

  const escapeText = (text) =>
    clean(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

  /** Escape and quote an attribute value, like Python's quoteattr. */
  function quoteAttr(value) {
    const escaped = escapeText(value)
      .replace(/\n/g, "&#10;").replace(/\r/g, "&#13;").replace(/\t/g, "&#9;");
    if (!escaped.includes('"')) return `"${escaped}"`;
    if (!escaped.includes("'")) return `'${escaped}'`;
    return `"${escaped.replace(/"/g, "&quot;")}"`;
  }

  /** Serialize a Node or string as well-formed XHTML. */
  function toXhtml(item) {
    if (typeof item === "string") return escapeText(item);
    const attrs = Object.entries(item.attrs)
      .filter(([name]) => /^[A-Za-z_][\w.-]*$/.test(name))
      .map(([name, value]) => ` ${name}=${quoteAttr(value)}`)
      .join("");
    if (VOID_TAGS.has(item.tag)) return `<${item.tag}${attrs}/>`;
    return `<${item.tag}${attrs}>${item.children.map(toXhtml).join("")}</${item.tag}>`;
  }

  // ------------------------------------------------------------------------
  // Metadata
  // ------------------------------------------------------------------------

  /** AO3's sort title: lowercase, with a leading article moved to the end. */
  function titleSort(title) {
    const sorted = title.toLowerCase()
      .replace(/^["'./]/, "")
      .replace(/^(an?) (.*)/, "$2, $1")
      .replace(/^the (.*)/, "$1, the");
    return /^\d/.test(sorted) ? sorted.padStart(5, "0") : sorted;
  }

  /** AO3's download file name: the title cut to 24 characters. */
  function fileStem(title, workId) {
    let name = title.normalize("NFKD")
      .replace(/[^\x00-\x7f]/g, "")
      .replace(/[^\w -]+/g, "")
      .replace(/ +/g, " ")
      .trim();
    if (name.length > 24) {
      const cut = name.lastIndexOf(" ", 24);
      name = name.slice(0, cut > 0 ? cut : 24);
    }
    name = name.replace(/\s/g, "_");
    return name.length < 3 ? [name, `Work_${workId}`].filter(Boolean).join("_") : name;
  }

  /** Map each label in the preface's tag list to its value element. */
  function readTagList(preface) {
    const tagList = preface.find("dl", { cls: "tags" });
    if (!tagList) throw new ConversionError("the preface has no tag list");
    const fields = new Map();
    let label = "";
    for (const node of tagList.elements()) {
      if (node.tag === "dt") {
        label = node.text().replace(/:+$/, "");
        // "Fandoms" -> "Fandom", "Categories" -> "Category"
        if (label !== "Series" && label !== "Stats") {
          label = label.replace(/ies$/, "y").replace(/s$/, "");
        }
      } else if (node.tag === "dd") {
        fields.set(label, node);
      }
    }
    return fields;
  }

  /**
   * Return the author string and its sort form.
   *
   * AO3 joins co-authors with ", ", which Calibre then treats as one author.
   */
  function readAuthor(preface) {
    const byline = preface.find("div", { cls: "byline" });
    if (!byline) return ["Anonymous", "Anonymous"];
    const names = [];
    const sortNames = [];
    for (const node of byline.walk()) {
      if (node.tag !== "a" || node.attrs.rel !== "author") continue;
      const name = node.text();
      names.push(name);
      // A pseud shows as "pseud (username)"; AO3 sorts by the pseud alone.
      const user = /\/users\/([^/]+)/.exec(node.attrs.href ?? "");
      const suffix = user ? ` (${user[1]})` : "";
      sortNames.push(
        suffix && name.endsWith(suffix) ? name.slice(0, -suffix.length) : name,
      );
    }
    if (!names.length) {
      const author = byline.text().replace(/^by\s+/, "") || "Anonymous";
      // AO3 keeps the capital in its sort name for anonymous works.
      return [author, author === "Anonymous" ? author : author.toLowerCase()];
    }
    const authorSort = sortNames.map((name) => name.toLowerCase()).sort().join(", ");
    return [names.join(", "), authorSort.replace(/^[+\-=_?!'"./]/, "")];
  }

  /** Return the summary as HTML, or an empty string if there is none. */
  function readSummary(preface) {
    const elements = preface.find("div", { cls: "meta" })?.elements() ?? [];
    const index = elements.findIndex(
      (node, i) =>
        node.tag === "p" && node.text() === "Summary" &&
        elements[i + 1]?.tag === "blockquote",
    );
    return index < 0 ? "" : elements[index + 1].children.map(toXhtml).join("").trim();
  }

  /** Extract everything AO3 would put in the OPF from the preface. */
  function readMetadata(preface) {
    const fields = readTagList(preface);
    const warnings = [];

    const heading = preface.find("h1");
    if (!heading) throw new ConversionError("the preface has no title");
    const title = heading.text();

    let workId = "unknown";
    for (const node of preface.find("p", { cls: "message" })?.walk() ?? []) {
      const match = /\/works\/(\d+)/.exec(node.attrs.href ?? "");
      if (match) {
        workId = match[1];
        break;
      }
    }

    const subjects = ["Fanworks"];
    for (const label of SUBJECT_ORDER) {
      if (fields.has(label)) subjects.push(...fields.get(label).links());
    }

    const languageName = fields.get("Language")?.text() ?? "";
    let language = LANGUAGES.get(languageKey(languageName));
    if (!language) {
      language = "und";
      warnings.push(`unknown language "${languageName}"; wrote "und"`);
    }

    // AO3 uses the date of the last update, falling back to publication.
    const stats = fields.get("Stats")?.text() ?? "";
    const dates = Object.fromEntries(
      [...stats.matchAll(/(\w+): (\d{4}-\d\d-\d\d)/g)].map((match) => [match[1], match[2]]),
    );
    const date = dates.Updated ?? dates.Completed ?? dates.Published ?? null;
    if (!date) warnings.push("no publication date found");

    let series = null;
    let seriesIndex = null;
    if (fields.has("Series")) {
      // A work can be in several series; AO3 records the first.
      const [name] = fields.get("Series").links();
      const position = /Part (\d+) of/.exec(fields.get("Series").text());
      if (name !== undefined && position) {
        series = name;
        seriesIndex = position[1];
      }
    }

    const [author, authorSort] = readAuthor(preface);
    return {
      title,
      titleSort: titleSort(title),
      fileStem: fileStem(title, workId),
      workId,
      author,
      authorSort,
      description: readSummary(preface),
      language,
      subjects: [...new Set(subjects)],
      date,
      series,
      seriesIndex,
      warnings,
    };
  }

  // ------------------------------------------------------------------------
  // Content
  // ------------------------------------------------------------------------

  const TAG_CLASSES = new Map(Object.entries({
    p: "calibre7", em: "calibre9", i: "calibre9", b: "calibre2",
    strong: "calibre2", br: "calibre1", hr: "calibre10",
    sup: "calibre11", div: "calibre1", h1: "calibre6",
    dl: "calibre7", dt: "calibre1", dd: "calibre12",
  }));

  const AO3_CLASSES = new Set(
    "byline endnote-link heading message tags toc-heading userstuff".split(" "),
  );

  /** Rewrite classes the way Calibre does when it flattens AO3's CSS. */
  function applyCalibreClasses(section) {
    const kind = section.attrs.id;
    const done = new Set([section]);
    const assign = (node, name) => {
      node.attrs.class = name;
      done.add(node);
    };

    if (kind === "chapters") {
      for (const node of section.elements()) {
        if (node.tag === "div" && node.classes.join(" ") === "userstuff") {
          assign(node, "userstuff2");
        }
      }
    }
    if (kind === "preface") {
      const items = section.find("dl", { cls: "tags" }).elements();
      const last = items.filter((node) => node.tag === "dd").at(-1);
      for (const node of items) {
        if (node.tag === "dt") assign(node, "calibre3");
        else assign(node, node === last ? "calibre5" : "calibre4");
      }
    }
    section.attrs.class = kind === "chapters" ? "userstuff1" : "calibre1";

    for (const node of section.walk()) {
      if (done.has(node)) continue;
      const name =
        node.classes.find((cls) => AO3_CLASSES.has(cls)) ?? TAG_CLASSES.get(node.tag);
      if (name) node.attrs.class = name;
    }
  }

  /** Split the preface in two just before the title, as AO3's EPUBs do. */
  function splitPreface(preface) {
    const meta = preface.elements().find((node) => node.classes.includes("calibre1"));
    const outer = preface.children.indexOf(meta);
    const inner = meta.children.findIndex((child) => child.tag === "h1");
    return [
      preface.withChildren([
        ...preface.children.slice(0, outer),
        meta.withChildren(meta.children.slice(0, inner)),
        "\n",
      ]),
      preface.withChildren([
        "\n",
        meta.withChildren(meta.children.slice(inner)),
        ...preface.children.slice(outer + 1),
      ]),
    ];
  }

  /** Tell whether a child of #chapters begins a chapter. */
  function isChapterStart(node) {
    if (typeof node === "string") return false;
    if (node.tag === "h2") return node.classes.includes("toc-heading");
    return (
      node.tag === "div" &&
      node.elements().some((child) => child.tag === "h2" && child.classes.includes("heading"))
    );
  }

  /** Return one copy of #chapters for each chapter inside it. */
  function splitChapters(chapters) {
    const starts = [...chapters.children.keys()].filter((index) =>
      isChapterStart(chapters.children[index]),
    );
    if (!starts.length) throw new ConversionError("no chapters found");
    return starts.map((start, i) =>
      chapters.withChildren(["\n", ...chapters.children.slice(start, starts[i + 1])]),
    );
  }

  /** Break a very long chapter between paragraphs, so readers stay responsive. */
  function splitOversized(chapter) {
    const total = byteLength(toXhtml(chapter));
    const content = chapter.elements().find((node) => node.attrs.class === "userstuff2");
    if (total <= MAX_FILE_BYTES || !content) return [chapter];

    const target = total / (Math.floor(total / MAX_FILE_BYTES) + 1);
    const groups = [[]];
    let size = 0;
    for (const child of content.children) {
      const childSize = byteLength(toXhtml(child));
      if (groups.at(-1).length && size + childSize > target) {
        groups.push([]);
        size = 0;
      }
      groups.at(-1).push(child);
      size += childSize;
    }
    if (groups.length === 1) return [chapter];

    const index = chapter.children.indexOf(content);
    return groups.map((group, i) =>
      chapter.withChildren([
        ...(i === 0 ? chapter.children.slice(0, index) : ["\n"]),
        content.withChildren(group),
        ...(i === groups.length - 1 ? chapter.children.slice(index + 1) : ["\n"]),
      ]),
    );
  }

  // ------------------------------------------------------------------------
  // EPUB assembly
  // ------------------------------------------------------------------------
  // A page is one XHTML file: { sections, label }. Pages with a label are
  // listed in the table of contents.

  /** Add the empty marker Calibre leaves where the next page was split off. */
  function addBreakMarker(page, target, number, nested) {
    const marker = new Node("div", { class: "calibre8", id: `calibre_pb_${number}` });
    const child = nested ? new Node("div", { class: "calibre1" }, [marker]) : marker;
    const last = page.sections.at(-1);
    if (last.attrs.id === target.attrs.id) last.children.push(child, "\n");
    else page.sections.push(target.withChildren(["\n", child, "\n"]));
  }

  /** Split the work into the same files AO3's EPUB would have. */
  function buildPages(preface, chapters, afterword) {
    for (const section of [preface, chapters, afterword]) {
      if (section) applyCalibreClasses(section);
    }

    const [first, second] = splitPreface(preface);
    second.find("h1").attrs.id = "calibre_pb_1";
    const pages = [{ sections: [first], label: "Preface" }, { sections: [second] }];
    const entries = [first];

    let breakNumber = 2;
    for (const chapter of splitChapters(chapters)) {
      const heading = chapter.find("h2");
      addBreakMarker(
        pages.at(-1), chapters, breakNumber, heading.classes.includes("heading"),
      );
      breakNumber += 2;
      entries.push(chapter);
      const [start, ...rest] = splitOversized(chapter);
      pages.push({ sections: [start], label: heading.text() });
      pages.push(...rest.map((part) => ({ sections: [part] })));
    }

    if (afterword) {
      addBreakMarker(pages.at(-1), afterword, breakNumber, false);
      entries.push(afterword);
      pages.push({ sections: [afterword], label: "Afterword" });
    }

    entries.forEach((entry, i) => {
      const heading = entry.find("h2");
      if (heading) heading.attrs.id = `calibre_toc_${i + 2}`;
    });
    return pages;
  }

  /** Point links such as #endnotes at the file that now holds the target. */
  function fixInternalLinks(pages, names) {
    const nodes = pages.flatMap((page, i) =>
      page.sections.flatMap((section) => [...section.walk()].map((node) => [names[i], node])),
    );
    const locations = new Map();
    for (const [name, node] of nodes) {
      const { id } = node.attrs;
      if (id !== undefined && !locations.has(id)) locations.set(id, name);
    }
    for (const [name, node] of nodes) {
      const href = node.attrs.href ?? "";
      if (!href.startsWith("#")) continue;
      const target = locations.get(href.slice(1)) ?? name;
      if (target !== name) node.attrs.href = target + href;
    }
  }

  function renderPage(page, pageTitle, language) {
    const lang = quoteAttr(language);
    return `<?xml version='1.0' encoding='utf-8'?>
<html xmlns="http://www.w3.org/1999/xhtml" lang=${lang} xml:lang=${lang}>
  <head>
    <meta content="ie=edge" http-equiv="x-ua-compatible"/>
    <title>${escapeText(pageTitle)}</title>
    <meta http-equiv="Content-Type" content="text/html; charset=utf-8"/>
  <link rel="stylesheet" type="text/css" href="stylesheet.css"/>
<link rel="stylesheet" type="text/css" href="page_styles.css"/>
</head>
  <body class="calibre">
${page.sections.map(toXhtml).join("\n\n")}

</body></html>
`;
  }

  /** Render content.opf in the layout Calibre 6 writes. */
  function renderOpf(meta, bookId, names) {
    const now = new Date().toISOString().replace("Z", "000+00:00");
    const lines = [
      `<dc:title>${escapeText(meta.title)}</dc:title>`,
      `<meta name="calibre:timestamp" content="${now}"/>`,
      `<dc:language>${meta.language}</dc:language>`,
      `<dc:creator opf:file-as=${quoteAttr(meta.authorSort)} opf:role="aut">` +
        `${escapeText(meta.author)}</dc:creator>`,
      `<dc:identifier id="uuid_id" opf:scheme="uuid">${bookId}</dc:identifier>`,
      `<meta name="calibre:title_sort" content=${quoteAttr(meta.titleSort)}/>`,
    ];
    if (meta.description) {
      lines.push(`<dc:description>${escapeText(meta.description)}</dc:description>`);
    }
    lines.push("<dc:publisher>Archive of Our Own</dc:publisher>");
    if (meta.series !== null) {
      lines.push(
        `<meta name="calibre:series" content=${quoteAttr(meta.series)}/>`,
        `<meta name="calibre:series_index" content="${meta.seriesIndex}"/>`,
      );
    }
    lines.push(...meta.subjects.map((tag) => `<dc:subject>${escapeText(tag)}</dc:subject>`));
    if (meta.date) lines.push(`<dc:date>${meta.date}T00:00:00+00:00</dc:date>`);

    // Calibre numbers its page ids backwards.
    const ids = names.map((_, i) => `html${names.length - i}`);
    const manifest = names.map(
      (name, i) =>
        `    <item id="${ids[i]}" href="${name}" media-type="application/xhtml+xml"/>`,
    );
    return `<?xml version='1.0' encoding='utf-8'?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uuid_id">
  <metadata xmlns:opf="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:calibre="http://calibre.kovidgoyal.net/2009/metadata">
${lines.map((line) => `    ${line}`).join("\n")}
  </metadata>
  <manifest>
${manifest.join("\n")}
    <item id="page_css" href="page_styles.css" media-type="text/css"/>
    <item id="css" href="stylesheet.css" media-type="text/css"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
  </manifest>
  <spine toc="ncx">
${ids.map((id) => `    <itemref idref="${id}"/>`).join("\n")}
  </spine>
</package>
`;
  }

  /** Render toc.ncx from [label, file name] pairs. */
  function renderNcx(meta, bookId, entries) {
    const points = entries.map(
      ([label, name], i) => `    <navPoint id="toc${i + 1}" playOrder="${i + 1}">
      <navLabel>
        <text>${escapeText(label)}</text>
      </navLabel>
      <content src="${name}"/>
    </navPoint>`,
    );
    return `<?xml version='1.0' encoding='utf-8'?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang=${quoteAttr(meta.language)}>
  <head>
    <meta name="dtb:uid" content="${bookId}"/>
    <meta name="dtb:depth" content="2"/>
    <meta name="dtb:generator" content="ao3_html_to_epub"/>
    <meta name="dtb:totalPageCount" content="0"/>
    <meta name="dtb:maxPageNumber" content="0"/>
  </head>
  <docTitle>
    <text>${escapeText(meta.title)}</text>
  </docTitle>
  <navMap>
${points.join("\n")}
  </navMap>
</ncx>
`;
  }

  const toHex = (bytes) =>
    Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

  /** The same download always gets the same id; an updated fic gets a new one. */
  async function makeBookId(buffer) {
    const contentHash = toHex(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)));
    // A version 5 UUID in the standard URL namespace.
    const namespace = "6ba7b8119dad11d180b400c04fd430c8".match(/../g).map((h) => parseInt(h, 16));
    const input = new Uint8Array([...namespace, ...encoder.encode(contentHash)]);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-1", input)).slice(0, 16);
    hash[6] = (hash[6] & 0x0f) | 0x50;
    hash[8] = (hash[8] & 0x3f) | 0x80;
    return toHex(hash).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
  }

  // ------------------------------------------------------------------------
  // ZIP
  // ------------------------------------------------------------------------

  const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let bit = 0; bit < 8; bit++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
  }

  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  /** Pack 16-bit ("H") and 32-bit ("I") little-endian numbers. */
  function pack(format, ...values) {
    const view = new DataView(new ArrayBuffer(format.length * 4));
    let offset = 0;
    values.forEach((value, i) => {
      if (format[i] === "H") view.setUint16(offset, value, true);
      else view.setUint32(offset, value, true);
      offset += format[i] === "H" ? 2 : 4;
    });
    return new Uint8Array(view.buffer, 0, offset);
  }

  /**
   * Build a ZIP from [name, string or Uint8Array, compress] entries.
   */
  async function makeZip(entries, type = "application/zip") {
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const day = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const UTF8_NAMES = 0x0800;

    const body = [];
    const directory = [];
    let offset = 0;
    let directorySize = 0;
    for (const [name, content, compress] of entries) {
      const data = typeof content === "string" ? encoder.encode(content) : content;
      const nameBytes = encoder.encode(name);
      const stored = compress ? await deflate(data) : data;
      const common = [
        20, UTF8_NAMES, compress ? 8 : 0, time, day,
        crc32(data), stored.length, data.length, nameBytes.length, 0,
      ];
      const local = pack("IHHHHHIIIHH", 0x04034b50, ...common);
      body.push(local, nameBytes, stored);
      const central = pack("IHHHHHHIIIHHHHHII", 0x02014b50, 20, ...common, 0, 0, 0, 0, offset);
      directory.push(central, nameBytes);
      directorySize += central.length + nameBytes.length;
      offset += local.length + nameBytes.length + stored.length;
    }
    const count = entries.length;
    const end = pack("IHHHHIIH", 0x06054b50, 0, 0, count, count, directorySize, offset, 0);
    return new Blob([...body, ...directory, end], { type });
  }

  // ------------------------------------------------------------------------

  /**
   * Convert one AO3 HTML download.
   *
   * Resolves to { blob, meta }. Rejects with a ConversionError if the data is
   * not an AO3 HTML download.
   */
  async function convert(buffer) {
    let source;
    try {
      source = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      throw new ConversionError("the file is not UTF-8 text");
    }
    // DOMParser documents are inert: scripts don't run and images don't load.
    const doc = new DOMParser().parseFromString(source, "text/html");
    const root = fromDom(doc.documentElement);

    const preface = root.find("div", { id: "preface" });
    const chapters = root.find("div", { id: "chapters" });
    if (!preface || !chapters) {
      throw new ConversionError("this does not look like an AO3 HTML download");
    }

    // Read the metadata before buildPages rewrites the classes.
    const meta = readMetadata(preface);
    const pageTitle = root.find("title")?.text() ?? meta.title;
    const pages = buildPages(preface, chapters, root.find("div", { id: "afterword" }));
    const names = pages.map(
      (_, i) => `${meta.fileStem}_split_${String(i).padStart(3, "0")}.xhtml`,
    );
    fixInternalLinks(pages, names);

    const bookId = await makeBookId(buffer);
    const toc = pages.flatMap((page, i) => (page.label ? [[page.label, names[i]]] : []));
    const blob = await makeZip(
      [
        // The EPUB format requires this entry first and uncompressed.
        ["mimetype", "application/epub+zip", false],
        ["META-INF/container.xml", CONTAINER, true],
        ["content.opf", renderOpf(meta, bookId, names), true],
        ["toc.ncx", renderNcx(meta, bookId, toc), true],
        ["stylesheet.css", STYLESHEET, true],
        ["page_styles.css", PAGE_STYLES, true],
        ...pages.map((page, i) => [names[i], renderPage(page, pageTitle, meta.language), true]),
      ],
      "application/epub+zip",
    );
    return { blob, meta };
  }

  return { convert, makeZip, ConversionError };
})();
