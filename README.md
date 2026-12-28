# ao3html2epub

Converts fics downloaded from [AO3](https://archiveofourown.org/) as HTML into EPUBs with the same layout and metadata as AO3's own EPUB downloads.

There are two versions, which produce the same EPUB contents.

## In the browser

Open `index.html`, or the hosted page if there is one (there is, here: https://mooserita.github.io/ao3html2epub/). Conversion happens on your device and nothing is uploaded. It needs a browser from 2024 or later.

## On the command line

Needs Python 3.10 or newer, and nothing else.

```
python ao3_html_to_epub.py fic.html
python ao3_html_to_epub.py folder_of_html_files -o epubs
```

Each EPUB takes the name of its HTML file. Existing EPUBs are skipped unless you add `--overwrite`.

## What goes in the metadata

| EPUB field | Source |
| --- | --- |
| `dc:title`, `dc:creator`, `dc:language` | Title, author(s), language |
| `dc:description` | Summary, as HTML |
| `dc:subject` | `Fanworks`, then rating, fandoms, relationships, characters, additional tags, categories, warnings |
| `dc:date` | Date last updated, or published if never updated |
| `dc:publisher` | `Archive of Our Own` |
| `calibre:series`, `calibre:series_index` | The first series listed |
| `calibre:title_sort` | Title in lowercase, with a leading "a", "an" or "the" moved to the end |

Word count, chapter count, collections and the rest are in the first page's `<dl class="tags">`, as in AO3's EPUBs.

## Known differences from AO3's EPUBs

- Tags are grouped by type. AO3 may list tags that were added later at the end.
- Chapters over about 260 KB are split into several files, but not at exactly the same places.
- If AO3 adds a language, it is written as `und` until it is added to `LANGUAGE_NAMES` in both versions.

## Publishing the web version

On GitHub, go to **Settings > Pages**, choose **Deploy from a branch**, then pick your main branch and the `/ (root)` folder.

## Changing the converter

`converter.js` is a port of `ao3_html_to_epub.py`. Make any change in both.

Not affiliated with the Archive of Our Own or the Organization for Transformative Works.
